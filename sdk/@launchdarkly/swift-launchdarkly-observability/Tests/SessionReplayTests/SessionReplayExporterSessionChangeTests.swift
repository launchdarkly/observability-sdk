import Testing
import Foundation
import Combine
import OSLog
import Common
@testable import LaunchDarklySessionReplay
@testable import LaunchDarklyObservability

/// A session that changes while the exporter is still initializing the previous one must not keep the
/// previous session: every later payload would be pushed to it.
struct SessionReplayExporterSessionChangeTests {
    @Test("A session started during initialization is the one payloads are pushed to")
    func sessionChangedDuringInitialization() async throws {
        let sessionManager = FakeSessionManager(id: "placeholder-session")
        let backend = StubReplayBackend()
        let exporter = makeExporter(sessionManager: sessionManager, backend: backend)

        let preparing = Task { await exporter.prepareSession() }
        try await waitUntil { await backend.isHoldingInitialize }

        sessionManager.start(sessionId: "host-session", isCustomSession: true)
        // The exporter applies session changes from an unstructured task, which a busy runner can
        // delay well past the held request; release it only once the change has landed.
        try await waitUntil { await exporter.sessionInfo?.id == "host-session" }
        await backend.releaseInitialize()
        await preparing.value

        try await exporter.export(items: [
            EventQueueItem(payload: TrackItemPayload(name: "purchase",
                                                     metricValue: 9.99,
                                                     attributes: ["currency": .string("USD")],
                                                     timestamp: Date().timeIntervalSince1970,
                                                     sessionId: "host-session"))
        ])

        #expect(await backend.initializedSessionIds == ["placeholder-session", "host-session"])
        let pushed = await backend.pushedSessionIds
        #expect(!pushed.isEmpty)
        #expect(pushed.allSatisfy { $0 == "host-session" })
    }

    private func makeExporter(sessionManager: FakeSessionManager, backend: StubReplayBackend) -> SessionReplayExporter {
        let observabilityContext = ObservabilityContext(
            sdkKey: "mob-test",
            options: ObservabilityOptions(),
            appLifecycleManager: FakeLifecycleManager(),
            sessionManager: sessionManager,
            transportService: FakeTransportService(),
            sessionAttributes: [:],
            screenViews: Empty().eraseToAnyPublisher(),
            clicks: Empty().eraseToAnyPublisher(),
            tracks: Empty().eraseToAnyPublisher(),
            appLifecycleEvents: Empty().eraseToAnyPublisher()
        )
        let context = SessionReplayContext(sdkKey: "mob-test",
                                           serviceName: "test",
                                           backendUrl: URL(string: "https://replay.test/")!,
                                           log: .disabled,
                                           observabilityContext: observabilityContext,
                                           compression: .screenImage)
        let apiService = SessionReplayAPIService(gqlClient: GraphQLClient(endpoint: URL(string: "https://replay.test/")!,
                                                                          network: backend))
        return SessionReplayExporter(context: context, replayApiService: apiService, title: "test", appLaunchSignal: nil)
    }

    private func waitUntil(timeout: TimeInterval = 30, _ condition: () async -> Bool) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while !(await condition()) {
            guard Date() < deadline else {
                Issue.record("Timed out waiting for condition")
                return
            }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
    }
}

private final class FakeSessionManager: SessionManaging, @unchecked Sendable {
    private let subject = PassthroughSubject<SessionInfo, Never>()
    private let lock = NSLock()
    private var _sessionInfo: SessionInfo

    init(id: String) {
        _sessionInfo = SessionInfo(id: id, startTime: Date())
    }

    var sessionInfo: SessionInfo {
        lock.lock()
        defer { lock.unlock() }
        return _sessionInfo
    }

    func publisher() -> AnyPublisher<SessionInfo, Never> {
        subject.eraseToAnyPublisher()
    }

    func start(sessionId: String, isCustomSession: Bool) {
        let info = SessionInfo(id: sessionId, startTime: Date())
        lock.lock()
        _sessionInfo = info
        lock.unlock()
        subject.send(info)
    }
}

private final class FakeLifecycleManager: AppLifecycleManaging {
    func publisher() -> AnyPublisher<AppLifeCycleEvent, Never> {
        Empty().eraseToAnyPublisher()
    }
}

private final class FakeTransportService: TransportServicing {
    let eventQueue = EventQueue()
    var batchWorker: BatchWorker

    init() {
        batchWorker = BatchWorker(eventQueue: eventQueue, log: .disabled)
    }

    func start() {}
    func stop() {}
}

/// Answers the replay GraphQL operations, holding the first `initializeSession` until released.
private actor StubReplayBackend: HttpServicing {
    private(set) var initializedSessionIds: [String] = []
    private(set) var pushedSessionIds: [String] = []
    private var shouldHoldInitialize = true
    private var heldInitialize: CheckedContinuation<Void, Never>?

    var isHoldingInitialize: Bool { heldInitialize != nil }

    func releaseInitialize() {
        heldInitialize?.resume()
        heldInitialize = nil
    }

    func send(_ request: URLRequest) async throws -> Data {
        let body = try JSONSerialization.jsonObject(with: try gunzip(request.httpBody ?? Data())) as? [String: Any]
        let query = body?["query"] as? String ?? ""
        let sessionId = (body?["variables"] as? [String: Any])?["session_secure_id"] as? String ?? ""

        if query.contains("mutation initializeSession") {
            initializedSessionIds.append(sessionId)
            if shouldHoldInitialize {
                shouldHoldInitialize = false
                await withCheckedContinuation { heldInitialize = $0 }
            }
            return Data(#"{"data":{"initializeSession":{"secure_id":"\#(sessionId)"}}}"#.utf8)
        }
        if query.contains("mutation PushPayload") {
            pushedSessionIds.append(sessionId)
        }
        return Data(#"{"data":{}}"#.utf8)
    }

    /// GraphQLClient gzips every body. A gzip member is a 10-byte header (no optional fields here), a raw
    /// DEFLATE stream, and an 8-byte trailer; Foundation's `.zlib` algorithm is raw DEFLATE.
    private func gunzip(_ data: Data) throws -> Data {
        guard data.count > 18, data[data.startIndex] == 0x1f, data[data.startIndex + 1] == 0x8b else {
            return data
        }
        let deflate = data.subdata(in: (data.startIndex + 10)..<(data.endIndex - 8))
        return try (deflate as NSData).decompressed(using: .zlib) as Data
    }
}
