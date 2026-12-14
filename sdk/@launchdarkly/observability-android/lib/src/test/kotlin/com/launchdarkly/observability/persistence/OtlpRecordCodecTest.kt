package com.launchdarkly.observability.persistence

import com.launchdarkly.observability.logs.LogItemPayload
import com.launchdarkly.observability.logs.OtlpLogExporter
import com.launchdarkly.observability.metrics.MetricItemPayload
import com.launchdarkly.observability.otlp.OtlpHttpClient
import com.launchdarkly.observability.otlp.json.encodeRequest
import com.launchdarkly.observability.otlp.json.logs.JsonLogRecordAdapter
import com.launchdarkly.observability.otlp.json.metrics.JsonMetricsAdapter
import com.launchdarkly.observability.otlp.json.toJsonBytes
import com.launchdarkly.observability.otlp.json.traces.JsonSpanAdapter
import com.launchdarkly.observability.replay.transport.EventQueueItem
import com.launchdarkly.observability.replay.transport.EventQueueItemPayload
import com.launchdarkly.observability.traces.OtlpTraceExporter
import com.launchdarkly.observability.traces.SpanItemPayload
import io.mockk.coEvery
import io.mockk.mockk
import io.mockk.slot
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.logs.Severity
import io.opentelemetry.api.trace.SpanContext
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.api.trace.TraceFlags
import io.opentelemetry.api.trace.TraceState
import io.opentelemetry.sdk.common.InstrumentationScopeInfo
import io.opentelemetry.sdk.metrics.data.AggregationTemporality
import io.opentelemetry.sdk.metrics.data.LongPointData
import io.opentelemetry.sdk.metrics.internal.data.ImmutableLongPointData
import io.opentelemetry.sdk.metrics.internal.data.ImmutableSumData
import io.opentelemetry.sdk.resources.Resource
import io.opentelemetry.sdk.testing.logs.TestLogRecordData
import io.opentelemetry.sdk.testing.metrics.TestMetricData
import io.opentelemetry.sdk.testing.trace.TestSpanData
import io.opentelemetry.sdk.trace.data.StatusData
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import java.util.concurrent.TimeUnit

class OtlpRecordCodecTest {
    private val resource = Resource.create(Attributes.of(AttributeKey.stringKey("service.name"), "test-service"))
    private val otherResource = Resource.create(Attributes.of(AttributeKey.stringKey("service.name"), "other"))
    private val scope = InstrumentationScopeInfo.builder("test-scope").setVersion("1.2.3")
        .setSchemaUrl("https://opentelemetry.io/schemas/1.21.0").build()
    private val otherScope = InstrumentationScopeInfo.create("other-scope")

    private fun span(name: String, resource: Resource = this.resource, scope: InstrumentationScopeInfo = this.scope) =
        TestSpanData.builder()
            .setName(name)
            .setKind(SpanKind.CLIENT)
            .setSpanContext(
                SpanContext.create("0102030405060708090a0b0c0d0e0f10", "1112131415161718",
                    TraceFlags.getSampled(), TraceState.getDefault())
            )
            .setStartEpochNanos(1_700_000_000_000_000_000L)
            .setEndEpochNanos(1_700_000_001_000_000_000L)
            .setHasEnded(true)
            .setStatus(StatusData.ok())
            .setResource(resource)
            .setInstrumentationScopeInfo(scope)
            .setAttributes(Attributes.of(AttributeKey.stringKey("padding"), "ü ✓ \"quoted\""))
            .setTotalAttributeCount(1)
            .build()

    private fun log(body: String, scope: InstrumentationScopeInfo = this.scope) = TestLogRecordData.builder()
        .setResource(resource)
        .setInstrumentationScopeInfo(scope)
        .setTimestamp(1_700_000_000_000_000_000L, TimeUnit.NANOSECONDS)
        .setSeverity(Severity.WARN)
        .setBody(body)
        .setAttributes(Attributes.of(AttributeKey.longKey("count"), 3L))
        .build()

    private fun metric(name: String) = TestMetricData.builder()
        .setResource(resource)
        .setInstrumentationScopeInfo(scope)
        .setName(name)
        .setDescription("")
        .setUnit("1")
        .setLongSumData(
            ImmutableSumData.create(
                true,
                AggregationTemporality.DELTA,
                listOf<LongPointData>(ImmutableLongPointData.create(1L, 2L, Attributes.empty(), 42L)),
            )
        )
        .build()

