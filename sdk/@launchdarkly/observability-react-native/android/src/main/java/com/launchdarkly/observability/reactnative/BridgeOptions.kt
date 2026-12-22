package com.launchdarkly.observability.reactnative

import com.launchdarkly.observability.api.DEFAULT_UPLOAD_INTERVAL
import com.launchdarkly.observability.api.ObservabilityOptions
import com.launchdarkly.observability.replay.PrivacyProfile
import com.launchdarkly.observability.replay.ReplayOptions
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.common.Attributes
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

/**
 * Maps the option dictionaries sent by the JS `start` call onto the native SDK options.
 *
 * The dictionaries mirror Flutter's `LDObservabilityOptions` / `LDSessionReplayOptions` wire DTOs
 * (see `src/native/NativeLDObservabilityReactNative.ts`). The JS side always sends a fully
 * normalized dictionary; the defaults here only apply when a key is missing.
 */
internal object BridgeOptions {
    const val DISTRO_NAME = "observability-react-native-android"
    const val DEFAULT_SERVICE_NAME = "launchdarkly-observability-react-native"
    const val DEFAULT_OTLP_ENDPOINT = "https://otel.observability.app.launchdarkly.com:4318"
    const val DEFAULT_BACKEND_URL = "https://pub.observability.app.launchdarkly.com"

    fun observabilityOptions(
        map: Map<String, Any?>,
        sdkVersion: String,
        hostAppVersion: String,
    ): ObservabilityOptions {
        val analytics = map.map("analytics")
        val instrumentation = map.map("instrumentation")
        val traces = map.map("traces")
        val persistence = map.map("persistence")

        // A single `analytics.taps` flag drives both tap detection (`instrumentations.userTaps`)
        // and publishing `click` spans (`analytics.taps`), matching iOS and Flutter.
        val tapsEnabled = analytics.bool("taps") ?: true

        return ObservabilityOptions(
            enabled = map.bool("isEnabled") ?: true,
            serviceName = map.nonBlankString("serviceName") ?: DEFAULT_SERVICE_NAME,
            serviceVersion = map.nonBlankString("serviceVersion") ?: hostAppVersion,
            otlpEndpoint = map.nonBlankString("otlpEndpoint") ?: DEFAULT_OTLP_ENDPOINT,
            backendUrl = map.nonBlankString("backendUrl") ?: DEFAULT_BACKEND_URL,
            contextFriendlyName = map.nonBlankString("contextFriendlyName"),
            resourceAttributes = resourceAttributes(map.map("attributes"), sdkVersion),
            customHeaders = BridgeValues.stringMap(map.map("customHeaders")),
            sessionBackgroundTimeout = map.number("sessionBackgroundTimeoutMillis")
                ?.toLong()?.milliseconds ?: 15.minutes,
            debug = map.bool("debug") ?: false,
            logsApiLevel = logLevel(map.number("logsApiLevel")),
            tracesApi = ObservabilityOptions.TracesApi(
                includeErrors = traces.bool("includeErrors") ?: true,
                includeSpans = traces.bool("includeSpans") ?: true,
            ),
            metricsApi = if (map.bool("metricsEnabled") ?: true) {
                ObservabilityOptions.MetricsApi.enabled()
            } else {
                ObservabilityOptions.MetricsApi.disabled()
            },
            analytics = ObservabilityOptions.Analytics(
                taps = tapsEnabled,
                screenViews = analytics.bool("views") ?: true,
                trackEvents = analytics.bool("trackEvents") ?: true,
                appLifecycle = analytics.bool("appLifecycle") ?: true,
                appLaunch = analytics.bool("appLaunch") ?: true,
            ),
            instrumentations = ObservabilityOptions.Instrumentations(
                // Off unless requested: a React Native app usually ships its own crash reporter.
                crashReporting = instrumentation.bool("crashReporting") ?: false,
                launchTime = instrumentation.bool("launchTimes") ?: true,
                userTaps = tapsEnabled,
                // React Native renders every route inside the single host Activity, so Activity
                // detection would report "MainActivity" and overwrite the route that JS reports
                // through trackScreenView.
                screens = false,
            ),
            persistence = ObservabilityOptions.Persistence(
                enabled = persistence.bool("isEnabled") ?: false,
                maxBytes = persistence.number("maxBytes")?.toInt()
                    ?: ObservabilityOptions.Persistence.DEFAULT_MAX_BYTES,
            ),
            uploadInterval = map.number("uploadIntervalMillis")
                ?.toLong()?.takeIf { it > 0 }?.milliseconds ?: DEFAULT_UPLOAD_INTERVAL,
        )
    }

