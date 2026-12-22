package com.example.androidobservability

import com.launchdarkly.observability.testing.InMemoryTelemetryInspector
import com.launchdarkly.observability.sdk.LDReplay
import com.launchdarkly.sdk.android.LDClient
import io.opentelemetry.android.features.diskbuffering.SignalFromDiskExporter
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import java.net.InetAddress
import java.util.concurrent.CopyOnWriteArrayList
import java.util.zip.GZIPInputStream

class TestApplication : BaseApplication() {

    private val host = "127.0.0.1"
    var mockWebServer: MockWebServer? = null
    var telemetryInspector: InMemoryTelemetryInspector? = null
        private set

    override fun onCreate() {
        // The Application class won't be initialized unless initForTest() is executed. This helps us to set up
        // everything we need in a test before calling super.onCreate().
    }

    /** The published SDK settings the server answers with: `data` of the `GetCaptureSettings` response. */
    @Volatile
    var captureSettings = """{"defaults":null,"current":null}"""

    /** Bodies of the `GetCaptureSettings` requests. */
    val captureSettingsRequests = CopyOnWriteArrayList<String>()

    private fun setupMockServer() {
        val samplingConfig = getSamplingConfigResponseBody()

        mockWebServer = MockWebServer().apply {
            // Answers by operation, since the SDK sends its requests in no fixed order.
            dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    val body = request.body.clone().readByteArray()
                    val text = if (request.getHeader("Content-Encoding") == "gzip") {
                        GZIPInputStream(body.inputStream()).readBytes().decodeToString()
                    } else {
                        body.decodeToString()
                    }
                    if ("GetCaptureSettings" in text) captureSettingsRequests += text
                    return MockResponse().setHeader("Content-Type", "application/json").setBody(
                        when {
                            "GetCaptureSettings" in text -> """{"data":$captureSettings}"""
                            "GetSamplingConfig" in text -> samplingConfig
                            else -> "{}"
                        }
                    )
                }
            }
            start(InetAddress.getByName(host), 0)
        }

        testUrl = "http://$host:${mockWebServer?.port}"
    }

    private fun getSamplingConfigResponseBody(): String {
        return assets
            .open("get_sampling_config_response.json")
            .bufferedReader()
            .use { it.readText() }
    }

    fun initForTest() {
        setupMockServer()
        val inspector = InMemoryTelemetryInspector()
        telemetryInspector = inspector
        observabilityOptions = observabilityOptions.copy(telemetryInspector = inspector)
        super.realInit()
    }

    /**
     * Tears down per-test state so tests don't leak into each other.
     *
     * Robolectric isolates Android framework classes with a per-method sandbox classloader,
     * but third-party JVM classes (including `com.launchdarkly.sdk.android.LDClient`) live
     * in the shared system classloader. `LDClient.init()` silently returns the existing
     * client if already initialized, which means a second test's `Observability` plugin is
     * never registered and `LDObserve` keeps pointing at the previous test's
     * `ObservabilityService` (with a now-dead mock server port). Closing `LDClient` resets
     * its `instances` static so the next `init` fully reinitializes.
     */
    fun tearDownTest() {
        try {
            LDClient.get().close()
        } catch (_: Throwable) {
            // LDClient may not have been initialized successfully; ignore.
        }
        mockWebServer?.let {
            it.shutdown()
            mockWebServer = null
        }
        telemetryInspector = null
        resetSessionReplay()
        SignalFromDiskExporter.resetForTesting()
    }

    /**
     * `LDReplay` keeps the first replay service it is given for the life of the process, so later tests would
     * talk to a service from an earlier one. Its reset is internal to the SDK, hence the reflection.
     */
    private fun resetSessionReplay() {
        LDReplay::class.java.declaredMethods
            .single { it.name.startsWith("resetForTest") && it.parameterCount == 0 }
            .apply { isAccessible = true }
            .invoke(LDReplay)
    }

    override fun onTerminate() {
        tearDownTest()
        super.onTerminate()
    }
}
