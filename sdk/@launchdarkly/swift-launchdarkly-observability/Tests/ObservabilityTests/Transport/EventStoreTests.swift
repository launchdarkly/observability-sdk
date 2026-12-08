import Foundation
import Testing
import OpenTelemetryApi
@testable import OpenTelemetrySdk
@testable import LaunchDarklyOtel

private struct TestPayload: PersistableEventPayload, Codable, Equatable {
    static let persistedKind: UInt16 = 900

    var value: String
    var timestamp: TimeInterval = 1

    var exporterClass: AnyClass { NoOpExporter.self }

    func cost() -> Int { 100 }

    var persistedResource: Resource? { nil }

    func persistedData() throws -> Data {
        PersistedCounter.shared.count(value)
        return try PersistedCoding.encode(self)
    }

    init(value: String) {
        self.value = value
    }

    init(persistedData: Data, resource: Resource?) throws {
        self = try PersistedCoding.decode(Self.self, from: persistedData)
    }

    /// The size of this payload's frame.
    var frameSize: Int {
        get throws {
            EventLogFormat.frame(type: Self.persistedKind,
                                 payloadParts: [EventLogFormat.resourcePrefix(nil), try persistedData()]).count
        }
    }
}

/// How many times each value has been encoded. Tests encoding a value count it under a value of their own.
private final class PersistedCounter: @unchecked Sendable {
    static let shared = PersistedCounter()

    private let lock = NSLock()
    private var counts = [String: Int]()

    func count(_ value: String) {
        lock.lock()
        counts[value, default: 0] += 1
        lock.unlock()
    }

    func encodes(of value: String) -> Int {
        lock.lock()
        defer { lock.unlock() }
        return counts[value] ?? 0
    }
}

/// A clock a test moves by hand.
private final class ManualUptime: @unchecked Sendable {
    private let lock = NSLock()
    private var value: TimeInterval = 1000

    var now: TimeInterval {
        lock.lock()
        defer { lock.unlock() }
        return value
    }

    func advance(by interval: TimeInterval) {
        lock.lock()
        value += interval
        lock.unlock()
    }
}

/// A launch of the app: a store over the directory a previous one left.
private final class Launch {
    let directory: URL
    let store: EventStore

    init(directory: URL,
         maxBytes: Int = EventStore.Constants.defaultMaxBytes,
         commitDelay: TimeInterval = 3600,
         uptime: ManualUptime? = nil) {
        self.directory = directory
        let uptimeNow: @Sendable () -> TimeInterval
        if let uptime {
            uptimeNow = { uptime.now }
        } else {
            uptimeNow = { ProcessInfo.processInfo.systemUptime }
        }
        self.store = EventStore(directory: directory,
                                maxBytes: maxBytes,
                                commitDelay: commitDelay,
                                kinds: [TestPayload.self, LogItem.self, SpanItem.self, MetricItem.self],
                                log: .disabled,
                                uptime: uptimeNow)
    }

    func next() -> Launch {
        Launch(directory: directory)
    }

    private var lastId: UInt64 = 0

    /// Stages each value under the next id, starting from 1.
    func stage(_ values: String...) {
        for value in values {
            lastId += 1
            store.stage(id: lastId, payload: TestPayload(value: value))
        }
    }

    func recover() async -> (values: [String], ids: [UInt64]) {
        let items = await store.recover()
        return (items.compactMap { ($0.payload as? TestPayload)?.value }, items.map(\.storeId))
    }

    var files: [String] {
        (try? FileManager.default.contentsOfDirectory(atPath: directory.path))?.sorted() ?? []
    }

    func size(of file: String) -> Int {
        let attributes = try? FileManager.default.attributesOfItem(atPath: directory.appendingPathComponent(file).path)
        return (attributes?[.size] as? NSNumber)?.intValue ?? -1
    }
}

@Suite
struct EventStoreTests {
    private let launch = Launch(directory: FileManager.default.temporaryDirectory
        .appendingPathComponent("EventStoreTests-\(UUID().uuidString)", isDirectory: true))

    @Test("An item delivered before the commit is never written")
    func deliveredBeforeCommit() {
        launch.stage("a")
        launch.store.release([1])
        launch.store.commitAndWait()
        #expect(launch.files.isEmpty)
    }

    @Test("Committed items are delivered by the next launch, in order")
    func recoveredByNextLaunch() async {
        launch.stage("a", "b", "c")
        launch.store.commitAndWait()

        #expect(await launch.next().recover().values == ["a", "b", "c"])
    }

    @Test("An item delivered after it was written is not sent again by the next launch")
    func releasedAfterCommit() async {
        launch.stage("a", "b", "c")
        launch.store.commitAndWait()
        launch.store.release([2])
        launch.store.drain()

        #expect(await launch.next().recover().values == ["a", "c"])
    }

