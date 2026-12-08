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
import java.nio.ByteBuffer
import java.util.concurrent.ConcurrentHashMap

/** Turns queue payloads into the bytes an item frame holds, and back. */
internal interface EventRecordCodec {
    /** A payload of [size] bytes, which [write] puts into a frame. */
    class Encoded(val kind: Int, val size: Int, val write: (ByteBuffer) -> Unit) {
        constructor(kind: Int, bytes: ByteArray) : this(kind, bytes.size, { it.put(bytes) })
    }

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
        val record = stored.record
        val schemaUrl = record.scopeSchemaUrl?.toByteArray(Charsets.UTF_8)
        val size = Long.SIZE_BYTES + Int.SIZE_BYTES + sizedLength(record.resource) + sizedLength(record.scope) +
            sizedLength(schemaUrl) + record.record.size
        return EventRecordCodec.Encoded(stored.signal.kind, size) { buffer ->
            buffer.putLong(stored.timestamp)
            buffer.putInt(stored.cost())
            buffer.putSized(record.resource)
            buffer.putSized(record.scope)
            buffer.putSized(schemaUrl)
            buffer.put(record.record)
        }
    }

    override fun decode(kind: Int, bytes: ByteArray, offset: Int, size: Int): EventQueueItemPayload? {
        val signal = OtlpSignal.entries.firstOrNull { it.kind == kind } ?: return null
        val buffer = ByteBuffer.wrap(bytes, offset, size)
        val timestamp = buffer.long
        val cost = buffer.int
        val resource = decodedParts.shared(buffer.readSized() ?: ByteArray(0))
        val scope = decodedParts.shared(buffer.readSized() ?: ByteArray(0))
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
            resource = resourceJson.get(resource),
            scope = scopeJson.get(scope),
            scopeSchemaUrl = scope.schemaUrl,
            record = record,
        ),
    )

    // A process has a resource or two and a few scopes, which every record repeats.
    private val resourceJson = JsonCache<Resource> { JsonCommonAdapter.toJsonResource(it).toJsonBytes() }
    private val scopeJson = JsonCache<InstrumentationScopeInfo> {
        JsonCommonAdapter.toJsonInstrumentationScope(it).toJsonBytes()
    }
    private val decodedParts = SharedBytes()

    private fun sizedLength(bytes: ByteArray?) = Int.SIZE_BYTES + (bytes?.size ?: 0)

    /** A size of -1 stands for null. */
    private fun ByteBuffer.putSized(bytes: ByteArray?) {
        putInt(bytes?.size ?: -1)
        if (bytes != null) put(bytes)
    }

    private fun ByteBuffer.readSized(): ByteArray? {
        val size = int
        if (size < 0) return null
        require(size <= remaining()) { "A stored record is shorter than it says" }
        return ByteArray(size).also { get(it) }
    }
}

/** At most this many entries; past it a cache starts over, so that a stream of distinct keys cannot grow it. */
private const val MAX_CACHED_PARTS = 64

/** Each key's JSON, encoded once. Safe to use from any thread. */
private class JsonCache<K : Any>(private val encode: (K) -> ByteArray) {
    private val cache = ConcurrentHashMap<K, ByteArray>()

    fun get(key: K): ByteArray = cache[key] ?: encode(key).also {
        if (cache.size >= MAX_CACHED_PARTS) cache.clear()
        cache[key] = it
    }
}

/** One array for equal bytes, so that records read back with the same resource or scope share it. */
private class SharedBytes {
    private val arrays = ConcurrentHashMap<String, ByteArray>()

    fun shared(bytes: ByteArray): ByteArray {
        val key = String(bytes, Charsets.ISO_8859_1)
        arrays[key]?.let { return it }
        if (arrays.size >= MAX_CACHED_PARTS) arrays.clear()
        return arrays.putIfAbsent(key, bytes) ?: bytes
    }
}
