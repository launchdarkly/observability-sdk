package com.launchdarkly.observability.plugin

import android.os.SystemClock
import com.launchdarkly.observability.api.ObservabilityOptions
import com.launchdarkly.sdk.LDContext
import com.launchdarkly.sdk.LDValue
import com.launchdarkly.sdk.android.integrations.EvaluationExposureKey
import com.launchdarkly.sdk.android.integrations.EvaluationExposureKeySupplier
import com.launchdarkly.sdk.android.integrations.EvaluationSeriesContext
import com.launchdarkly.sdk.android.integrations.Hook
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.unmockkStatic
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

/**
 * The plugin wraps its hook in the SDK's `DedupingHook` with
 * [ObservabilityOptions.flagExposureDedupeWindow], so an identical evaluation within the window
 * never reaches the hook. A forwarded evaluation comes back with the hook's evaluation id in its
 * series data; a suppressed one does not.
 */
class ObservabilityDedupeWindowTest {

    private var elapsedRealtime = 0L

    @BeforeEach
    fun setUp() {
        mockkStatic(SystemClock::class)
        every { SystemClock.elapsedRealtime() } answers { elapsedRealtime }
    }

    @AfterEach
    fun tearDown() {
        unmockkStatic(SystemClock::class)
    }

    @Test
    fun `the default window suppresses an identical repeat for ten minutes`() {
        val hook = hookWithDefaultWindow()
        val seriesContext = seriesContext()

        assertTrue(hook.reached(seriesContext), "the first evaluation must reach the hook")

        elapsedRealtime = (10.minutes - 1.milliseconds).inWholeMilliseconds
        assertFalse(hook.reached(seriesContext), "a repeat within the window must not reach the hook")

        elapsedRealtime = 10.minutes.inWholeMilliseconds
        assertTrue(hook.reached(seriesContext), "a repeat after the window must reach the hook again")
    }

    @Test
    fun `a window of zero lets every evaluation reach the hook`() {
        val hook = hookWithDedupeWindow(Duration.ZERO)
        val seriesContext = seriesContext()

        assertTrue(hook.reached(seriesContext))
        assertTrue(hook.reached(seriesContext), "with deduplication off, a repeat must still reach the hook")
    }

    @Test
    fun `a negative window lets every evaluation reach the hook`() {
        val hook = hookWithDedupeWindow(-(1.minutes))
        val seriesContext = seriesContext()

        assertTrue(hook.reached(seriesContext))
        assertTrue(hook.reached(seriesContext))
    }

    private fun hookWithDefaultWindow(): Hook =
        hookFor(ObservabilityOptions(logAdapter = mockk(relaxed = true)))

    private fun hookWithDedupeWindow(window: Duration): Hook = hookFor(
        ObservabilityOptions(flagExposureDedupeWindow = window, logAdapter = mockk(relaxed = true)),
    )

    private fun hookFor(options: ObservabilityOptions): Hook = Observability(
        application = mockk(relaxed = true),
        mobileKey = MOBILE_KEY,
        options = options,
    ).getHooks(null).single()

    /** A series context carrying the exposure key the deduping hook recognizes evaluations by. */
    private fun seriesContext(): EvaluationSeriesContext {
        val context = LDContext.create("context-key")
        val exposureKey = EvaluationExposureKey(
            "mobile-key-hash",
            FLAG_KEY,
            LDValue.of(true),
            0,
            1,
            context.fullyQualifiedKey,
        )
        return EvaluationSeriesContext(
            "boolVariation",
            FLAG_KEY,
            context,
            LDValue.of(false),
            EvaluationExposureKeySupplier { _, _ -> exposureKey },
            null,
        )
    }

    private fun Hook.reached(seriesContext: EvaluationSeriesContext): Boolean =
        beforeEvaluation(seriesContext, emptyMap())
            .containsKey(ObservabilityHookExporter.DATA_KEY_EVAL_ID)

    private companion object {
        const val MOBILE_KEY = "mob-key"
        const val FLAG_KEY = "flag-key"
    }
}