    @Test("The open segment is cut back to its header once everything in it is delivered")
    func openSegmentCutBack() async throws {
        launch.stage("a", "b")
        launch.store.commitAndWait()
        launch.store.release([1, 2])
        launch.store.drain()

        let file = try #require(launch.files.first)
        #expect(launch.files.count == 1)
        #expect(launch.size(of: file) == EventLogFormat.fileHeaderSize)

        let next = launch.next()
        #expect(await next.recover().values.isEmpty)
        #expect(next.files.isEmpty)
    }

    @Test("Items written after the open segment was cut back are numbered from the start again")
    func appendAfterCutBack() async {
        launch.stage("a")
        launch.store.commitAndWait()
        launch.store.release([1])
        launch.stage("b", "c")
        launch.store.commitAndWait()
        launch.store.release([3])
        launch.store.drain()

        #expect(await launch.next().recover().values == ["b"])
    }

    @Test("Recovered items are released like any other, and their segment removed once all are")
    func recoveredItemsReleased() async {
        launch.stage("a", "b")
        launch.store.commitAndWait()

        let second = launch.next()
        let recovered = await second.recover()
        #expect(recovered.values == ["a", "b"])
        #expect(recovered.ids.allSatisfy { $0 >= EventStore.Constants.firstRestoredId })

        second.store.release([recovered.ids[0]])
        second.store.drain()
        #expect(await second.next().recover().values == ["b"])

        second.store.release([recovered.ids[1]])
        second.store.drain()
        #expect(second.files.isEmpty)
    }

    @Test("Recovery runs once per launch, and leaves this launch's own segment alone")
    func recoveryOnce() async {
        let second = launch.next()
        second.stage("mine")
        second.store.commitAndWait()

        #expect(await second.recover().values.isEmpty)
        #expect(await second.recover().values.isEmpty)
        #expect(await second.next().recover().values == ["mine"])
    }

    @Test("Items past the byte capacity are not written")
    func byteCapacity() async throws {
        let frameSize = try TestPayload(value: "a").frameSize
        let small = Launch(directory: launch.directory, maxBytes: EventLogFormat.fileHeaderSize + 2 * frameSize)
        small.stage("a", "b", "c")
        small.store.commitAndWait()

        #expect(await small.next().recover().values == ["a", "b"])
    }

    @Test("A full store does not encode what it could not write")
    func fullStoreSkipsEncoding() async throws {
        let value = "skipped-\(UUID().uuidString)"
        let frameSize = try TestPayload(value: value).frameSize
        let before = PersistedCounter.shared.encodes(of: value)
        let small = Launch(directory: launch.directory, maxBytes: EventLogFormat.fileHeaderSize + frameSize)
        small.stage(value, value, value)
        small.store.commitAndWait()

        #expect(PersistedCounter.shared.encodes(of: value) == before + 1)
        #expect(await small.next().recover().values == [value])
    }

    @Test("A timed commit writes only what has waited the commit delay")
    func timedCommitWritesDue() async throws {
        let uptime = ManualUptime()
        let timed = Launch(directory: launch.directory, commitDelay: 5, uptime: uptime)
        timed.stage("old")
        uptime.advance(by: 3)
        timed.stage("new")
        uptime.advance(by: 2)
        timed.store.commitDue()
        timed.store.drain()

        #expect(await timed.next().recover().values == ["old"])
    }

    @Test("A torn last frame is dropped, and releases appended after the frames before it are read")
    func tornTail() async throws {
        launch.stage("a", "b", "c")
        launch.store.commitAndWait()
        let file = try #require(launch.files.first)
        let url = launch.directory.appendingPathComponent(file)
        let handle = try #require(EventLogFile.open(at: url, flags: O_WRONLY))
        #expect(handle.truncate(to: launch.size(of: file) - 3))
        handle.close()

        let second = launch.next()
        let recovered = await second.recover()
        #expect(recovered.values == ["a", "b"])
        second.store.release([recovered.ids[0]])
        second.store.drain()

        #expect(await second.next().recover().values == ["b"])
    }

    @Test("A segment opened longer ago than the maximum age is removed unread")
    func expiry() async throws {
        launch.stage("a")
        launch.store.commitAndWait()
        let file = try #require(launch.files.first)
        let openedLongAgo = Int64((Date().timeIntervalSince1970 - EventStore.Constants.maxAge - 60) * 1000)
        try FileManager.default.moveItem(at: launch.directory.appendingPathComponent(file),
                                         to: launch.directory.appendingPathComponent("\(openedLongAgo)-\(UUID().uuidString)"))

        let next = launch.next()
        #expect(await next.recover().values.isEmpty)
        #expect(next.files.isEmpty)
    }

    @Test("A file that is not a segment is removed")
    func unreadableFile() async throws {
        try FileManager.default.createDirectory(at: launch.directory, withIntermediateDirectories: true)
        try Data("not a segment".utf8).write(to: launch.directory.appendingPathComponent("junk"))

        #expect(await launch.recover().values.isEmpty)
        #expect(launch.files.isEmpty)
    }

