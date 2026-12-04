package com.launchdarkly.observability.persistence

import com.launchdarkly.observability.logs.LogItemPayload
import com.launchdarkly.observability.logs.OtlpLogExporter
import com.launchdarkly.observability.metrics.MetricItemPayload
import com.launchdarkly.observability.metrics.OtlpMetricExporter
import com.launchdarkly.observability.otlp.json.OtlpEncodedRecord
import com.launchdarkly.observability.otlp.json.OtlpRequestShape
import com.launchdarkly.observability.otlp.json.common.JsonCommonAdapter
import com.launchdarkly.observability.otlp.json.logs.JsonLogRecordAdapter
import com.launchdarkly.observability.otlp.json.metrics.JsonMetricsAdapter
import com.launchdarkly.observability.otlp.json.toJsonBytes
import com.launchdarkly.observability.otlp.json.traces.JsonSpanAdapter
import com.launchdarkly.observability.replay.transport.EventExporting
import com.launchdarkly.observability.replay.transport.EventQueueItemPayload
import com.launchdarkly.observability.traces.OtlpTraceExporter
import com.launchdarkly.observability.traces.SpanItemPayload
import io.opentelemetry.sdk.common.InstrumentationScopeInfo
import io.opentelemetry.sdk.resources.Resource
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.nio.ByteBuffer

/** Turns queue payloads into the bytes an item frame holds, and back. */
internal interface EventRecordCodec {
    class Encoded(val kind: Int, val bytes: ByteArray)

    /** Whether [payload] is one this codec stores. */
    fun handles(payload: EventQueueItemPayload): Boolean

    fun encode(payload: EventQueueItemPayload): Encoded?

    fun decode(kind: Int, bytes: ByteArray, offset: Int, size: Int): EventQueueItemPayload?
}

/** A signal the OTLP exporters send, with the frame kind its records are stored under. */
internal enum class OtlpSignal(
    val kind: Int,
    val shape: OtlpRequestShape,
    val exporterClass: Class<out EventExporting>,
) {
    LOGS(1, OtlpRequestShape.LOGS, OtlpLogExporter::class.java),
    SPANS(2, OtlpRequestShape.SPANS, OtlpTraceExporter::class.java),
    METRICS(3, OtlpRequestShape.METRICS, OtlpMetricExporter::class.java),
}

/**
 * A log record, span or metric a later launch read back from disk: the OTLP/JSON its own data encoded to, which the
 * exporter for [signal] sends as it is.
 */
internal class StoredOtlpPayload(
    val signal: OtlpSignal,
    override val timestamp: Long,
    private val storedCost: Int,
    val record: OtlpEncodedRecord,
) : EventQueueItemPayload {
    override fun cost(): Int = storedCost

    override val exporterClass: Class<out EventExporting>
        get() = signal.exporterClass
}

/**
 * Stores logs, spans and metrics as OTLP/JSON, so that a record read back is sent as the bytes its data encoded to
 * rather than rebuilt into OpenTelemetry's data types.
 *
 * An item frame holds the payload's timestamp and cost, then its resource, scope and scope schema URL, each prefixed
 * by its size, and then the record itself.
 */
internal object OtlpRecordCodec : EventRecordCodec {

    override fun handles(payload: EventQueueItemPayload): Boolean =
        payload is LogItemPayload || payload is SpanItemPayload || payload is MetricItemPayload ||
            payload is StoredOtlpPayload

    override fun encode(payload: EventQueueItemPayload): EventRecordCodec.Encoded? {
        val stored = stored(payload) ?: return null
        val out = ByteArrayOutputStream(stored.record.record.size + stored.record.resource.size + 64)
        DataOutputStream(out).apply {
            writeLong(stored.timestamp)
            writeInt(stored.cost())
            writeSized(stored.record.resource)
            writeSized(stored.record.scope)
            writeSized(stored.record.scopeSchemaUrl?.toByteArray(Charsets.UTF_8))
            write(stored.record.record)
            flush()
        }
        return EventRecordCodec.Encoded(stored.signal.kind, out.toByteArray())
    }

    override fun decode(kind: Int, bytes: ByteArray, offset: Int, size: Int): EventQueueItemPayload? {
        val signal = OtlpSignal.entries.firstOrNull { it.kind == kind } ?: return null
        val buffer = ByteBuffer.wrap(bytes, offset, size)
        val timestamp = buffer.long
        val cost = buffer.int
        val resource = buffer.readSized() ?: ByteArray(0)
        val scope = buffer.readSized() ?: ByteArray(0)
        val schemaUrl = buffer.readSized()?.toString(Charsets.UTF_8)
        val record = ByteArray(buffer.remaining()).also { buffer.get(it) }
        return StoredOtlpPayload(signal, timestamp, cost, OtlpEncodedRecord(resource, scope, schemaUrl, record))
    }

    /**
     * [payload] as a stored record, for a request that mixes payloads read back from disk with ones recorded since.
     * Null for a metric with no points, which the adapters leave out of a request too.
     */
    fun stored(payload: EventQueueItemPayload): StoredOtlpPayload? = when (payload) {
        is StoredOtlpPayload -> payload
        is LogItemPayload -> payload.logRecord.let {
            stored(OtlpSignal.LOGS, payload, it.resource, it.instrumentationScopeInfo,
                JsonLogRecordAdapter.toJsonLogRecord(it).toJsonBytes())
        }
        is SpanItemPayload -> payload.spanData.let {
            stored(OtlpSignal.SPANS, payload, it.resource, it.instrumentationScopeInfo,
                JsonSpanAdapter.toJsonSpan(it).toJsonBytes())
        }
        is MetricItemPayload -> payload.metricData.let {
            val metric = JsonMetricsAdapter.toJsonMetric(it) ?: return null
            stored(OtlpSignal.METRICS, payload, it.resource, it.instrumentationScopeInfo, metric.toJsonBytes())
        }
        else -> null
    }

    private fun stored(
        signal: OtlpSignal,
        payload: EventQueueItemPayload,
        resource: Resource,
        scope: InstrumentationScopeInfo,
        record: ByteArray,
    ) = StoredOtlpPayload(
        signal = signal,
        timestamp = payload.timestamp,
        storedCost = payload.cost(),
        record = OtlpEncodedRecord(
            resource = JsonCommonAdapter.toJsonResource(resource).toJsonBytes(),
            scope = JsonCommonAdapter.toJsonInstrumentationScope(scope).toJsonBytes(),
            scopeSchemaUrl = scope.schemaUrl,
            record = record,
        ),
    )

    /** A size of -1 stands for null. */
    private fun DataOutputStream.writeSized(bytes: ByteArray?) {
        writeInt(bytes?.size ?: -1)
        if (bytes != null) write(bytes)
    }

    private fun ByteBuffer.readSized(): ByteArray? {
        val size = int
        if (size < 0) return null
        require(size <= remaining()) { "A stored record is shorter than it says" }
        return ByteArray(size).also { get(it) }
    }
}
