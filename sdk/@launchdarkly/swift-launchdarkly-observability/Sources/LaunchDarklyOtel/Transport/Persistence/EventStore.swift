import Foundation
import Darwin
import OSLog
import OpenTelemetrySdk
#if !LD_COCOAPODS
    import Common
#endif

/// Keeps a copy of undelivered queue items on disk, so that a later launch delivers what this one could not.
///
/// The queue still delivers from memory. An item is written only once it has waited `commitDelay` undelivered, or
/// when the app leaves the foreground. The delay is several of the batch worker's intervals, so that an item is
/// delivered before it is written unless delivery is failing. Writes are appended
/// with `write(2)` and never synced: the durability boundary is the kernel's page cache, which the process dying
/// cannot reach.
///
/// Items are appended to segments (see `EventLogFormat`). One delivered or dropped after it was written is recorded
/// as released in its segment, and a segment is removed once nothing in it is still undelivered; the open segment is
/// cut back to its header instead, so a steady stream of deliveries does not create and remove a file each time.
///
/// Every call runs on one serial queue, so staging, writing and releasing an item happen in the order they were asked
/// for.
final class EventStore: @unchecked Sendable {
    enum Constants {
        static let defaultMaxBytes = 5_000_000
        /// Past this a segment is closed to appends, so that it can be removed once its own items are delivered.
        static let maxSegmentSize = 512 * 1024
        /// Past this too, so that a segment's name, which says when it was opened, also says roughly how old its newest
        /// items are.
        static let maxSegmentAge: TimeInterval = 60 * 60
        /// Past the batch worker's interval and an export or two, so that only items whose delivery fails are written.
        static let commitDelay: TimeInterval = 5
        static let commitAndWaitTimeout: TimeInterval = 2
        /// At most this many resources' JSON is kept; past it the cache starts over.
        static let maxCachedResources = 64
        /// A segment opened longer ago than this is removed unread at the next launch.
        static let maxAge: TimeInterval = 24 * 60 * 60
        /// Restored items are named from here up, apart from the ones the queue names.
        static let firstRestoredId: UInt64 = 1 << 63
    }

    private final class Segment {
        let name: String
        /// Nil where a restored segment could not be opened for appending; its releases then go unrecorded.
        var file: EventLogFile?
        var size: Int
        var nextItemNumber: UInt32 = 0
        var liveCount = 0

        init(name: String, file: EventLogFile?, size: Int) {
            self.name = name
            self.file = file
            self.size = size
        }

        var openedAt: Date? {
            Segment.openedAt(name: name)
        }

        static func name(openedAt date: Date) -> String {
            String(format: "%013lld-%@", Int64(date.timeIntervalSince1970 * 1000), UUID().uuidString)
        }

        /// A segment's age is judged by its name rather than by the file's timestamps, which are an API Apple requires
        /// a privacy manifest to declare.
        static func openedAt(name: String) -> Date? {
            guard let prefix = name.split(separator: "-", maxSplits: 1).first,
                  let milliseconds = Int64(prefix)
            else { return nil }
            return Date(timeIntervalSince1970: TimeInterval(milliseconds) / 1000)
        }
    }

    private let directory: URL
    private let maxBytes: Int
    private let commitDelay: TimeInterval
    private let kinds: [UInt16: any PersistableEventPayload.Type]
    private let log: OSLog
    private let uptime: @Sendable () -> TimeInterval
    private let queue = DispatchQueue(label: "com.launchdarkly.observability.eventStore", qos: .utility)
    private let queueKey = DispatchSpecificKey<Void>()

