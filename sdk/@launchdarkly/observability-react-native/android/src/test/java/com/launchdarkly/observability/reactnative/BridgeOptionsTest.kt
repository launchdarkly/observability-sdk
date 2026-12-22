package com.launchdarkly.observability.reactnative

import com.launchdarkly.observability.api.DEFAULT_UPLOAD_INTERVAL
import com.launchdarkly.observability.api.ObservabilityOptions
import com.launchdarkly.observability.replay.ReplayOptions
import io.opentelemetry.api.common.AttributeKey
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

class BridgeOptionsTest {

    @Test
    fun `empty observability map uses React Native defaults`() {
        val options = BridgeOptions.observabilityOptions(emptyMap(), "1.2.3", "9.9.9")

        assertTrue(options.enabled)
        assertEquals(BridgeOptions.DEFAULT_SERVICE_NAME, options.serviceName)
        assertEquals("9.9.9", options.serviceVersion)
        assertEquals(BridgeOptions.DEFAULT_OTLP_ENDPOINT, options.otlpEndpoint)
        assertEquals(BridgeOptions.DEFAULT_BACKEND_URL, options.backendUrl)
        assertEquals(15.minutes, options.sessionBackgroundTimeout)
        assertEquals(ObservabilityOptions.LogLevel.INFO, options.logsApiLevel)
        assertFalse(options.instrumentations.crashReporting)
        assertTrue(options.instrumentations.launchTime)
        assertTrue(options.instrumentations.userTaps)
        assertFalse(options.instrumentations.screens)
        assertTrue(options.analytics.taps)
        assertTrue(options.analytics.screenViews)
        assertTrue(options.metricsApi.enabled)
        assertFalse(options.persistence.enabled)
    }

    @Test
    fun `persistence map is mapped onto native options`() {
        val enabled = BridgeOptions.observabilityOptions(
            mapOf("persistence" to mapOf("isEnabled" to true)),
            "1.2.3",
            "",
        )
        assertTrue(enabled.persistence.enabled)
        assertEquals(ObservabilityOptions.Persistence.DEFAULT_MAX_BYTES, enabled.persistence.maxBytes)

        val capped = BridgeOptions.observabilityOptions(
            mapOf("persistence" to mapOf("isEnabled" to true, "maxBytes" to 1_000_000.0)),
            "1.2.3",
            "",
        )
        assertTrue(capped.persistence.enabled)
        assertEquals(1_000_000, capped.persistence.maxBytes)
    }

    @Test
    fun `upload interval is mapped from milliseconds`() {
        val options = BridgeOptions.observabilityOptions(
            mapOf("uploadIntervalMillis" to 5000.0),
            "1.2.3",
            "",
        )
        assertEquals(5.seconds, options.uploadInterval)

        val missing = BridgeOptions.observabilityOptions(emptyMap(), "1.2.3", "")
        assertEquals(DEFAULT_UPLOAD_INTERVAL, missing.uploadInterval)

        for (millis in listOf(0.0, -1.0)) {
            val nonPositive = BridgeOptions.observabilityOptions(
                mapOf("uploadIntervalMillis" to millis),
                "1.2.3",
                "",
            )
            assertEquals(DEFAULT_UPLOAD_INTERVAL, nonPositive.uploadInterval)
        }
    }

    @Test
    fun `observability map is mapped onto native options`() {
        val options = BridgeOptions.observabilityOptions(
            mapOf(
                "isEnabled" to false,
                "serviceName" to "my-app",
                "serviceVersion" to "2.0.0",
                "otlpEndpoint" to "https://otel.example.com",
                "backendUrl" to "https://pub.example.com",
                "contextFriendlyName" to "friendly",
                "customHeaders" to mapOf("x-a" to "1", "x-skip" to 2.0),
                "sessionBackgroundTimeoutMillis" to 60000.0,
                "logsApiLevel" to 13.0,
                "debug" to true,
                "metricsEnabled" to false,
                "traces" to mapOf("includeErrors" to false, "includeSpans" to true),
                "analytics" to mapOf(
                    "taps" to false,
                    "views" to false,
                    "trackEvents" to false,
                    "appLifecycle" to false,
                    "appLaunch" to false,
                ),
                "instrumentation" to mapOf("launchTimes" to false, "crashReporting" to true),
            ),
            "1.2.3",
            "9.9.9",
        )

        assertFalse(options.enabled)
        assertEquals("my-app", options.serviceName)
        assertEquals("2.0.0", options.serviceVersion)
        assertEquals("https://otel.example.com", options.otlpEndpoint)
        assertEquals("https://pub.example.com", options.backendUrl)
        assertEquals("friendly", options.contextFriendlyName)
        assertEquals(mapOf("x-a" to "1"), options.customHeaders)
        assertEquals(60000.milliseconds, options.sessionBackgroundTimeout)
        assertEquals(ObservabilityOptions.LogLevel.WARN, options.logsApiLevel)
        assertTrue(options.debug)
        assertFalse(options.metricsApi.enabled)
        assertFalse(options.tracesApi.includeErrors)
        assertTrue(options.tracesApi.includeSpans)
        assertFalse(options.analytics.taps)
        assertFalse(options.instrumentations.userTaps)
        assertFalse(options.analytics.screenViews)
        assertFalse(options.analytics.trackEvents)
        assertFalse(options.analytics.appLifecycle)
        assertFalse(options.analytics.appLaunch)
        assertFalse(options.instrumentations.launchTime)
        assertTrue(options.instrumentations.crashReporting)
    }