    fun replayOptions(map: Map<String, Any?>): ReplayOptions {
        val privacy = map.map("privacy")
        return ReplayOptions(
            enabled = map.bool("isEnabled") ?: true,
            sampleRate = map.number("sampleRate")?.toDouble() ?: 1.0,
            frameRate = map.number("frameRate")?.toDouble() ?: 1.0,
            scale = map.number("scale")?.toDouble()?.takeIf { it > 0 } ?: 1.0,
            imageQuality = map.number("imageQuality")?.toDouble() ?: 0.3,
            privacyProfile = PrivacyProfile(
                maskTextInputs = privacy.bool("maskTextInputs") ?: true,
                maskWebViews = privacy.bool("maskWebViews") ?: false,
                maskText = privacy.bool("maskLabels") ?: false,
                maskImageViews = privacy.bool("maskImages") ?: false,
                // React Native writes `testID` to the Android view tag, which the SDK matches
                // through the XML view id lists.
                maskXMLViewIds = privacy.stringList("maskTestIDs"),
                unmaskXMLViewIds = privacy.stringList("unmaskTestIDs"),
                minimumAlpha = privacy.number("minimumAlpha")?.toFloat()
                    ?: PrivacyProfile.DEFAULT_MINIMUM_ALPHA,
            ),
            captureMode = captureMode(map["captureMode"]),
        )
    }

    /** Anything but `'viewHierarchy'` keeps the native default, screenshots. */
    fun captureMode(value: Any?): ReplayOptions.CaptureMode =
        if (value == "viewHierarchy") {
            ReplayOptions.CaptureMode.viewHierarchy()
        } else {
            ReplayOptions.CaptureMode.image()
        }

    /**
     * Maps an OpenTelemetry severity number onto [ObservabilityOptions.LogLevel]. `0x7fffffff`
     * (the JS `ObservabilityLogLevel.none`) maps to [ObservabilityOptions.LogLevel.NONE].
     */
    fun logLevel(severity: Number?): ObservabilityOptions.LogLevel {
        val value = severity?.toLong() ?: return ObservabilityOptions.LogLevel.INFO
        if (value >= Int.MAX_VALUE) return ObservabilityOptions.LogLevel.NONE
        return ObservabilityOptions.LogLevel.entries.firstOrNull { it.level.toLong() == value }
            ?: ObservabilityOptions.LogLevel.INFO
    }

    fun resourceAttributes(source: Map<String, Any?>, sdkVersion: String): Attributes {
        val builder = Attributes.builder()
        BridgeValues.normalizeMap(source).forEach { (key, value) ->
            when (value) {
                is String -> builder.put(AttributeKey.stringKey(key), value)
                is Boolean -> builder.put(AttributeKey.booleanKey(key), value)
                is Long -> builder.put(AttributeKey.longKey(key), value)
                is Double -> builder.put(AttributeKey.doubleKey(key), value)
                null -> Unit
                else -> builder.put(AttributeKey.stringKey(key), value.toString())
            }
        }
        builder.put("telemetry.distro.name", DISTRO_NAME)
        builder.put("telemetry.distro.version", sdkVersion)
        return builder.build()
    }

    @Suppress("UNCHECKED_CAST")
    private fun Map<String, Any?>.map(key: String): Map<String, Any?> =
        (this[key] as? Map<String, Any?>) ?: emptyMap()

    private fun Map<String, Any?>.bool(key: String): Boolean? = this[key] as? Boolean

    private fun Map<String, Any?>.number(key: String): Number? = this[key] as? Number

    private fun Map<String, Any?>.nonBlankString(key: String): String? =
        (this[key] as? String)?.trim()?.takeIf { it.isNotEmpty() }

    private fun Map<String, Any?>.stringList(key: String): List<String> =
        (this[key] as? List<*>)?.filterIsInstance<String>() ?: emptyList()
}

/** Conversions for values that crossed the React Native bridge. */
internal object BridgeValues {
    private const val MAX_SAFE_INTEGER = 9_007_199_254_740_991.0

    /**
     * JS numbers arrive as [Double]. Whole numbers within the JS safe-integer range become [Long]
     * so attributes such as `http.response.status_code` keep an integer type, as they do on iOS
     * and in the JS OTLP exporter.
     */
    fun normalize(value: Any?): Any? = when (value) {
        is Double -> if (value % 1.0 == 0.0 && kotlin.math.abs(value) <= MAX_SAFE_INTEGER) {
            value.toLong()
        } else {
            value
        }
        is Map<*, *> -> value.entries.associate { (k, v) -> k.toString() to normalize(v) }
        is List<*> -> value.map { normalize(it) }
        else -> value
    }

    fun normalizeMap(value: Map<String, Any?>?): Map<String, Any?> =
        value?.entries?.associate { (k, v) -> k to normalize(v) } ?: emptyMap()

    fun stringMap(value: Map<String, Any?>?): Map<String, String> =
        value?.mapNotNull { (k, v) -> (v as? String)?.let { k to it } }?.toMap() ?: emptyMap()
}
