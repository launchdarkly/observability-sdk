package com.launchdarkly.observability.remote

import com.launchdarkly.observability.sampling.ExportSampler
import com.launchdarkly.observability.sampling.SamplingResult
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import io.opentelemetry.sdk.metrics.data.MetricData
import io.opentelemetry.sdk.metrics.export.MetricExporter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class SessionCaptureTest {
    private var settings = CaptureSettings.LOCAL
    private var sessionId = "session"
    private val capture = SessionCapture({ settings }, { sessionId })

    @Test
    fun `follows changes of settings and session`() {
        assertTrue(capture.isCaptured())
        settings = CaptureSettings(observability = CaptureMode.On(50.0))
        repeat(50) {
            sessionId = "session-$it"
            assertEquals(settings.capturesObservability(sessionId), capture.isCaptured())
        }
        settings = CaptureSettings(observability = CaptureMode.On(0.0))
        assertFalse(capture.isCaptured())
        settings = CaptureSettings(observability = CaptureMode.On(100.0))
        assertTrue(capture.isCaptured())
    }

    @Test
    fun `spans, logs and metrics are dropped only while the session is left out`() {
        val sampler = mockk<ExportSampler> {
            every { isSamplingEnabled() } returns false
            every { sampleSpan(any()) } returns SamplingResult(sample = true)
            every { sampleLog(any()) } returns SamplingResult(sample = true)
        }
        val exporter = mockk<MetricExporter>(relaxed = true)
        val gatedSampler = SessionCaptureSampler(sampler, capture)
        val gatedExporter = SessionCaptureMetricExporter(exporter, capture)
        val metrics = listOf(mockk<MetricData>())

        settings = CaptureSettings(observability = CaptureMode.Off)
        assertTrue(gatedSampler.isSamplingEnabled())
        assertFalse(gatedSampler.sampleSpan(mockk()).sample)
        assertFalse(gatedSampler.sampleLog(mockk()).sample)
        assertTrue(gatedExporter.export(metrics).isSuccess)
        verify(exactly = 0) { exporter.export(any()) }

        settings = CaptureSettings.LOCAL
        assertFalse(gatedSampler.isSamplingEnabled())
        assertTrue(gatedSampler.sampleSpan(mockk()).sample)
        gatedExporter.export(metrics)
        verify(exactly = 1) { exporter.export(metrics) }
    }
}