    @Test
    fun `blank strings fall back to defaults`() {
        val options = BridgeOptions.observabilityOptions(
            mapOf("serviceName" to "  ", "otlpEndpoint" to "", "contextFriendlyName" to ""),
            "1.2.3",
            "",
        )

        assertEquals(BridgeOptions.DEFAULT_SERVICE_NAME, options.serviceName)
        assertEquals(BridgeOptions.DEFAULT_OTLP_ENDPOINT, options.otlpEndpoint)
        assertNull(options.contextFriendlyName)
    }

    @Test
    fun `log level maps severity numbers and the none sentinel`() {
        assertEquals(ObservabilityOptions.LogLevel.INFO, BridgeOptions.logLevel(null))
        assertEquals(ObservabilityOptions.LogLevel.TRACE, BridgeOptions.logLevel(1.0))
        assertEquals(ObservabilityOptions.LogLevel.ERROR, BridgeOptions.logLevel(17.0))
        assertEquals(ObservabilityOptions.LogLevel.NONE, BridgeOptions.logLevel(2147483647.0))
        assertEquals(ObservabilityOptions.LogLevel.INFO, BridgeOptions.logLevel(99.0))
    }

    @Test
    fun `resource attributes keep integer types and add the distro`() {
        val attributes = BridgeOptions.resourceAttributes(
            mapOf("a" to "x", "b" to 3.0, "c" to 1.5, "d" to true, "e" to null),
            "1.2.3",
        )

        assertEquals("x", attributes.get(AttributeKey.stringKey("a")))
        assertEquals(3L, attributes.get(AttributeKey.longKey("b")))
        assertEquals(1.5, attributes.get(AttributeKey.doubleKey("c")))
        assertEquals(true, attributes.get(AttributeKey.booleanKey("d")))
        assertEquals(BridgeOptions.DISTRO_NAME, attributes.get(AttributeKey.stringKey("telemetry.distro.name")))
        assertEquals("1.2.3", attributes.get(AttributeKey.stringKey("telemetry.distro.version")))
    }

    @Test
    fun `empty replay map uses defaults`() {
        val options = BridgeOptions.replayOptions(emptyMap())

        assertTrue(options.enabled)
        assertEquals(1.0, options.sampleRate)
        assertEquals(1.0, options.frameRate)
        assertEquals(1.0, options.scale)
        assertEquals(0.3, options.imageQuality)
        assertTrue(options.privacyProfile.maskTextInputs)
        assertFalse(options.privacyProfile.maskWebViews)
        assertFalse(options.privacyProfile.maskText)
        assertFalse(options.privacyProfile.maskImageViews)
    }

    @Test
    fun `replay capture mode is screenshots unless the view hierarchy is asked for`() {
        assertEquals(
            ReplayOptions.CaptureMode.viewHierarchy(),
            BridgeOptions.replayOptions(mapOf("captureMode" to "viewHierarchy")).captureMode,
        )
        for (map in listOf(emptyMap(), mapOf("captureMode" to "image"), mapOf("captureMode" to "unknown"))) {
            assertEquals(ReplayOptions.CaptureMode.image(), BridgeOptions.replayOptions(map).captureMode)
        }
    }

    @Test
    fun `replay map is mapped onto native options`() {
        val options = BridgeOptions.replayOptions(
            mapOf(
                "isEnabled" to false,
                "sampleRate" to 0.5,
                "frameRate" to 2.0,
                "scale" to -1.0,
                "imageQuality" to 0.8,
                "privacy" to mapOf(
                    "maskTextInputs" to false,
                    "maskWebViews" to true,
                    "maskLabels" to true,
                    "maskImages" to true,
                    "minimumAlpha" to 0.1,
                    "maskTestIDs" to listOf("secret", 4.0),
                    "unmaskTestIDs" to listOf("public"),
                ),
            )
        )

        assertFalse(options.enabled)
        assertEquals(0.5, options.sampleRate)
        assertEquals(2.0, options.frameRate)
        assertEquals(1.0, options.scale)
        assertEquals(0.8, options.imageQuality)
        assertFalse(options.privacyProfile.maskTextInputs)
        assertTrue(options.privacyProfile.maskWebViews)
        assertTrue(options.privacyProfile.maskText)
        assertTrue(options.privacyProfile.maskImageViews)
        assertEquals(0.1f, options.privacyProfile.minimumAlpha)
        assertEquals(listOf("secret"), options.privacyProfile.maskXMLViewIds)
        assertEquals(listOf("public"), options.privacyProfile.unmaskXMLViewIds)
    }

    @Test
    fun `normalize converts whole doubles to longs recursively`() {
        val normalized = BridgeValues.normalize(
            mapOf("status" to 200.0, "ratio" to 0.5, "nested" to listOf(1.0, 2.5))
        )

        assertEquals(mapOf("status" to 200L, "ratio" to 0.5, "nested" to listOf(1L, 2.5)), normalized)
        assertEquals(1e20, BridgeValues.normalize(1e20))
    }
}
