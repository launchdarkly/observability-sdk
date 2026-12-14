package com.launchdarkly.observability.logs

import com.launchdarkly.observability.otlp.OtlpConfiguration
import com.launchdarkly.observability.otlp.OtlpHttpClient
import com.launchdarkly.observability.otlp.json.encodeRequest
import com.launchdarkly.observability.otlp.json.logs.JsonLogRecordAdapter
import com.launchdarkly.observability.persistence.OtlpRecordCodec
import com.launchdarkly.observability.persistence.OtlpSignal
import com.launchdarkly.observability.persistence.StoredOtlpPayload
import com.launchdarkly.observability.otlp.json.toJsonBytes
import com.launchdarkly.observability.replay.transport.EventExporting
import com.launchdarkly.observability.replay.transport.EventQueueItem
import io.opentelemetry.sdk.logs.data.LogRecordData

/**
 * [EventExporting] implementation that sends queued [LogItemPayload]s to an OTLP/HTTP+JSON
 * logs endpoint.
 *
 * Mirrors the Swift `OtlpLogExporter`.
 */
class OtlpLogExporter(
    private val httpClient: OtlpHttpClient,
) : EventExporting {

    constructor(
        endpoint: String,
        config: OtlpConfiguration = OtlpConfiguration(),
    ) : this(OtlpHttpClient(endpoint = endpoint, config = config))

    override suspend fun export(items: List<EventQueueItem>) {
        if (items.any { it.payload is StoredOtlpPayload }) {
            httpClient.send(encodeRequest(OtlpSignal.LOGS.shape, items.mapNotNull { OtlpRecordCodec.stored(it.payload)?.record }))
            return
        }
        val logRecords: List<LogRecordData> = items.mapNotNull { item ->
            (item.payload as? LogItemPayload)?.logRecord
        }
        if (logRecords.isEmpty()) return

        val body = JsonLogRecordAdapter.toJsonRequest(logRecords)
        httpClient.send(body.toJsonBytes())
    }
}
