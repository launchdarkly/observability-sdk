package com.launchdarkly.observability.bridge

import com.launchdarkly.observability.sdk.LDObserve
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.common.Attributes

object LDObserveBridge {
    fun getObservabilityHookProxy(): ObservabilityHookProxy? {
        return LDObserve.observabilityClient?.let { ObservabilityHookProxy(it.hookExporter) }
    }

    fun getKotlinTracer(): KotlinTracer? {
        return LDObserve.observabilityClient?.let { KotlinTracer(it.getTracer()) }
    }

    fun getKotlinLogger(): KotlinLogger? {
        return LDObserve.observabilityClient?.let {
            KotlinLogger(internalLogger = it.getLogger(), customerLogger = it)
        }
    }

    /**
     * Records a custom `track` event. Always broadcasts a Session Replay `Track`
     * timeline event and, when `analytics.trackEvents` is enabled, emits the
     * `track` span. [data] carries the optional event payload as a plain map
     * (e.g. across the Flutter pigeon bridge), so callers need not depend on the
     * LaunchDarkly model types. [contextKeys] carries the evaluation context's
     * kind -> key pairs; when supplied they annotate the `track` span (not the
     * Session Replay `Track` payload), so hosts whose LaunchDarkly client lives
     * outside this SDK (e.g. Flutter) can attribute the span to the same context
     * the web SDK records.
     *
     * [traceId] (32 hex characters) and [parentSpanId] (16 hex characters) make the `track` span
     * a child of a span the host created, for example the active React Native JavaScript span.
     * When either is null, empty or invalid, the span keeps its default parent.
     */
    @JvmOverloads
    fun track(
        key: String,
        data: Map<String, Any?>?,
        metricValue: Double?,
        contextKeys: Map<String, String>?,
        traceId: String? = null,
        parentSpanId: String? = null,
    ) {
        val service = LDObserve.observabilityClient
        if (service == null) {
            LDObserve.track(key, data, metricValue)
            return
        }
        // Without explicit context keys the span uses the cached identify keys.
        val contextKeyAttributes = contextKeys?.takeIf { it.isNotEmpty() }?.let {
            val builder = Attributes.builder()
            for ((kind, value) in it) {
                builder.put(AttributeKey.stringKey(kind), value)
            }
            builder.build()
        }
        service.track(
            key,
            metricValue,
            data?.toOtelAttributes() ?: Attributes.empty(),
            contextKeyAttributes,
            bridgeParentContext(traceId, parentSpanId),
        )
    }
}
