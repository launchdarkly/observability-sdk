import XCTest
import LaunchDarklyObservability
@testable import LDObservabilityReactNative

final class BridgeOptionsTests: XCTestCase {
  func testEmptyObservabilityMapUsesReactNativeDefaults() {
    let options = BridgeOptions.observabilityOptions([:], hostAppVersion: "9.9.9")

    XCTAssertTrue(options.isEnabled)
    XCTAssertEqual(options.serviceName, BridgeOptions.defaultServiceName)
    XCTAssertEqual(options.serviceVersion, "9.9.9")
    XCTAssertEqual(options.otlpEndpoint, BridgeOptions.defaultOtlpEndpoint)
    XCTAssertEqual(options.backendUrl, BridgeOptions.defaultBackendUrl)
    XCTAssertEqual(options.sessionBackgroundTimeout, 15 * 60)
    XCTAssertEqual(options.logsApiLevel, .info)
    XCTAssertFalse(options.instrumentation.screens.isEnabled)
    XCTAssertTrue(options.instrumentation.userTaps.isEnabled)
    XCTAssertTrue(options.analytics.taps.isEnabled)
    if case .none = options.crashReporting.source {} else {
      XCTFail("crash reporting should default to off")
    }
    XCTAssertFalse(options.persistence.isEnabled)
  }

  func testPersistenceMapIsMappedOntoNativeOptions() {
    let enabled = BridgeOptions.observabilityOptions(["persistence": ["isEnabled": true]], hostAppVersion: "")
    XCTAssertTrue(enabled.persistence.isEnabled)
    XCTAssertEqual(enabled.persistence.maxBytes, 5_000_000)

    let capped = BridgeOptions.observabilityOptions(
      ["persistence": ["isEnabled": true, "maxBytes": 1_000_000.0]], hostAppVersion: "")
    XCTAssertTrue(capped.persistence.isEnabled)
    XCTAssertEqual(capped.persistence.maxBytes, 1_000_000)
  }

  func testUploadIntervalIsMappedFromMilliseconds() {
    let options = BridgeOptions.observabilityOptions(["uploadIntervalMillis": 5000.0], hostAppVersion: "")
    XCTAssertEqual(options.uploadInterval, 5)

    let missing = BridgeOptions.observabilityOptions([:], hostAppVersion: "")
    XCTAssertEqual(missing.uploadInterval, BatchWorker.defaultInterval)
  }

  func testObservabilityMapIsMappedOntoNativeOptions() {
    let options = BridgeOptions.observabilityOptions([
      "isEnabled": false,
      "serviceName": "my-app",
      "serviceVersion": "2.0.0",
      "otlpEndpoint": "https://otel.example.com",
      "backendUrl": "https://pub.example.com",
      "contextFriendlyName": "friendly",
      "customHeaders": ["x-a": "1", "x-skip": 2],
      "sessionBackgroundTimeoutMillis": 60000,
      "logsApiLevel": 13,
      "debug": true,
      "metricsEnabled": false,
      "analytics": ["taps": false, "views": false],
      "instrumentation": ["launchTimes": false, "crashReporting": true],
    ], hostAppVersion: "9.9.9")

    XCTAssertFalse(options.isEnabled)
    XCTAssertEqual(options.serviceName, "my-app")
    XCTAssertEqual(options.serviceVersion, "2.0.0")
    XCTAssertEqual(options.otlpEndpoint, "https://otel.example.com")
    XCTAssertEqual(options.backendUrl, "https://pub.example.com")
    XCTAssertEqual(options.contextFriendlyName, "friendly")
    XCTAssertEqual(options.customHeaders, ["x-a": "1"])
    XCTAssertEqual(options.sessionBackgroundTimeout, 60)
    XCTAssertEqual(options.logsApiLevel, .warn)
    XCTAssertTrue(options.isDebug)
    XCTAssertFalse(options.analytics.taps.isEnabled)
    XCTAssertFalse(options.instrumentation.userTaps.isEnabled)
    XCTAssertFalse(options.analytics.screenViews.isEnabled)
    XCTAssertFalse(options.instrumentation.launchTimes.isEnabled)
    if case .metricKit = options.crashReporting.source {} else {
      XCTFail("crashReporting: true should select MetricKit")
    }
  }

  func testLogLevelMapsSeverityNumbersAndTheNoneSentinel() {
    XCTAssertEqual(BridgeOptions.logLevel(nil), .info)
    XCTAssertEqual(BridgeOptions.logLevel(17), .error)
    XCTAssertEqual(BridgeOptions.logLevel(NSNumber(value: Int32.max)), .none)
    XCTAssertEqual(BridgeOptions.logLevel(99), .info)
  }

  func testReplayMapIsMappedOntoNativeOptions() {
    let options = BridgeOptions.replayOptions([
      "isEnabled": false,
      "sampleRate": 0.5,
      "frameRate": 2,
      "scale": -1,
      "imageQuality": 0.8,
      "privacy": [
        "maskTextInputs": false,
        "maskLabels": true,
        "minimumAlpha": 0.1,
        "maskTestIDs": ["secret", 4],
        "unmaskTestIDs": ["public"],
      ],
    ])

    XCTAssertFalse(options.isEnabled)
    XCTAssertEqual(options.sampleRate, 0.5)
    XCTAssertEqual(options.frameRate, 2)
    XCTAssertEqual(options.scale, 1)
    XCTAssertEqual(options.imageQuality, 0.8, accuracy: 0.0001)
    XCTAssertFalse(options.privacy.maskTextInputs)
    XCTAssertTrue(options.privacy.maskLabels)
    XCTAssertEqual(options.privacy.minimumAlpha, 0.1, accuracy: 0.0001)
    XCTAssertEqual(options.privacy.maskAccessibilityIdentifiers, ["secret"])
    XCTAssertEqual(options.privacy.unmaskAccessibilityIdentifiers, ["public"])
  }

  func testReplayCaptureModeIsScreenshotsUnlessViewHierarchyIsAskedFor() {
    if case .viewHierarchy = BridgeOptions.replayOptions(["captureMode": "viewHierarchy"]).captureMode {} else {
      XCTFail("captureMode: 'viewHierarchy' should record the view hierarchy")
    }
    for map in [[:], ["captureMode": "image"], ["captureMode": "unknown"]] {
      if case .image = BridgeOptions.replayOptions(map).captureMode {} else {
        XCTFail("\(map) should record screenshots")
      }
    }
  }

  func testNormalizeKeepsBooleansAndConvertsWholeNumbersToIntegers() {
    let normalized = BridgeValues.normalize([
      "status": NSNumber(value: 200.0),
      "ratio": NSNumber(value: 0.5),
      "flag": NSNumber(value: true),
      "missing": NSNull(),
      "list": [NSNumber(value: 1.0), NSNumber(value: 2.5)],
    ])

    XCTAssertEqual(normalized["status"] as? Int, 200)
    XCTAssertEqual(normalized["ratio"] as? Double, 0.5)
    XCTAssertEqual(normalized["flag"] as? Bool, true)
    XCTAssertNil(normalized["missing"])
    XCTAssertEqual((normalized["list"] as? [Any])?.first as? Int, 1)
    XCTAssertEqual((normalized["list"] as? [Any])?.last as? Double, 2.5)
  }
}
