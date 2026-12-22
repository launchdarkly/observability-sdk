package com.launchdarkly.observability.remote

import com.launchdarkly.observability.sampling.ExportSampler
import com.launchdarkly.observability.sampling.SamplingResult
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.metrics.data.MetricData
import io.opentelemetry.sdk.metrics.export.MetricExporter
import io.opentelemetry.sdk.trace.data.SpanData

/**
 * Whether Observability captures the current session under the published settings.
 */
internal class SessionCapture(
    private val settings: () -> CaptureSettings,
    private val sessionId: () -> String,
) {
    private data class Decision(val settings: CaptureSettings, val sessionId: String, val captured: Boolean)

    // Asked for every span and log, so the answer is kept until the settings or the session change.
    @Volatile
    private var last: Decision? = null

    fun isCaptured(): Boolean {
        val settings = settings()
        when (settings.observability) {
            CaptureMode.Local -> return true
            CaptureMode.Off -> return false
            is CaptureMode.On -> Unit
        }
        val sessionId = sessionId()
        last?.let { if (it.settings === settings && it.sessionId == sessionId) return it.captured }
        return settings.capturesObservability(sessionId).also { last = Decision(settings, sessionId, it) }
    }
}

/** Drops every span and log of a session that is not captured, before [delegate]'s own sampling. */
internal class SessionCaptureSampler(
    private val delegate: ExportSampler,
    private val capture: SessionCapture,
) : ExportSampler by delegate {
    override fun isSamplingEnabled(): Boolean = !capture.isCaptured() || delegate.isSamplingEnabled()

    override fun sampleSpan(span: SpanData): SamplingResult =
        if (capture.isCaptured()) delegate.sampleSpan(span) else DROPPED

    override fun sampleLog(log: LogRecordData): SamplingResult =
        if (capture.isCaptured()) delegate.sampleLog(log) else DROPPED

    private companion object {
        val DROPPED = SamplingResult(sample = false)
    }
}

/** Drops metrics while the session is not captured. */
internal class SessionCaptureMetricExporter(
    private val delegate: MetricExporter,
    private val capture: SessionCapture,
) : MetricExporter by delegate {
    override fun export(metrics: Collection<MetricData>): CompletableResultCode =
        if (capture.isCaptured()) delegate.export(metrics) else CompletableResultCode.ofSuccess()
}
