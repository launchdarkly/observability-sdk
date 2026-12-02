import XCTest
import SessionReplayReactNative

/// Native replay registers its backend session with the id it holds when it starts, and pushes every
/// replay payload to that session. The adapter has to start it on the session id forwarded from JS, or
/// replays can't be matched to the JS telemetry of the same session.
final class SessionReplayClientAdapterTests: XCTestCase {
  private let forwardedSessionId = "rn-adapter-test-session"

  override func setUp() {
    super.setUp()
    URLProtocol.registerClass(ReplayBackendStub.self)
  }

  override func tearDown() {
    URLProtocol.unregisterClass(ReplayBackendStub.self)
    super.tearDown()
  }

  func testReplayInitializesTheForwardedJSSession() async throws {
    let adapter = SessionReplayClientAdapter.shared
    adapter.setMobileKey("mob-rn-adapter-test", options: [
      "sessionId": forwardedSessionId,
      "backendUrl": "https://\(ReplayBackendStub.host)/",
      "otlpEndpoint": "https://\(ReplayBackendStub.host)",
      "isEnabled": true,
      "sampleRate": 1.0,
    ])

    let (started, error) = await withCheckedContinuation { continuation in
      adapter.start(forceEnable: false) { continuation.resume(returning: ($0, $1)) }
    }
    XCTAssertTrue(started, error ?? "")

    let deadline = Date().addingTimeInterval(10)
    while ReplayBackendStub.initializedSessionIds.isEmpty, Date() < deadline {
      try await Task.sleep(nanoseconds: 50_000_000)
    }
    // Leaves room for an initialization of another session to show up.
    try await Task.sleep(nanoseconds: 1_000_000_000)

    let initialized = ReplayBackendStub.initializedSessionIds
    XCTAssertFalse(initialized.isEmpty, "session replay never initialized a backend session")
    XCTAssertEqual(Set(initialized), [forwardedSessionId])
  }
}

/// Answers the observability and replay backend calls for `host` and records the session id of each
/// `initializeSession`. The SDK sends them through `URLSession.shared`, which consults registered protocols.
private final class ReplayBackendStub: URLProtocol {
  static let host = "replay-backend.test"

  private static let lock = NSLock()
  private static var _initializedSessionIds: [String] = []

  static var initializedSessionIds: [String] {
    lock.lock()
    defer { lock.unlock() }
    return _initializedSessionIds
  }

  override class func canInit(with request: URLRequest) -> Bool {
    request.url?.host == host
  }

  override class func canonicalRequest(for request: URLRequest) -> URLRequest {
    request
  }

  override func startLoading() {
    let body = Self.json(from: request)
    var response = #"{"data":{}}"#
    if let query = body?["query"] as? String, query.contains("initializeSession"),
       let sessionId = (body?["variables"] as? [String: Any])?["session_secure_id"] as? String {
      Self.lock.lock()
      Self._initializedSessionIds.append(sessionId)
      Self.lock.unlock()
      response = #"{"data":{"initializeSession":{"secure_id":"\#(sessionId)"}}}"#
    }

    let httpResponse = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Type": "application/json"])!
    client?.urlProtocol(self, didReceive: httpResponse, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(response.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}

  private static func json(from request: URLRequest) -> [String: Any]? {
    guard var data = request.httpBody ?? request.httpBodyStream.map(readAll) else { return nil }
    if request.value(forHTTPHeaderField: "Content-Encoding") == "gzip" {
      guard let inflated = gunzip(data) else { return nil }
      data = inflated
    }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }

  private static func readAll(_ stream: InputStream) -> Data {
    stream.open()
    defer { stream.close() }
    var data = Data()
    var buffer = [UInt8](repeating: 0, count: 16 * 1024)
    while stream.hasBytesAvailable {
      let count = stream.read(&buffer, maxLength: buffer.count)
      guard count > 0 else { break }
      data.append(buffer, count: count)
    }
    return data
  }

  /// The SDK writes a gzip member with a bare 10-byte header, a raw DEFLATE stream and an 8-byte
  /// trailer; Foundation's `.zlib` algorithm is raw DEFLATE.
  private static func gunzip(_ data: Data) -> Data? {
    guard data.count > 18, data[data.startIndex] == 0x1f, data[data.startIndex + 1] == 0x8b else { return nil }
    let deflate = data.subdata(in: (data.startIndex + 10)..<(data.endIndex - 8))
    return try? (deflate as NSData).decompressed(using: .zlib) as Data
  }
}
