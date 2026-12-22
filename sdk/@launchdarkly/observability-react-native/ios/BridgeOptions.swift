import Foundation
import LaunchDarklyObservability
import LaunchDarklySessionReplay

/// Maps the option dictionaries sent by the JS `start` call onto the native SDK options.
///
/// The dictionaries mirror Flutter's `LDObservabilityOptions` / `LDSessionReplayOptions` wire
/// DTOs (see `src/native/NativeLDObservabilityReactNative.ts`). The JS side always sends a fully
/// normalized dictionary; the defaults here only apply when a key is missing. Mirrors
/// `BridgeOptions.kt` on Android.
enum BridgeOptions {
  static let distroName = "observability-react-native-ios"
  static let defaultServiceName = "launchdarkly-observability-react-native"
  static let defaultOtlpEndpoint = "https://otel.observability.app.launchdarkly.com:4318"
  static let defaultBackendUrl = "https://pub.observability.app.launchdarkly.com"

  static func observabilityOptions(_ map: [String: Any], hostAppVersion: String) -> ObservabilityOptions {
    let analytics = dictionary(map["analytics"])
    let instrumentation = dictionary(map["instrumentation"])
    let traces = dictionary(map["traces"])
    let persistence = dictionary(map["persistence"])

    // A single `analytics.taps` flag drives both tap detection (`instrumentation.userTaps`) and
    // publishing `click` spans (`analytics.taps`), matching Android and Flutter.
    let tapsEnabled = bool(analytics["taps"]) ?? true
    // Off unless requested: a React Native app usually ships its own crash reporter. MetricKit
    // needs no extra dependency, unlike KSCrash.
    let crashReportingEnabled = bool(instrumentation["crashReporting"]) ?? false

    return ObservabilityOptions(
      isEnabled: bool(map["isEnabled"]) ?? true,
      serviceName: nonBlankString(map["serviceName"]) ?? defaultServiceName,
      serviceVersion: nonBlankString(map["serviceVersion"]) ?? hostAppVersion,
      otlpEndpoint: nonBlankString(map["otlpEndpoint"]) ?? defaultOtlpEndpoint,
      backendUrl: nonBlankString(map["backendUrl"]) ?? defaultBackendUrl,
      contextFriendlyName: nonBlankString(map["contextFriendlyName"]),
      resourceAttributes: AttributeConverter.convert(BridgeValues.normalize(dictionary(map["attributes"]))),
      customHeaders: BridgeValues.stringMap(map["customHeaders"]),
      sessionBackgroundTimeout: number(map["sessionBackgroundTimeoutMillis"])
        .map { $0.doubleValue / 1000.0 } ?? 15 * 60,
      isDebug: bool(map["debug"]) ?? false,
      logsApiLevel: logLevel(number(map["logsApiLevel"])),
      tracesApi: ObservabilityOptions.AppTracing(
        includeErrors: bool(traces["includeErrors"]) ?? true,
        includeSpans: bool(traces["includeSpans"]) ?? true
      ),
      metricsApi: (bool(map["metricsEnabled"]) ?? true) ? .enabled : .disabled,
      crashReporting: crashReportingEnabled ? .metricKit : .disabled,
      instrumentation: ObservabilityOptions.Instrumentation(
        urlSession: .disabled,
        userTaps: tapsEnabled ? .enabled : .disabled,
        memory: .disabled,
        memoryWarnings: .disabled,
        cpu: .disabled,
        launchTimes: (bool(instrumentation["launchTimes"]) ?? true) ? .enabled : .disabled,
        // JS reports navigation through trackScreenView. UIViewController swizzling would only
        // see React Native's container controllers and overwrite the route JS reported.
        screens: .disabled
      ),
      analytics: ObservabilityOptions.Analytics(
        taps: tapsEnabled ? .enabled : .disabled,
        trackEvents: (bool(analytics["trackEvents"]) ?? true) ? .enabled : .disabled,
        screenViews: (bool(analytics["views"]) ?? true) ? .enabled : .disabled,
        appLifecycle: (bool(analytics["appLifecycle"]) ?? true) ? .enabled : .disabled,
        appLaunch: (bool(analytics["appLaunch"]) ?? true) ? .enabled : .disabled
      ),
      persistence: ObservabilityOptions.Persistence(
        isEnabled: bool(persistence["isEnabled"]) ?? false,
        maxBytes: number(persistence["maxBytes"])?.intValue ?? ObservabilityOptions.Persistence.enabled.maxBytes
      ),
      uploadInterval: number(map["uploadIntervalMillis"])
        .map { $0.doubleValue / 1000.0 }
        .flatMap { $0 > 0 ? $0 : nil } ?? BatchWorker.defaultInterval
    )
  }