    /// The ids staged, in the order staged, which is also the order of their `stagedAt`. Released ones stay until a
    /// commit passes them.
    private var pendingOrder = [UInt64]()
    private var pending = [UInt64: (payload: any PersistableEventPayload, stagedAt: TimeInterval)]()
    private var isCommitScheduled = false
    /// A process has a resource or two, which every span and log record repeats.
    private var resourceData = [Resource: Data]()
    /// The segment commits append to; nil until the next commit opens one.
    private var current: Segment?
    private var segments = [String: Segment]()
    private var locations = [UInt64: (segment: Segment, itemNumber: UInt32)]()
    private var storedBytes = 0
    private var isDisabled = false
    private var hasRecovered = false
    private var isFull = false
    private var nextRestoredId = Constants.firstRestoredId

    init(directory: URL,
         maxBytes: Int = Constants.defaultMaxBytes,
         commitDelay: TimeInterval = Constants.commitDelay,
         kinds: [any PersistableEventPayload.Type],
         log: OSLog,
         uptime: @escaping @Sendable () -> TimeInterval = { ProcessInfo.processInfo.systemUptime }) {
        self.directory = directory
        self.maxBytes = maxBytes > 0 ? maxBytes : Constants.defaultMaxBytes
        self.commitDelay = commitDelay
        self.kinds = Dictionary(kinds.map { ($0.persistedKind, $0) }, uniquingKeysWith: { first, _ in first })
        self.log = log
        self.uptime = uptime
        queue.setSpecific(key: queueKey, value: ())
    }

    /// App-private, kept across launches and excluded from backup. tvOS may not persist to Application Support, so
    /// there it is Caches, which the system may reclaim.
    static var defaultDirectory: URL? {
        #if os(tvOS)
        let root = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
        #else
        let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        #endif
        return root?
            .appendingPathComponent("com.launchdarkly.observability", isDirectory: true)
            .appendingPathComponent("events", isDirectory: true)
    }

    /// Takes an item the queue has admitted, to be written if it is still undelivered at the next commit.
    func stage(id: UInt64, payload: any PersistableEventPayload) {
        let stagedAt = uptime()
        queue.async { [self] in
            guard !isDisabled
            else { return }
            pending[id] = (payload, stagedAt)
            pendingOrder.append(id)
            scheduleCommit(after: commitDelay)
        }
    }

    /// Forgets items the queue delivered or dropped.
    func release(_ ids: [UInt64]) {
        guard ids.isNotEmpty
        else { return }
        queue.async { [self] in releaseNow(ids) }
    }

    /// Writes every staged item still undelivered, however briefly it has waited.
    func commit() {
        queue.async { [self] in commitNow() }
    }

    /// Writes the staged items that have waited `commitDelay` undelivered, as the store's own timer does.
    func commitDue() {
        queue.async { [self] in commitDueNow() }
    }

    /// `commit()`, returning once the items are with the kernel or `timeout` has passed. For when the process may end
    /// as soon as this returns.
    func commitAndWait(timeout: TimeInterval = Constants.commitAndWaitTimeout) {
        // On the store's own queue, work submitted to it could only run after this returns.
        if DispatchQueue.getSpecific(key: queueKey) != nil {
            commitNow()
            return
        }
        // Waiting on the work item, rather than a semaphore, raises its priority to the waiting thread's.
        let work = DispatchWorkItem { [self] in commitNow() }
        queue.async(execute: work)
        if work.wait(timeout: .now() + timeout) == .timedOut {
            os_log("%{public}@", log: log, type: .debug, "Event storage did not finish writing in time")
        }
    }

    /// Reads what earlier launches left undelivered, once per process. Each item comes back named, so that the queue
    /// releases it like any other.
    func recover() async -> [EventQueueItem] {
        await withCheckedContinuation { continuation in
            queue.async { [self] in continuation.resume(returning: recoverNow()) }
        }
    }

    /// Waits for everything asked of the store so far. For tests.
    func drain() {
        queue.sync { }
    }

    // MARK: - On the queue

    private func scheduleCommit(after delay: TimeInterval) {
        guard !isCommitScheduled
        else { return }
        isCommitScheduled = true
        queue.asyncAfter(deadline: .now() + delay) { [weak self] in
            self?.commitDueNow()
        }
    }

