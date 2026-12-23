package com.example.androidobservability

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import com.launchdarkly.observability.api.ObservabilityOptions
import com.launchdarkly.observability.client.ClickEvent
import com.launchdarkly.observability.sdk.LDObserve
import com.example.androidobservability.TestUtils.TelemetryType
import com.example.androidobservability.TestUtils.waitForTelemetryData
import io.opentelemetry.api.common.AttributeKey
import junit.framework.TestCase.assertEquals
import junit.framework.TestCase.assertNull
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(application = TestApplication::class)
class MaskClickTextE2ETest {

    private val application = ApplicationProvider.getApplicationContext<Application>() as TestApplication

    @After
    fun tearDown() {
        application.tearDownTest()
    }

    @Test
    fun `click text is reported by default`() {
        val (replayClick, spanText) = click(ObservabilityOptions.Analytics())

        assertEquals("Diabetes", replayClick.text)
        assertEquals("Diabetes", spanText)
    }

    @Test
    fun `maskClickText drops the text from the span and from replay`() {
        val (replayClick, spanText) = click(ObservabilityOptions.Analytics(maskClickText = true))

        assertNull(replayClick.text)
        assertEquals("condition_row", replayClick.id)
        assertNull(spanText)
    }

    /** Reports a click and returns the event Session Replay receives with the `click` span's text. */
    private fun click(analytics: ObservabilityOptions.Analytics): Pair<ClickEvent, String?> {
        application.observabilityOptions = ObservabilityOptions(debug = true, analytics = analytics)
        application.initForTest()

        val replayClick = runBlocking {
            val received = async(Dispatchers.Unconfined, CoroutineStart.UNDISPATCHED) {
                LDObserve.context!!.clickFlow!!.first()
            }
            LDObserve.trackClick(id = "condition_row", tag = "Button", text = "Diabetes")
            withTimeout(5_000) { received.await() }
        }
        LDObserve.flush()
        waitForTelemetryData(telemetryInspector = application.telemetryInspector, telemetryType = TelemetryType.SPANS)

        val span = application.telemetryInspector!!.spanExporter.finishedSpanItems.single { it.name == "click" }
        assertEquals("condition_row", span.attributes.get(AttributeKey.stringKey("event.id")))
        return replayClick to span.attributes.get(AttributeKey.stringKey("event.text"))
    }
}
