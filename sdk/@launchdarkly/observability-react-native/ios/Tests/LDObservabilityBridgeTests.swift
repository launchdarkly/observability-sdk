import XCTest
import LDObservabilityReactNative

/// Native observability owns `session.id`, and session replay registers its backend session with
/// that id. The id reported to JS by `start` has to be the one replay uses, or replays can't be
/// matched to the telemetry of the same session.
final class LDObservabilityBridgeTests: XCTestCase {
  override func setUp() {
    super.setUp()
    URLProtocol.registerClass(ReplayBackendStub.self)
  }

  override func tearDown() {
    URLProtocol.unregisterClass(ReplayBackendStub.self)
    super.tearDown()
  }

  func testReplayInitializesTheSessionReportedByStart() async throws {
    let bridge = LDObservabilityBridge.shared
    let observability: NSDictionary = [
      "backendUrl": "https://\(ReplayBackendStub.host)/",
      "otlpEndpoint": "https://\(ReplayBackendStub.host)",
    ]
    let replay: NSDictionary = ["isEnabled": true, "sampleRate": 1.0]

    let (result, error) = await withCheckedContinuation { continuation in
      bridge.start(
        mobileKey: "mob-rn-bridge-test",
        sdkVersion: "0.0.0-test",
        observability: observability,
        replay: replay
      ) { continuation.resume(returning: ($0, $1)) }
    }
    XCTAssertNil(error)
    let sessionId = try XCTUnwrap(result?["sessionId"] as? String)
    XCTAssertFalse(sessionId.isEmpty)
    XCTAssertEqual(result?["alreadyStarted"] as? Bool, false)

    let deadline = Date().addingTimeInterval(10)
    while ReplayBackendStub.initializedSessionIds.isEmpty, Date() < deadline {
      try await Task.sleep(nanoseconds: 50_000_000)
    }
    XCTAssertEqual(Set(ReplayBackendStub.initializedSessionIds), [bridge.sessionId()])

    // A second start (e.g. after a JS reload) keeps the running SDK.
    let (again, _) = await withCheckedContinuation { continuation in
      bridge.start(
        mobileKey: "mob-rn-bridge-test",
        sdkVersion: "0.0.0-test",
        observability: observability,
        replay: replay
      ) { continuation.resume(returning: ($0, $1)) }
    }
    XCTAssertEqual(again?["alreadyStarted"] as? Bool, true)
    XCTAssertEqual(again?["sessionId"] as? String, bridge.sessionId())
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