    @Test("A full segment is closed, and removed once its own items are delivered")
    func segmentRollOver() async {
        let large = String(repeating: "x", count: EventStore.Constants.maxSegmentSize * 3 / 4)
        launch.stage(large + "1", large + "2")
        launch.store.commitAndWait()
        #expect(launch.files.count == 2)

        launch.store.release([1])
        launch.store.drain()
        #expect(launch.files.count == 1)
        #expect(await launch.next().recover().values == [large + "2"])
    }

    @Test("Logs, spans and metrics come back as they were stored")
    func otelPayloadsRoundTrip() async throws {
        let resource = Resource(attributes: ["service.name": .string("app"), "service.version": .string("1.2")])
        let mockLog = makeMockReadableLogRecord(body: .string("hello"), severity: .warn, attributes: ["k": .int(3)])
        let log = ReadableLogRecord(resource: resource,
                                    instrumentationScopeInfo: mockLog.instrumentationScopeInfo,
                                    timestamp: mockLog.timestamp,
                                    severity: mockLog.severity,
                                    body: mockLog.body,
                                    attributes: mockLog.attributes)
        var span = makeMockSpanData(name: "span", attributes: ["k": .string("v")])
        span = span.settingResource(resource)
        let metric = MetricData(resource: Resource(attributes: ["service.name": .string("s")]),
                                instrumentationScopeInfo: InstrumentationScopeInfo(name: "scope", version: "1"),
                                name: "requests",
                                description: "",
                                unit: "1",
                                type: .LongSum,
                                isMonotonic: true,
                                data: SumData(aggregationTemporality: .delta,
                                              points: [LongPointData(startEpochNanos: 1, endEpochNanos: 2, attributes: [:], exemplars: [], value: 42)]))
        launch.store.stage(id: 1, payload: LogItem(log: log))
        launch.store.stage(id: 2, payload: SpanItem(spanData: span))
        launch.store.stage(id: 3, payload: MetricItem(metricData: metric, timestamp: 1234.5))
        launch.store.commitAndWait()

        let items = await launch.next().store.recover()
        try #require(items.count == 3)
        let restoredLog = try #require(items[0].payload as? LogItem).log
        #expect(restoredLog.body == log.body)
        #expect(restoredLog.severity == log.severity)
        #expect(restoredLog.attributes == log.attributes)
        #expect(restoredLog.timestamp == log.timestamp)
        #expect(restoredLog.resource == resource)
        #expect(try #require(items[1].payload as? SpanItem).spanData == span)
        let restoredMetric = try #require(items[2].payload as? MetricItem)
        #expect(restoredMetric.metricData == metric)
        #expect(restoredMetric.timestamp == 1234.5)
        #expect(items[0].exporterTypeId == ObjectIdentifier(OtlpLogExporter.self))
    }
}

@Suite
struct EventQueuePersistenceTests {
    private let launch = Launch(directory: FileManager.default.temporaryDirectory
        .appendingPathComponent("EventQueuePersistenceTests-\(UUID().uuidString)", isDirectory: true))
    private let exporterId = ObjectIdentifier(NoOpExporter.self)

    private func values(_ items: [EventQueueItem]?) -> [String] {
        items?.compactMap { ($0.payload as? TestPayload)?.value } ?? []
    }

    @Test("The queue stores what it admits and releases what it delivers")
    func queueStagesAndReleases() async {
        let queue = EventQueue(store: launch.store)
        await queue.send([TestPayload(value: "a"), TestPayload(value: "b"), TestPayload(value: "c")])
        await queue.removeFirst(id: exporterId, count: 2)
        launch.store.commitAndWait()

        #expect(await launch.next().recover().values == ["c"])
    }

    @Test("Restored items queue behind what this launch already queued")
    func restoreAppends() async throws {
        let queue = EventQueue(store: launch.store)
        await queue.send([TestPayload(value: "old")])
        launch.store.commitAndWait()

        let next = launch.next()
        let nextQueue = EventQueue(store: next.store)
        await nextQueue.send(TestPayload(value: "new"))
        await nextQueue.restore(await next.store.recover())

        let earliest = await nextQueue.earliest(cost: .max, limit: 10, except: [])
        #expect(values(earliest?.items) == ["new", "old"])

        await nextQueue.removeFirst(id: exporterId, count: 2)
        next.store.commitAndWait()
        #expect(next.files.isEmpty)
    }

    @Test("Restored items that no longer fit are dropped and released")
    func restoreOverflow() async {
        let queue = EventQueue(store: launch.store)
        await queue.send([TestPayload(value: "a"), TestPayload(value: "b")])
        launch.store.commitAndWait()

        let next = launch.next()
        let nextQueue = EventQueue(limitSize: 100, exporterLimitSize: 100, store: next.store)
        await nextQueue.send(TestPayload(value: "new"))
        await nextQueue.restore(await next.store.recover())
        next.store.drain()

        #expect(next.files.isEmpty)
    }
}
