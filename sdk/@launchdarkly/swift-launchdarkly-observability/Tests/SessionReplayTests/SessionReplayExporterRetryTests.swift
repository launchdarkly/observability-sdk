import Testing
import Foundation
import Combine
import CoreGraphics
import OSLog
import Common
@testable import LaunchDarklySessionReplay
@testable import LaunchDarklyObservability
@testable import LaunchDarklyOtel

/// `BatchWorker` sends the same items again whenever `export` throws. These tests rebuild the page from the
/// payloads the backend accepted, so they check what a viewer would see rather than how the retry is done.
struct SessionReplayExporterRetryTests {
    @Test("Baseline: without failures the page shows the current tiles")
    func deliversWithoutFailures() async throws {
        let backend = FlakyReplayBackend()
        let exporter = makeExporter(backend: backend)

        try await exportRetrying(exporter, [image("base", at: 1, isKeyframe: true)])
        try await exportRetrying(exporter, [image("popup", at: 2)])
        try await exportRetrying(exporter, [image(nil, removing: ["popup"], at: 3)])

        let page = ReplayedPage(events: await backend.acceptedEvents)
        #expect(page.tiles == ["base"])
        #expect(page.problems.isEmpty)
    }

    @Test("A rejected first upload is retried with its full snapshot")
    func firstUploadRejected() async throws {
        let backend = FlakyReplayBackend(pushOutcomes: [.reject])
        let exporter = makeExporter(backend: backend)

        try await exportRetrying(exporter, [image("base", at: 1, isKeyframe: true)])

        let page = ReplayedPage(events: await backend.acceptedEvents)
        #expect(page.fullSnapshotCount >= 1, "The player cannot draw anything without a full snapshot")
        #expect(page.tiles == ["base"])
        #expect(page.problems.isEmpty)
    }

    @Test("A failed wake-up payload does not send the delivered items again")
    func wakeUpRejected() async throws {
        // The first push carries the items, the second is the one-time wake-up payload.
        let backend = FlakyReplayBackend(pushOutcomes: [.accept, .reject])
        let exporter = makeExporter(backend: backend)

        try await exportRetrying(exporter, [image("base", at: 1, isKeyframe: true), track("first", at: 1)])
        try await exportRetrying(exporter, [track("second", at: 2)])

        let events = await backend.acceptedEvents
        #expect(customEvents(tagged: "Track", in: events).count == 2, "Each tracked event is delivered once")
        #expect(customEvents(tagged: "Reload", in: events).count == 1, "The wake-up payload is still delivered")
        let page = ReplayedPage(events: events)
        #expect(page.tiles == ["base"])
        #expect(page.problems.isEmpty)
    }

    @Test("A tile whose upload was accepted but timed out can still be removed")
    func overlayResponseLost() async throws {
        // Items, wake-up, then the overlay: stored by the backend, but the client only sees a timeout.
        let backend = FlakyReplayBackend(pushOutcomes: [.accept, .accept, .acceptThenTimeOut])
        let exporter = makeExporter(backend: backend)

        try await exportRetrying(exporter, [image("base", at: 1, isKeyframe: true)])
        try await exportRetrying(exporter, [image("popup", at: 2)])
        try await exportRetrying(exporter, [image(nil, removing: ["popup"], at: 3)])

        let page = ReplayedPage(events: await backend.acceptedEvents)
        #expect(page.tiles == ["base"], "The dismissed popup must not stay on screen")
        #expect(page.problems.isEmpty)
    }

    @Test("Items queued while a timed-out batch waits are delivered once, next to it")
    func retryWithLongerBatch() async throws {
        let backend = FlakyReplayBackend(pushOutcomes: [.acceptThenTimeOut])
        let exporter = makeExporter(backend: backend)
        let batch: [any EventQueueItemPayload] = [image("base", at: 1, isKeyframe: true), track("first", at: 1)]

        await #expect(throws: (any Error).self) { try await export(exporter, batch) }
        try await exportRetrying(exporter, batch + [image("popup", at: 2), track("second", at: 2)])

        let events = await backend.acceptedEvents
        #expect(customEvents(tagged: "Track", in: events).count == 2)
        let page = ReplayedPage(events: events)
        #expect(page.tiles == ["base", "popup"])
        #expect(page.problems.isEmpty)
    }