  static func replayOptions(_ map: [String: Any]) -> SessionReplayOptions {
    let privacy = dictionary(map["privacy"])
    let maskLabels = bool(privacy["maskLabels"]) ?? false
    // React Native <Text> renders to RCTTextView (Paper) or RCTParagraphComponentView (Fabric),
    // neither of which extends UILabel, so `maskLabels` alone does not cover RN text.
    let maskUIViews: [AnyClass] = maskLabels
      ? ["RCTTextView", "RCTParagraphComponentView"].compactMap { NSClassFromString($0) }
      : []
    let scale = number(map["scale"])?.doubleValue ?? 1.0

    return SessionReplayOptions(
      isEnabled: bool(map["isEnabled"]) ?? true,
      sampleRate: number(map["sampleRate"])?.doubleValue ?? 1.0,
      serviceName: nonBlankString(map["serviceName"]) ?? defaultServiceName,
      privacy: SessionReplayOptions.PrivacyOptions(
        maskTextInputs: bool(privacy["maskTextInputs"]) ?? true,
        maskWebViews: bool(privacy["maskWebViews"]) ?? false,
        maskLabels: maskLabels,
        maskImages: bool(privacy["maskImages"]) ?? false,
        maskUIViews: maskUIViews,
        // React Native writes `testID` to the accessibility identifier.
        maskAccessibilityIdentifiers: stringList(privacy["maskTestIDs"]),
        unmaskAccessibilityIdentifiers: stringList(privacy["unmaskTestIDs"]),
        minimumAlpha: CGFloat(number(privacy["minimumAlpha"])?.doubleValue ?? 0.02)
      ),
      frameRate: number(map["frameRate"])?.doubleValue ?? 1.0,
      scale: scale > 0 ? CGFloat(scale) : 1.0,
      imageQuality: CGFloat(number(map["imageQuality"])?.doubleValue ?? 0.3),
      captureMode: captureMode(map["captureMode"])
    )
  }

  /// Anything but `'viewHierarchy'` keeps the native default, screenshots.
  static func captureMode(_ value: Any?) -> SessionReplayOptions.CaptureMode {
    value as? String == "viewHierarchy" ? .viewHierarchy() : .image
  }

  /// Maps an OpenTelemetry severity number onto `ObservabilityOptions.LogLevel`. `0x7fffffff`
  /// (the JS `ObservabilityLogLevel.none`) maps to `.none`.
  static func logLevel(_ severity: NSNumber?) -> ObservabilityOptions.LogLevel {
    guard let severity = severity?.int64Value else { return .info }
    if severity >= Int64(Int32.max) { return .none }
    return ObservabilityOptions.LogLevel(rawValue: Int(severity)) ?? .info
  }

  static func dictionary(_ value: Any?) -> [String: Any] {
    (value as? [String: Any]) ?? [:]
  }

  private static func bool(_ value: Any?) -> Bool? {
    guard let number = value as? NSNumber, BridgeValues.isBoolean(number) else { return nil }
    return number.boolValue
  }

  private static func number(_ value: Any?) -> NSNumber? {
    guard let number = value as? NSNumber, !BridgeValues.isBoolean(number) else { return nil }
    return number
  }

  private static func nonBlankString(_ value: Any?) -> String? {
    guard let string = (value as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
          !string.isEmpty else { return nil }
    return string
  }

  private static func stringList(_ value: Any?) -> [String] {
    (value as? [Any])?.compactMap { $0 as? String } ?? []
  }
}

/// Conversions for values that crossed the React Native bridge. Mirrors `BridgeValues` in
/// `BridgeOptions.kt`.
enum BridgeValues {
  private static let maxSafeInteger = 9_007_199_254_740_991.0

  static func isBoolean(_ number: NSNumber) -> Bool {
    CFGetTypeID(number) == CFBooleanGetTypeID()
  }

  /// JS numbers arrive as double `NSNumber`s. Whole numbers within the JS safe-integer range
  /// become `Int` so attributes such as `http.response.status_code` keep an integer type, as
  /// they do on Android and in the JS OTLP exporter. Booleans stay booleans and `NSNull` is
  /// dropped.
  static func normalize(_ value: Any) -> Any? {
    switch value {
    case is NSNull:
      return nil
    case let number as NSNumber:
      if isBoolean(number) { return number.boolValue }
      let double = number.doubleValue
      if double.rounded() == double && abs(double) <= maxSafeInteger {
        return Int(double)
      }
      return double
    case let dictionary as [String: Any]:
      return normalize(dictionary)
    case let array as [Any]:
      return array.compactMap { normalize($0) }
    default:
      return value
    }
  }

  static func normalize(_ dictionary: [String: Any]) -> [String: Any] {
    var result = [String: Any](minimumCapacity: dictionary.count)
    for (key, value) in dictionary {
      if let normalized = normalize(value) {
        result[key] = normalized
      }
    }
    return result
  }

  static func stringMap(_ value: Any?) -> [String: String] {
    guard let dictionary = value as? [String: Any] else { return [:] }
    return dictionary.compactMapValues { $0 as? String }
  }
}