    /** Through the codec and back, as a later launch reads it. */
    private fun roundTrip(payload: EventQueueItemPayload): StoredOtlpPayload {
        val encoded = OtlpRecordCodec.encode(payload)!!
        val frame = EventLogFormat.frame(encoded.kind, encoded.size, encoded.write)
        return OtlpRecordCodec.decode(encoded.kind, frame, EventLogFormat.FRAME_HEADER_SIZE, encoded.size)
            as StoredOtlpPayload
    }

    @Test
    fun `records with the same resource and scope share their encoded JSON, before and after storage`() {
        val stored = listOf(span("a"), span("b")).map { OtlpRecordCodec.stored(SpanItemPayload(it))!!.record }
        assertSame(stored[0].resource, stored[1].resource)
        assertSame(stored[0].scope, stored[1].scope)

        val restored = listOf(span("c"), span("d")).map { roundTrip(SpanItemPayload(it)).record }
        assertSame(restored[0].resource, restored[1].resource)
        assertSame(restored[0].scope, restored[1].scope)
    }

    @Test
    fun `stored spans make the request their data makes, grouped by resource and scope`() {
        val spans = listOf(span("a"), span("b", scope = otherScope), span("c", resource = otherResource), span("d"))
        val restored = spans.map { roundTrip(SpanItemPayload(it)) }

        assertEquals(
            JsonSpanAdapter.toJsonRequest(spans).toJsonBytes().decodeToString(),
            encodeRequest(OtlpSignal.SPANS.shape, restored.map { it.record }).decodeToString(),
        )
        assertEquals(OtlpTraceExporter::class.java, restored.first().exporterClass)
    }

    @Test
    fun `stored log records make the request their data makes`() {
        val logs = listOf(log("one"), log("two", scope = otherScope))
        val restored = logs.map { roundTrip(LogItemPayload(it)) }

        assertEquals(
            JsonLogRecordAdapter.toJsonRequest(logs).toJsonBytes().decodeToString(),
            encodeRequest(OtlpSignal.LOGS.shape, restored.map { it.record }).decodeToString(),
        )
        assertEquals(OtlpLogExporter::class.java, restored.first().exporterClass)
    }

    @Test
    fun `stored metrics make the request their data makes`() {
        val metrics = listOf(metric("requests"), metric("errors"))
        val restored = metrics.map { roundTrip(MetricItemPayload(it, timestamp = 1234L)) }

        assertEquals(
            JsonMetricsAdapter.toJsonRequest(metrics).toJsonBytes().decodeToString(),
            encodeRequest(OtlpSignal.METRICS.shape, restored.map { it.record }).decodeToString(),
        )
    }

    @Test
    fun `a stored record keeps its timestamp and cost`() {
        val payload = MetricItemPayload(metric("requests"), timestamp = 1234L)
        val restored = roundTrip(payload)

        assertEquals(1234L, restored.timestamp)
        assertEquals(payload.cost(), restored.cost())
    }

    @Test
    fun `a metric with no points is not stored`() {
        val empty = TestMetricData.builder()
            .setResource(resource)
            .setInstrumentationScopeInfo(scope)
            .setName("empty")
            .setDescription("")
            .setUnit("")
            .setLongSumData(ImmutableSumData.create(true, AggregationTemporality.DELTA, emptyList<LongPointData>()))
            .build()

        assertNull(OtlpRecordCodec.encode(MetricItemPayload(empty, timestamp = 1L)))
    }

    @Test
    fun `the exporter sends restored items together with ones recorded since`() = runBlocking {
        val client = mockk<OtlpHttpClient>()
        val body = slot<ByteArray>()
        coEvery { client.send(capture(body), any()) } returns ByteArray(0)
        val live = span("live")
        val stored = span("stored")

        OtlpTraceExporter(client).export(
            listOf(EventQueueItem(SpanItemPayload(live)), EventQueueItem(roundTrip(SpanItemPayload(stored))))
        )

        assertEquals(
            JsonSpanAdapter.toJsonRequest(listOf(live, stored)).toJsonBytes().decodeToString(),
            body.captured.decodeToString(),
        )
    }
}