    @Test("A retry that takes fewer items does not deliver the rest twice")
    func retryWithShorterBatch() async throws {
        let backend = FlakyReplayBackend(pushOutcomes: [.reject])
        let exporter = makeExporter(backend: backend)
        let base = image("base", at: 1, isKeyframe: true)
        let first = track("first", at: 1)

        await #expect(throws: (any Error).self) { try await export(exporter, [base, first]) }
        try await exportRetrying(exporter, [base])
        try await exportRetrying(exporter, [first, track("second", at: 2)])

        let events = await backend.acceptedEvents
        #expect(customEvents(tagged: "Track", in: events).count == 2)
        #expect(ReplayedPage(events: events).tiles == ["base"])
    }

    @Test("After a first batch is dropped, replay starts from the next keyframe")
    func firstBatchDropped() async throws {
        // `BatchWorker` drops a batch answered with HTTP 400 instead of retrying it.
        let backend = FlakyReplayBackend(pushOutcomes: [.refuse])
        let exporter = makeExporter(backend: backend)

        try await exportRetrying(exporter, [image("base", at: 1, isKeyframe: true)])
        try await exportRetrying(exporter, [image("popup", at: 2)])
        #expect(ReplayedPage(events: await backend.acceptedEvents).tiles.isEmpty, "A popup alone is not the screen")

        try await exportRetrying(exporter, [image("next", at: 3, isKeyframe: true, keyFrameId: 2)])

        let page = ReplayedPage(events: await backend.acceptedEvents)
        #expect(page.tiles == ["next"])
        #expect(page.problems.isEmpty)
    }

    @Test("After a later keyframe is dropped, its overlays are not drawn over the old screen")
    func laterKeyframeDropped() async throws {
        // Items, wake-up, then the dropped keyframe.
        let backend = FlakyReplayBackend(pushOutcomes: [.accept, .accept, .refuse])
        let exporter = makeExporter(backend: backend)

        try await exportRetrying(exporter, [image("base", at: 1, isKeyframe: true)])
        try await exportRetrying(exporter, [image("lost", removing: ["base"], at: 2, isKeyframe: true, keyFrameId: 2)])
        try await exportRetrying(exporter, [image("popup", at: 3, keyFrameId: 2)])
        #expect(ReplayedPage(events: await backend.acceptedEvents).tiles == ["base"])

        try await exportRetrying(exporter, [
            image("next", removing: ["lost", "popup"], at: 4, isKeyframe: true, keyFrameId: 3)
        ])

        let page = ReplayedPage(events: await backend.acceptedEvents)
        #expect(page.tiles == ["next"])
        #expect(page.problems.isEmpty)
    }

    @Test("Dropping a batch without images does not interrupt the screen")
    func batchWithoutImagesDropped() async throws {
        let backend = FlakyReplayBackend(pushOutcomes: [.accept, .accept, .refuse])
        let exporter = makeExporter(backend: backend)

        try await exportRetrying(exporter, [image("base", at: 1, isKeyframe: true)])
        try await exportRetrying(exporter, [track("lost", at: 2)])
        try await exportRetrying(exporter, [image("popup", at: 3)])

        let page = ReplayedPage(events: await backend.acceptedEvents)
        #expect(page.tiles == ["base", "popup"])
        #expect(page.problems.isEmpty)
    }
}

// MARK: - Fixtures

private extension SessionReplayExporterRetryTests {
    func export(_ exporter: SessionReplayExporter, _ payloads: [any EventQueueItemPayload]) async throws {
        try await exporter.export(items: payloads.map { EventQueueItem(payload: $0) })
    }

    /// Exports the way `BatchWorker` does: the same items again until `export` stops throwing, or until they are
    /// rejected for good and dropped.
    func exportRetrying(_ exporter: SessionReplayExporter, _ payloads: [any EventQueueItemPayload]) async throws {
        for _ in 0..<5 {
            do {
                try await export(exporter, payloads)
                return
            } catch {
                if BatchWorker.isPermanentRejection(error) { return }
            }
        }
        Issue.record("The batch was never delivered")
    }

