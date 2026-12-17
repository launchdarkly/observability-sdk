import Foundation
import LaunchDarkly
import LaunchDarklyObservability
import LaunchDarklySessionReplay

/// Process-wide owner of the native observability + session replay stack.
///
/// Ported from the Flutter plugin's `LDNativeApiImpl.swift`. iOS has no standalone observability
/// init, so the plugins are hosted by an offline `LDClient` (the React Native app evaluates flags
/// in JS). The state is a singleton so it outlives the React Native instance: a JS reload creates
/// a new module, but the native SDK keeps running and the next `start` reports `alreadyStarted`.
@objc(LDObservabilityBridge)
public final class LDObservabilityBridge: NSObject {
  @objc public static let shared = LDObservabilityBridge()

  private let lock = NSLock()
  // Each start/stop/shutdown appends a Task that awaits the previous one, serializing them.
  private var lastTask: Task<Void, Never> = Task {}
  @MainActor private var started = false

  private override init() {
    super.init()
  }

  @objc public var nativeVersion: String {
    LaunchDarklyObservability.sdkVersion
  }

  @objc public func sessionId() -> String {
    LDObserve.shared.context?.sessionManager.sessionInfo.id ?? ""
  }

  @objc public func start(
    mobileKey: String,
    sdkVersion: String,
    observability: NSDictionary,
    replay: NSDictionary?,
    completion: @escaping (NSDictionary?, String?) -> Void
  ) {
    let observabilityMap = BridgeOptions.dictionary(observability)
    let replayMap = replay.map { BridgeOptions.dictionary($0) }
    enqueue { @MainActor [weak self] in
      guard let self else { return }
      if self.started {
        completion(self.startResult(alreadyStarted: true), nil)
        return
      }
      let config = self.makeConfig(
        mobileKey: mobileKey,
        sdkVersion: sdkVersion,
        observability: observabilityMap,
        replay: replayMap
      )
      guard let context = Self.makeAnonymousContext() else {
        completion(nil, "Could not build the anonymous LaunchDarkly context.")
        return
      }
      // Resolve only after LDClient.start completes: by then the Observability plugin has
      // published its service, so the native tracer and logger are available to exportSpans and
      // recordLog. The client is offline, so this completes without waiting for flags.
      await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
        LDClient.start(config: config, context: context, startWaitSeconds: 0) { _ in
          continuation.resume()
        }
      }
      self.started = true
      completion(self.startResult(alreadyStarted: false), nil)
    }
  }

  // Re-creates each JS span on the native tracer so the native pipeline stamps `session.id`,
  // samples, batches, and delivers it.
  @objc public func exportSpans(_ spans: NSArray) {
    guard let tracer = ObjcLDObserveBridge.getObjcTracer() else { return }
    for case let span as [String: Any] in spans {
      let start = (span["startTimeSeconds"] as? NSNumber)?.doubleValue ?? 0
      let builder = tracer.spanBuilder(
        name: span["name"] as? String ?? "",
        startTime: start,
        traceId: span["traceId"] as? String ?? "",
        spanId: span["spanId"] as? String ?? "",
        parentSpanId: span["parentSpanId"] as? String ?? ""
      )
      let attributes = BridgeValues.normalize(BridgeOptions.dictionary(span["attributes"]))
      if !attributes.isEmpty {
        builder.setAttributes(attributes as NSDictionary)
      }
      for case let event as [String: Any] in (span["events"] as? [Any]) ?? [] {
        let name = event["name"] as? String ?? ""
        let eventAttributes = BridgeValues.normalize(BridgeOptions.dictionary(event["attributes"]))
        if eventAttributes.isEmpty {
          builder.addEvent(name: name)
        } else {
          builder.addEvent(name: name, attributes: eventAttributes as NSDictionary)
        }
      }
      if let status = (span["statusCode"] as? NSNumber)?.intValue, status != 0 {
        builder.setStatus(code: status)
      }
      builder.end(time: (span["endTimeSeconds"] as? NSNumber)?.doubleValue ?? start)
    }
  }

  @objc public func recordLog(_ log: NSDictionary) {
    guard let logger = ObjcLDObserveBridge.getObjcLogger() else { return }
    let map = BridgeOptions.dictionary(log)
    logger.recordLog(
      message: map["message"] as? String ?? "",
      severity: (map["severityNumber"] as? NSNumber)?.intValue ?? 9,
      traceId: (map["traceId"] as? String).flatMap { $0.isEmpty ? nil : $0 },
      spanId: (map["spanId"] as? String).flatMap { $0.isEmpty ? nil : $0 },
      isInternal: (map["isInternal"] as? Bool) ?? false,
      attributes: BridgeValues.normalize(BridgeOptions.dictionary(map["attributes"]))
    )
  }

  @objc public func recordMetric(_ metric: NSDictionary) {
    let map = BridgeOptions.dictionary(metric)
    guard let name = map["name"] as? String,
          let value = (map["value"] as? NSNumber)?.doubleValue else { return }
    let attributes = AttributeConverter.convert(
      BridgeValues.normalize(BridgeOptions.dictionary(map["attributes"]))
    )
    let nativeMetric = Metric(name: name, value: value, attributes: attributes)
    switch map["kind"] as? String {
    case "count": LDObserve.shared.recordCount(metric: nativeMetric)
    case "incr": LDObserve.shared.recordIncr(metric: nativeMetric)
    case "histogram": LDObserve.shared.recordHistogram(metric: nativeMetric)
    case "upDownCounter": LDObserve.shared.recordUpDownCounter(metric: nativeMetric)
    default: LDObserve.shared.recordMetric(metric: nativeMetric)
    }
  }

  // Native `track` emits the `track` span and the Session Replay `Track` timeline event, which is
  // why JS routes track here instead of through exportSpans.
  @objc public func track(_ event: NSDictionary) {
    let map = BridgeOptions.dictionary(event)
    guard let key = map["key"] as? String else { return }
    onMainInOrder {
      ObjcLDObserveBridge.track(
        key: key,
        data: (map["data"] as? [String: Any]).map { BridgeValues.normalize($0) },
        metricValue: map["metricValue"] as? NSNumber,
        contextKeys: (map["contextKeys"] as? [String: Any]).map { BridgeValues.stringMap($0) },
        traceId: map["traceId"] as? String,
        parentSpanId: map["parentSpanId"] as? String
      )
    }
  }

  @objc public func identify(
    contextKeys: NSDictionary,
    canonicalKey: String,
    completed: Bool,
    observabilityHook: Bool
  ) {
    let keys = BridgeValues.stringMap(BridgeOptions.dictionary(contextKeys)) as NSDictionary
    onMainInOrder {
      if observabilityHook {
        ObjcLDObserveBridge.getObservabilityHookProxy()?.afterIdentify(
          contextKeys: keys,
          canonicalKey: canonicalKey,
          completed: completed
        )
      }
      LDReplay.shared.hookProxy?.afterIdentify(
        contextKeys: keys,
        canonicalKey: canonicalKey,
        completed: completed
      )
    }
  }

  @objc public func trackScreenView(_ view: NSDictionary) {
    let map = BridgeOptions.dictionary(view)
    guard let name = map["name"] as? String else { return }
    onMainInOrder {
      LDObserve.shared.trackScreenView(
        name: name,
        screenClass: map["screenClass"] as? String,
        screenId: map["screenId"] as? String,
        category: map["category"] as? String,
        properties: (map["properties"] as? [String: Any]).map { BridgeValues.normalize($0) }
      )
    }
  }

  @objc public func trackClick(_ click: NSDictionary) {
    let map = BridgeOptions.dictionary(click)
    onMainInOrder {
      LDObserve.shared.trackClick(
        id: map["id"] as? String,
        tag: map["tag"] as? String,
        classname: map["classname"] as? String,
        text: map["text"] as? String,
        xpath: map["xpath"] as? String,
        screenId: map["screenId"] as? String,
        x: (map["x"] as? NSNumber)?.intValue,
        y: (map["y"] as? NSNumber)?.intValue,
        // The bridge carries epoch millis (matching Android); iOS times events in seconds.
        timestamp: (map["timestampMillis"] as? NSNumber).map { $0.doubleValue / 1000.0 },
        properties: (map["properties"] as? [String: Any]).map { BridgeValues.normalize($0) }
      )
    }
  }

  /// Starts recording regardless of the configured `isEnabled`; sampling still applies.
  @objc public func startSessionReplay(completion: @escaping (String?) -> Void) {
    enqueue { @MainActor in
      switch LDReplay.shared.start(ignoreSampling: false) {
      case .started, .alreadyStarted, .sampledOut:
        // Being sampled out is a legitimate outcome of honoring sampleRate, not a failure.
        completion(nil)
      case .unavailable:
        completion("Session replay is unavailable; start observability with session replay options first.")
      case .unrecoverableError:
        completion("LaunchDarkly refused session replay for this launch; it is retried on the next launch.")
      }
    }
  }

  @objc public func stopSessionReplay(completion: @escaping () -> Void) {
    enqueue { @MainActor in
      LDReplay.shared.stop()
      completion()
    }
  }

  /// Asks the native SDK to send queued telemetry now, without waiting for the upload. This SDK
  /// version has no public observability flush; replay's flush drains the transport it shares with
  /// observability, so it only has an effect when session replay is configured.
  @objc public func flush(completion: @escaping () -> Void) {
    enqueue { @MainActor in
      await LDReplay.shared.flush()
      completion()
    }
  }

  // Session replay is the only native component with a teardown; the observability SDK keeps
  // its automatic instrumentation running, matching Flutter.
  @objc public func shutdown(completion: @escaping () -> Void) {
    enqueue { @MainActor in
      LDReplay.shared.stop()
      await LDReplay.shared.flush()
      completion()
    }
  }

  // Identify, screen views, clicks and track feed the session replay timeline, so they must reach
  // native in the order JS sent them. Separate `Task { @MainActor }` blocks don't guarantee that;
  // the main dispatch queue is FIFO.
  private func onMainInOrder(_ operation: @escaping @MainActor () -> Void) {
    DispatchQueue.main.async {
      MainActor.assumeIsolated(operation)
    }
  }

  private func enqueue(_ operation: @escaping @MainActor () async -> Void) {
    lock.lock()
    defer { lock.unlock() }
    let previous = lastTask
    lastTask = Task { @MainActor in
      await previous.value
      // Let the track, screen view, click and identify calls JS sent earlier run first.
      await Self.mainQueueTurn()
      await operation()
    }
  }

  // Resumes once the main queue reaches this point, after the blocks already queued there.
  private static func mainQueueTurn() async {
    await withCheckedContinuation { continuation in
      DispatchQueue.main.async { continuation.resume() }
    }
  }

  @MainActor
  private func startResult(alreadyStarted: Bool) -> NSDictionary {
    [
      "nativeVersion": nativeVersion,
      "sessionId": sessionId(),
      "alreadyStarted": alreadyStarted,
    ]
  }

  private func makeConfig(
    mobileKey: String,
    sdkVersion: String,
    observability: [String: Any],
    replay: [String: Any]?
  ) -> LDConfig {
    var config = LDConfig(mobileKey: mobileKey, autoEnvAttributes: .enabled)
    // The React Native LDClient talks to LaunchDarkly; this one only hosts the plugins.
    config.startOnline = false

    let observabilityPlugin = Observability(
      options: BridgeOptions.observabilityOptions(observability, hostAppVersion: Self.hostAppVersion)
    )
    observabilityPlugin.distroAttributes = [
      "telemetry.distro.name": BridgeOptions.distroName,
      "telemetry.distro.version": sdkVersion,
    ]
    var plugins: [Plugin] = [observabilityPlugin]
    if let replay {
      plugins.append(SessionReplay(options: BridgeOptions.replayOptions(replay)))
    }
    config.plugins = plugins
    return config
  }

  private static func makeAnonymousContext() -> LDContext? {
    var builder = LDContextBuilder(key: "react-native-user-key")
    builder.kind("user")
    builder.anonymous(true)
    guard case .success(let context) = builder.build() else { return nil }
    return context
  }

  // Empty rather than a made-up version when the app declares none.
  private static var hostAppVersion: String {
    Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
  }
}