    private func commitNow() {
        let ids = pendingOrder
        pendingOrder.removeAll()
        let staged = ids.compactMap { id in pending.removeValue(forKey: id).map { (id, $0.payload) } }
        store(staged)
    }

    private func commitDueNow() {
        isCommitScheduled = false
        let dueBy = uptime() - commitDelay
        var due = [(UInt64, any PersistableEventPayload)]()
        var passed = 0
        for id in pendingOrder {
            if let staged = pending[id] {
                guard staged.stagedAt <= dueBy
                else { break }
                due.append((id, staged.payload))
                pending[id] = nil
            }
            passed += 1
        }
        pendingOrder.removeFirst(passed)
        store(due)
        if let first = pendingOrder.first, let staged = pending[first] {
            scheduleCommit(after: max(staged.stagedAt - dueBy, 0.001))
        }
    }

    /// Writes `items` in order, up to the byte capacity; the first that does not fit refuses the rest unencoded.
    private func store(_ items: [(UInt64, any PersistableEventPayload)]) {
        guard !isDisabled, items.isNotEmpty
        else { return }

        var frames = [(id: UInt64, frame: Data)]()
        var bytes = storedBytes
        var refused = false
        for (id, payload) in items {
            guard bytes + EventLogFormat.frameOverhead <= maxBytes
            else {
                refused = true
                break
            }
            let frame: Data
            do {
                frame = try encode(payload)
            } catch {
                os_log("%{public}@", log: log, type: .debug, "Could not encode an event to store: \(error)")
                continue
            }
            guard bytes + frame.count <= maxBytes
            else {
                refused = true
                break
            }
            bytes += frame.count
            frames.append((id, frame))
        }
        if refused {
            reportFull()
        } else {
            isFull = false
        }
        append(frames[...])
    }

    /// Appends frames to the open segment, moving on to a new one each time it fills.
    private func append(_ frames: ArraySlice<(id: UInt64, frame: Data)>) {
        var rest = frames
        while rest.isNotEmpty {
            guard let segment = openSegment()
            else { return }

            var size = 0
            var count = 0
            for entry in rest {
                let isFirst = segment.size == EventLogFormat.fileHeaderSize && count == 0
                guard isFirst || segment.size + size + entry.frame.count <= Constants.maxSegmentSize
                else { break }
                size += entry.frame.count
                count += 1
            }
            guard count > 0
            else {
                seal()
                continue
            }
            var bytes = Data(capacity: size)
            for entry in rest.prefix(count) {
                bytes.append(entry.frame)
            }
            guard write(bytes, to: segment)
            else { return }

            for entry in rest.prefix(count) {
                locations[entry.id] = (segment, segment.nextItemNumber)
                segment.nextItemNumber += 1
            }
            segment.liveCount += count
            rest = rest.dropFirst(count)
            if segment.size >= Constants.maxSegmentSize {
                seal()
            }
        }
    }

    private func releaseNow(_ ids: [UInt64]) {
        var released = [String: [UInt32]]()
        for id in ids {
            if pending.removeValue(forKey: id) != nil {
                continue
            }
            guard let location = locations.removeValue(forKey: id)
            else { continue }
            released[location.segment.name, default: []].append(location.itemNumber)
        }
        if pending.isEmpty {
            pendingOrder.removeAll()
        }

        for (name, itemNumbers) in released {
            guard let segment = segments[name]
            else { continue }
            segment.liveCount -= itemNumbers.count
            if segment.liveCount == 0 {
                discard(segment)
                continue
            }
            let frame = EventLogFormat.releaseFrame(itemNumbers: itemNumbers)
            guard let file = segment.file
            else { continue }
            if let failure = file.writeAll(frame) {
                // Left unrecorded, the items are sent again by a later launch only if this one ends first.
                os_log("%{public}@", log: log, type: .debug, "Could not record delivered events: errno \(failure)")
                continue
            }
            segment.size += frame.count
            storedBytes += frame.count
        }
    }