    func image(_ name: String?,
               removing: [String] = [],
               at timestamp: TimeInterval,
               isKeyframe: Bool = false,
               keyFrameId: Int = 1) -> ImageItemPayload {
        let adds = name.map {
            [ExportFrame.AddImage(data: Data($0.utf8),
                                  rect: CGRect(x: 0, y: 0, width: 320, height: 480),
                                  imageSignature: signature($0))]
        } ?? []
        let frame = ExportFrame(keyFrameId: keyFrameId,
                                addImages: adds,
                                removeImages: removing.map { .init(keyFrameId: keyFrameId, imageSignature: signature($0)) },
                                originalSize: CGSize(width: 320, height: 480),
                                scale: 1,
                                format: .png,
                                timestamp: timestamp,
                                orientation: 0,
                                isKeyframe: isKeyframe,
                                imageSignature: name.map(signature))
        return ImageItemPayload(exportFrame: frame, sessionId: "test-session")
    }

    func signature(_ name: String) -> ImageSignature {
        let hash = name.utf8.reduce(Int64(7)) { $0 &* 31 &+ Int64($1) }
        return ImageSignature(rows: 1, columns: 1, tileWidth: 320, tileHeight: 480,
                              tileSignatures: [TileSignature(hashLo: hash, hashHi: 0)])
    }

    func track(_ name: String, at timestamp: TimeInterval) -> TrackItemPayload {
        TrackItemPayload(name: name, metricValue: nil, attributes: [String: String](), timestamp: timestamp, sessionId: "test-session")
    }

    func customEvents(tagged tag: String, in events: [[String: Any]]) -> [[String: Any]] {
        events.filter { ($0["data"] as? [String: Any])?["tag"] as? String == tag }
    }

    func makeExporter(backend: FlakyReplayBackend) -> SessionReplayExporter {
        let observabilityContext = ObservabilityContext(
            sdkKey: "mob-test",
            options: ObservabilityOptions(),
            appLifecycleManager: StubLifecycleManager(),
            sessionManager: StubSessionManager(),
            transportService: StubTransportService(),
            sessionAttributes: [:],
            screenViews: Empty().eraseToAnyPublisher(),
            clicks: Empty().eraseToAnyPublisher(),
            tracks: Empty().eraseToAnyPublisher(),
            appLifecycleEvents: Empty().eraseToAnyPublisher()
        )
        let url = URL(string: "https://replay.test/")!
        let context = SessionReplayContext(sdkKey: "mob-test",
                                           serviceName: "test",
                                           backendUrl: url,
                                           log: .disabled,
                                           observabilityContext: observabilityContext,
                                           compression: .overlayTiles())
        let apiService = SessionReplayAPIService(gqlClient: GraphQLClient(endpoint: url, network: backend))
        return SessionReplayExporter(context: context, replayApiService: apiService, title: "test", appLaunchSignal: nil)
    }
}

/// The part of rrweb's replay these tests need: full snapshots, node adds and node removes.
private struct ReplayedPage {
    private(set) var fullSnapshotCount = 0
    /// Mutations the player could not apply.
    private(set) var problems: [String] = []
    private var tileNames: [Int: String] = [:]
    private var nodeIds: Set<Int> = []

    /// Names of the tiles on the page, in the order they were added.
    var tiles: [String] {
        tileNames.sorted { $0.key < $1.key }.map(\.value)
    }

    init(events: [[String: Any]]) {
        for event in events {
            guard let data = event["data"] as? [String: Any] else { continue }
            switch event["type"] as? Int {
            case EventType.FullSnapshot.rawValue:
                fullSnapshotCount += 1
                nodeIds = []
                tileNames = [:]
                if let node = data["node"] as? [String: Any] { insert(node) }
            case EventType.IncrementalSnapshot.rawValue
                where data["source"] as? Int == IncrementalSource.mutation.rawValue:
                apply(mutation: data)
            default:
                break
            }
        }
    }

    private mutating func apply(mutation: [String: Any]) {
        for remove in mutation["removes"] as? [[String: Any]] ?? [] {
            guard let id = remove["id"] as? Int, nodeIds.remove(id) != nil else {
                problems.append("removes an unknown node: \(remove)")
                continue
            }
            tileNames[id] = nil
        }
        for add in mutation["adds"] as? [[String: Any]] ?? [] {
            guard let parentId = add["parentId"] as? Int, nodeIds.contains(parentId),
                  let node = add["node"] as? [String: Any] else {
                problems.append("adds to a parent that is not on the page: \(add["parentId"] ?? "nil")")
                continue
            }
            insert(node)
        }
    }

