import Foundation
import OpenTelemetryApi

@objc(LDObserveBridge)
public final class ObjcLDObserveBridge: NSObject {

    @objc(getObservabilityHookProxy)
    public static func getObservabilityHookProxy() -> ObservabilityHookProxy? {
        guard let service = LDObserve.shared.client as? ObservabilityService else { return nil }
        return ObservabilityHookProxy(exporter: service.hookExporter)
    }

    @objc(getObjcTracer)
    public static func getObjcTracer() -> ObjcTracer? {
        guard let service = LDObserve.shared.client as? ObservabilityService else { return nil }
        return ObjcTracer(tracer: service.tracerDecorator)
    }

    @objc(getObjcLogger)
    public static func getObjcLogger() -> ObjcLogger? {
        guard let service = LDObserve.shared.client as? ObservabilityService else { return nil }
        return ObjcLogger(internalLogger: service.logClient, customerLogger: service.customerLogClient)
    }

    /// Records a custom `track` event. Always broadcasts a Session Replay
    /// `Track` timeline event and, when `analytics.trackEvents` is enabled, emits
    /// the `track` span. `data` carries the optional event payload as a plain
    /// dictionary (e.g. across the Flutter pigeon bridge). `contextKeys` carries
    /// the evaluation context's kind -> key pairs; when supplied they annotate
    /// the `track` span (not the Session Replay `Track` payload), so hosts whose
    /// LaunchDarkly client lives outside this SDK (e.g. Flutter) can attribute
    /// the span to the same context the web SDK records.
    @objc(trackWithKey:data:metricValue:contextKeys:)
    public static func track(key: String, data: [String: Any]?, metricValue: NSNumber?, contextKeys: [String: String]?) {
        track(key: key, data: data, metricValue: metricValue, contextKeys: contextKeys, traceId: nil, parentSpanId: nil)
    }

    /// Records a custom `track` event like ``track(key:data:metricValue:contextKeys:)``, as a child of a span the
    /// host created: `traceId` (32 hex characters) and `parentSpanId` (16 hex characters) identify it, for example
    /// the active React Native JavaScript span. When either is `nil`, empty or invalid, the span keeps its default
    /// parent.
    @objc(trackWithKey:data:metricValue:contextKeys:traceId:parentSpanId:)
    public static func track(
        key: String,
        data: [String: Any]?,
        metricValue: NSNumber?,
        contextKeys: [String: String]?,
        traceId: String?,
        parentSpanId: String?
    ) {
        guard let service = LDObserve.shared.client as? ObservabilityService else {
            LDObserve.shared.track(key: key, properties: data, metricValue: metricValue?.doubleValue)
            return
        }
        // Without explicit context keys the span uses the cached identify keys.
        var contextKeyAttributes: [String: AttributeValue]?
        if let contextKeys, !contextKeys.isEmpty {
            contextKeyAttributes = contextKeys.mapValues { .string($0) }
        }
        service.track(
            name: key,
            metricValue: metricValue?.doubleValue,
            attributes: data?.toOtelAttributes() ?? [:],
            contextKeyAttributes: contextKeyAttributes,
            environmentCredential: nil,
            parent: bridgeParentContext(traceId: traceId, parentSpanId: parentSpanId)
        )
    }

    @objc(recordErrorWithMessage:cause:)
    public static func recordError(message: String, cause: String?) {
        let error = NSError(
            domain: "com.launchdarkly.observability",
            code: 0,
            userInfo: [
                NSLocalizedDescriptionKey: message,
                "cause": cause ?? ""
            ]
        )
        LDObserve.shared.recordError(error, attributes: [:])
    }

    @objc(recordMetricWithName:value:)
    public static func recordMetric(name: String, value: Double) {
        LDObserve.shared.recordMetric(metric: Metric(name: name, value: value))
    }

    @objc(recordCountWithName:value:)
    public static func recordCount(name: String, value: Double) {
        LDObserve.shared.recordCount(metric: Metric(name: name, value: value))
    }

    @objc(recordIncrWithName:value:)
    public static func recordIncr(name: String, value: Double) {
        LDObserve.shared.recordIncr(metric: Metric(name: name, value: value))
    }

    @objc(recordHistogramWithName:value:)
    public static func recordHistogram(name: String, value: Double) {
        LDObserve.shared.recordHistogram(metric: Metric(name: name, value: value))
    }

    @objc(recordUpDownCounterWithName:value:)
    public static func recordUpDownCounter(name: String, value: Double) {
        LDObserve.shared.recordUpDownCounter(metric: Metric(name: name, value: value))
    }
}