    /// Removes a segment nothing in it is undelivered. The open one is cut back to its header instead, to be appended
    /// to again.
    private func discard(_ segment: Segment) {
        if segment === current, !isStale(segment), let file = segment.file, file.truncate(to: EventLogFormat.fileHeaderSize) {
            storedBytes -= segment.size - EventLogFormat.fileHeaderSize
            segment.size = EventLogFormat.fileHeaderSize
            segment.nextItemNumber = 0
            return
        }
        remove(segment)
    }

    /// Deletes a segment, and forgets where its items were. Those still undelivered are delivered from memory, and are
    /// no longer kept for a later launch.
    private func remove(_ segment: Segment) {
        if segment.liveCount > 0 {
            locations = locations.filter { $0.value.segment !== segment }
        }
        segment.file?.close()
        segment.file = nil
        try? FileManager.default.removeItem(at: url(of: segment.name))
        storedBytes -= segment.size
        segments[segment.name] = nil
        if segment === current {
            current = nil
        }
    }

    /// Closes the open segment to appends. It stays until its own items are delivered.
    private func seal() {
        guard let segment = current
        else { return }
        current = nil
        if segment.liveCount == 0 {
            discard(segment)
        }
    }

    private func isStale(_ segment: Segment) -> Bool {
        guard let openedAt = segment.openedAt
        else { return true }
        return Date().timeIntervalSince(openedAt) > Constants.maxSegmentAge
    }

    private func openSegment() -> Segment? {
        if let current, !isStale(current) {
            return current
        }
        seal()

        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        } catch {
            disable("Could not create the event directory: \(error)")
            return nil
        }
        EventLogFile.excludeFromBackup(directory)

        // Named by when it was opened, so that a later launch reads segments oldest first.
        let name = Segment.name(openedAt: Date())
        guard let file = EventLogFile.open(at: url(of: name), flags: O_WRONLY | O_APPEND | O_CREAT | O_EXCL)
        else {
            disable("Could not open an event segment: errno \(errno)")
            return nil
        }
        if let failure = file.writeAll(EventLogFormat.fileHeader) {
            file.close()
            try? FileManager.default.removeItem(at: url(of: name))
            disable("Could not write to an event segment: errno \(failure)")
            return nil
        }