    private mutating func insert(_ node: [String: Any]) {
        if let id = node["id"] as? Int {
            nodeIds.insert(id)
            if let source = (node["attributes"] as? [String: Any])?["src"] as? String,
               let encoded = source.components(separatedBy: "base64,").last,
               let data = Data(base64Encoded: encoded) {
                tileNames[id] = String(decoding: data, as: UTF8.self)
            }
        }
        for child in node["childNodes"] as? [[String: Any]] ?? [] { insert(child) }
    }
}

/// Plays back one scripted outcome per `pushPayload`, then accepts everything. Like the real backend, it keeps one
/// payload per `payload_id` and replays them in id order.
private actor FlakyReplayBackend: HttpServicing {
    enum Outcome {
        case accept
        /// The backend never stores the payload.
        case reject
        /// The backend answers HTTP 400, after which the batch is not sent again.
        case refuse
        /// The backend stores the payload, but the response never reaches the client.
        case acceptThenTimeOut
    }

    private var acceptedPayloads: [Int: [[String: Any]]] = [:]
    var acceptedEvents: [[String: Any]] {
        acceptedPayloads.sorted { $0.key < $1.key }.flatMap(\.value)
    }
    private var pushOutcomes: [Outcome]

    init(pushOutcomes: [Outcome] = []) {
        self.pushOutcomes = pushOutcomes
    }

    func send(_ request: URLRequest) async throws -> Data {
        let body = try JSONSerialization.jsonObject(with: gunzip(request.httpBody ?? Data())) as? [String: Any]
        let query = body?["query"] as? String ?? ""
        let variables = body?["variables"] as? [String: Any]

        if query.contains("mutation initializeSession") {
            let sessionId = variables?["session_secure_id"] as? String ?? ""
            return Data(#"{"data":{"initializeSession":{"secure_id":"\#(sessionId)"}}}"#.utf8)
        }
        guard query.contains("mutation PushPayload") else { return Data(#"{"data":{}}"#.utf8) }

        let outcome = pushOutcomes.isEmpty ? .accept : pushOutcomes.removeFirst()
        if outcome == .reject { throw NetworkError.httpStatus(503, data: nil) }
        if outcome == .refuse { throw NetworkError.httpStatus(400, data: nil) }

        let input = variables?["events"] as? [String: Any]
        let payloadId = Int(variables?["payload_id"] as? String ?? "") ?? -1
        acceptedPayloads[payloadId] = input?["events"] as? [[String: Any]] ?? []
        if outcome == .acceptThenTimeOut { throw NetworkError.transport(URLError(.timedOut)) }
        return Data(#"{"data":{}}"#.utf8)
    }

    /// GraphQLClient gzips every body: a 10-byte header, raw DEFLATE (Foundation's `.zlib`), an 8-byte trailer.
    private func gunzip(_ data: Data) throws -> Data {
        guard data.count > 18, data[data.startIndex] == 0x1f, data[data.startIndex + 1] == 0x8b else { return data }
        let deflate = data.subdata(in: (data.startIndex + 10)..<(data.endIndex - 8))
        return try (deflate as NSData).decompressed(using: .zlib) as Data
    }
}

private final class StubSessionManager: SessionManaging {
    let sessionInfo = SessionInfo(id: "test-session", startTime: Date())
    func publisher() -> AnyPublisher<SessionInfo, Never> { Empty().eraseToAnyPublisher() }
    func start(sessionId: String, isCustomSession: Bool) {}
}

private final class StubLifecycleManager: AppLifecycleManaging {
    func publisher() -> AnyPublisher<AppLifeCycleEvent, Never> { Empty().eraseToAnyPublisher() }
}

private final class StubTransportService: TransportServicing {
    let eventQueue = EventQueue()
    var batchWorker: BatchWorker

    init() {
        batchWorker = BatchWorker(eventQueue: eventQueue, log: .disabled)
    }

    func start() {}
    func stop() {}
}
