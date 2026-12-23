package com.example.androidobservability

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import com.launchdarkly.observability.api.ObservabilityOptions
import com.launchdarkly.observability.replay.SessionReplayStartResult
import com.launchdarkly.observability.sdk.LDObserve
import com.launchdarkly.observability.sdk.LDReplay
import com.launchdarkly.sdk.LDContext
import com.launchdarkly.sdk.android.LDClient
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.logs.Severity
import junit.framework.TestCase.assertEquals
import junit.framework.TestCase.assertTrue
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Settings published in LaunchDarkly reaching the SDK through `LDClient.init` and its first identify.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = TestApplication::class)
class RemoteCaptureSettingsE2ETest {

    private val application = ApplicationProvider.getApplicationContext<Application>() as TestApplication

    @After
    fun tearDown() {
        application.tearDownTest()
    }

    @Test
    fun `nothing published leaves the app's own options in place`() {
        launch(application.captureSettings)

        assertTrue(waitUntil { exports("warning", Severity.WARN) })
        assertTrue(exports("info", Severity.INFO))
        assertEquals(SessionReplayStartResult.ALREADY_STARTED, LDReplay.start())
    }

    @Test
    fun `turning capture off stops telemetry and replay`() {
        launch(published(observability = """{"mode":"off"}""", replay = """{"mode":"off"}"""))

        assertTrue(waitUntil { !exports("warning", Severity.WARN) })
        assertTrue(waitUntil { LDReplay.start(ignoreSampling = true) == SessionReplayStartResult.SAMPLED_OUT })
    }

    @Test
    fun `an included user is replayed while observability is off`() {
        launch(published(observability = """{"mode":"off"}""", replay = """{"mode":"on","rate":100}""", included = true))

        assertTrue(waitUntil { !exports("warning", Severity.WARN) })
        assertEquals(SessionReplayStartResult.ALREADY_STARTED, LDReplay.start())
    }

    @Test
    fun `the published log level replaces the app's`() {
        launch(published(advanced = """{"minimum_log_level":"warn"}"""))

        assertTrue(waitUntil { !exports("info", Severity.INFO) })
        assertTrue(exports("warning", Severity.WARN))
    }

    @Test
    fun `only the attributes that rules check are sent`() {
        launch(published(requested = """[{"kind":"user","name":"email"}]"""))
        assertTrue(waitUntil { application.captureSettingsRequests.isNotEmpty() })

        LDClient.get().identify(
            LDContext.builder("ann").set("email", "ann@launchdarkly.com").set("plan", "pro").build()
        )

        val sent = """"attributes":[{"name":"email","value":"ann@launchdarkly.com"}]"""
        assertTrue(waitUntil { application.captureSettingsRequests.any { sent in it.replace("\\/", "/") } })
        assertTrue(application.captureSettingsRequests.none { "\"pro\"" in it })
    }

    @Test
    fun `the app shows the device key and the settings received for its contexts`() {
        launch(application.captureSettings)
        assertTrue(waitUntil { info().status == "Nothing published for Android in this environment" })
        val deviceKey = info().deviceKey
        assertTrue(!deviceKey.isNullOrBlank())
        assertTrue(waitUntil { application.captureSettingsRequests.any { "\"$deviceKey\"" in it } })

        application.captureSettings = published(
            observability = """{"mode":"on","rate":20}""",
            replay = """{"mode":"on","rate":100}""",
            included = true,
            advanced = """{"minimum_log_level":"warn","images":null,"mask_ids":["card","balance"]}""",
        )
        LDClient.get().identify(LDContext.builder("ann").set("email", "ann@launchdarkly.com").build())

        assertTrue(waitUntil { info().status == "Received version 1" })
        assertEquals(deviceKey, info().deviceKey)
        assertEquals("ann", info().userKey)
        assertEquals("ann@launchdarkly.com", info().email)
        assertEquals(
            listOf(
                "Observability" to "On, 20%",
                "Session Replay" to "On, 100% (included by targeting)",
                "Minimum log level" to "warn",
                "Mask ids" to "card, balance",
            ),
            info().settings,
        )
    }

    private fun info() = RemoteConfigInfo.read(application, BaseApplication.LAUNCHDARKLY_MOBILE_KEY)

    private fun launch(settings: String) {
        application.observabilityOptions = ObservabilityOptions(debug = true)
        application.captureSettings = settings
        application.initForTest()
    }

    private fun published(
        observability: String = """{"mode":"sdk"}""",
        replay: String = """{"mode":"sdk"}""",
        included: Boolean = false,
        advanced: String = "{}",
        requested: String = "[]",
    ): String {
        val settings = """{"version":1,"observability":$observability,"replay":$replay,
            "replay_included":$included,"advanced":$advanced,"expires_at":null,"requested_attributes":$requested}"""
        return """{"defaults":$settings,"current":$settings}"""
    }

    private fun exports(message: String, severity: Severity): Boolean {
        val exporter = application.telemetryInspector!!.logExporter
        exporter.reset()
        LDObserve.recordLog(message, severity, Attributes.empty())
        return exporter.finishedLogRecordItems.any { it.bodyValue?.asString() == message }
    }

    private fun waitUntil(condition: () -> Boolean): Boolean {
        val deadline = System.currentTimeMillis() + 5_000
        while (System.currentTimeMillis() < deadline) {
            if (condition()) return true
            Thread.sleep(50)
        }
        return false
    }
}