        let segment = Segment(name: name, file: file, size: EventLogFormat.fileHeaderSize)
        segments[name] = segment
        storedBytes += segment.size
        current = segment
        return segment
    }

    /// Appends to a segment, leaving none of `bytes` in it where the write fails.
    private func write(_ bytes: Data, to segment: Segment) -> Bool {
        guard let file = segment.file
        else { return false }
        guard let failure = file.writeAll(bytes)
        else {
            segment.size += bytes.count
            storedBytes += bytes.count
            return true
        }

        // The items stay in memory, so frames of theirs left behind would be sent twice: once from memory, and again
        // by a later launch. Where they cannot be cut off, the whole segment goes.
        if !file.truncate(to: segment.size) {
            remove(segment)
        }
        current = nil
        disable("Could not write to an event segment: errno \(failure)")
        return false
    }

    /// A payload's frame: its resource, encoded once per resource, and then its own data.
    private func encode(_ payload: any PersistableEventPayload) throws -> Data {
        var resourceBytes: Data?
        if let resource = payload.persistedResource {
            if let cached = resourceData[resource] {
                resourceBytes = cached
            } else {
                let encoded = try PersistedCoding.encode(resource)
                if resourceData.count >= Constants.maxCachedResources {
                    resourceData.removeAll()
                }
                resourceData[resource] = encoded
                resourceBytes = encoded
            }
        }
        let parts = [EventLogFormat.resourcePrefix(resourceBytes), resourceBytes ?? Data(), try payload.persistedData()]
        return EventLogFormat.frame(type: type(of: payload).persistedKind, payloadParts: parts)
    }

    /// Gives up on the disk for the rest of the process. Items are still delivered from memory; they are only no
    /// longer kept for a later launch.
    private func disable(_ reason: String) {
        guard !isDisabled
        else { return }
        isDisabled = true
        pending.removeAll()
        pendingOrder.removeAll()
        os_log("%{public}@", log: log, type: .error, "Events will not be stored for a later launch: \(reason)")
    }

    private func reportFull() {
        guard !isFull
        else { return }
        isFull = true
        os_log("%{public}@", log: log, type: .info, "Event storage is full; newer events are kept in memory only")
    }

    private func recoverNow() -> [EventQueueItem] {
        guard !hasRecovered
        else { return [] }
        hasRecovered = true

        let fileManager = FileManager.default
        guard let names = try? fileManager.contentsOfDirectory(atPath: directory.path)
        else { return [] }

        var items = [EventQueueItem]()
        // Decoded once each, so that the payloads read back with the same resource share one copy.
        var resources = [Data: Resource]()
        for name in names.sorted() where segments[name] == nil {
            let url = url(of: name)
            guard let openedAt = Segment.openedAt(name: name),
                  Date().timeIntervalSince(openedAt) <= Constants.maxAge
            else {
                try? fileManager.removeItem(at: url)
                continue
            }
            guard let contents = try? Data(contentsOf: url),
                  let walk = EventLogFormat.walk(contents)
            else {
                try? fileManager.removeItem(at: url)
                continue
            }

            var released = Set<UInt32>()
            var itemFrames = [(itemNumber: UInt32, frame: EventLogFormat.Frame)]()
            for frame in walk.frames {
                if frame.type == EventLogFormat.releaseFrame {
                    released.formUnion(EventLogFormat.itemNumbers(inRelease: contents.subdata(in: frame.payload)))
                } else {
                    itemFrames.append((UInt32(itemFrames.count), frame))
                }
            }

            var restored = [(itemNumber: UInt32, payload: any PersistableEventPayload)]()
            for (itemNumber, frame) in itemFrames where !released.contains(itemNumber) {
                guard let kind = kinds[frame.type]
                else { continue }
                do {
                    guard let parts = EventLogFormat.splitResource(contents.subdata(in: frame.payload))
                    else { continue }
                    let resource = try parts.resource.map { try decodedResource($0, from: &resources) }
                    restored.append((itemNumber, try kind.init(persistedData: parts.data, resource: resource)))
                } catch {
                    os_log("%{public}@", log: log, type: .debug, "Could not decode a stored event: \(error)")
                }
            }
            guard restored.isNotEmpty
            else {
                try? fileManager.removeItem(at: url)
                continue
            }

            // Releases are appended after the last whole frame, never behind a torn one, where a reader would not
            // reach them.
            var file = EventLogFile.open(at: url, flags: O_WRONLY | O_APPEND)
            if let opened = file, walk.intactLength < contents.count, !opened.truncate(to: walk.intactLength) {
                opened.close()
                file = nil
            }
            let segment = Segment(name: name, file: file, size: file == nil ? contents.count : walk.intactLength)
            segment.nextItemNumber = UInt32(itemFrames.count)
            segment.liveCount = restored.count
            segments[name] = segment
            storedBytes += segment.size

            for (itemNumber, payload) in restored {
                let id = nextRestoredId
                nextRestoredId += 1
                locations[id] = (segment, itemNumber)
                var item = EventQueueItem(payload: payload)
                item.storeId = id
                items.append(item)
            }
        }
        return items
    }

    private func decodedResource(_ data: Data, from resources: inout [Data: Resource]) throws -> Resource {
        if let resource = resources[data] {
            return resource
        }
        let resource = try PersistedCoding.decode(Resource.self, from: data)
        resources[data] = resource
        return resource
    }

    private func url(of name: String) -> URL {
        directory.appendingPathComponent(name, isDirectory: false)
    }
}
