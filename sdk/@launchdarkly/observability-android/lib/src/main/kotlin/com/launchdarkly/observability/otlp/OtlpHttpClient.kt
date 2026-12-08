package com.launchdarkly.observability.otlp

import com.launchdarkly.observability.BuildConfig
import com.launchdarkly.observability.coroutines.DispatcherProviderHolder
import com.launchdarkly.observability.network.GzipUtil
import com.launchdarkly.observability.network.UrlConnectionProvider
import kotlinx.coroutines.withContext
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.time.Duration

/** A response outside 2xx, with its [status]. */
class OtlpHttpException(val status: Int, message: String) : IOException(message) {
    /**
     * Whether sending the same request again would be rejected again: a client error other than a timeout or too many
     * requests.
     */
    val isPermanent: Boolean
        get() = status in 400..499 && status != 408 && status != 429
}

/**
 * Thin OTLP/HTTP+JSON client. Takes an already encoded OTLP/JSON payload, optionally
 * gzip-compresses it, and POSTs it to the configured endpoint.
 *
 * Mirrors the Swift `OtlpHttpClient`. Non-2xx HTTP statuses surface as [IOException] so
 * callers (e.g. `BatchWorker`) can treat them as retryable export failures.
 */
class OtlpHttpClient(
    private val endpoint: String,
    private val config: OtlpConfiguration = OtlpConfiguration(),
    private val connectionProvider: UrlConnectionProvider = DEFAULT_CONNECTION_PROVIDER,
) {
    /**
     * Sends an OTLP/JSON payload to the configured endpoint.
     *
     * @param body The UTF-8 encoded OTLP/JSON payload.
     * @param explicitTimeout Optional timeout override; the effective timeout is
     *   `min(explicitTimeout, config.timeout)`.
     *
     * @throws IOException if the HTTP response status is not 2xx, or any IO error occurs.
     */
    suspend fun send(
        body: ByteArray,
        explicitTimeout: Duration? = null,
    ) = withContext(DispatcherProviderHolder.current.io) {
        val useGzip = config.compression == OtlpCompression.GZIP
        val payloadBytes = if (useGzip) GzipUtil.gzip(body) else body

        val effectiveTimeoutMs = minOf(
            explicitTimeout?.inWholeMilliseconds ?: Long.MAX_VALUE,
            config.timeout.inWholeMilliseconds,
        ).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()

        var connection: HttpURLConnection? = null
        try {
            val conn = connectionProvider.openConnection(endpoint).also { connection = it }
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.connectTimeout = effectiveTimeoutMs
            conn.readTimeout = effectiveTimeoutMs
            conn.setRequestProperty(HEADER_CONTENT_TYPE, CONTENT_TYPE_JSON)
            conn.setRequestProperty(HEADER_USER_AGENT, userAgent)
            if (useGzip) {
                conn.setRequestProperty(HEADER_CONTENT_ENCODING, "gzip")
            }
            config.headers.forEach { (key, value) ->
                conn.setRequestProperty(key, value)
            }
            conn.setFixedLengthStreamingMode(payloadBytes.size)

            conn.outputStream.use { it.write(payloadBytes) }

            val status = conn.responseCode
            if (status !in 200..299) {
                val errorBody = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: ""
                throw OtlpHttpException(status, "OTLP export HTTP $status: $errorBody")
            }
            // Drain the body to release the underlying connection for keep-alive.
            conn.inputStream.use { it.readBytes() }
        } finally {
            connection?.disconnect()
        }
    }

    companion object {
        internal const val OTLP_VERSION = "0.20.0"
        internal const val HEADER_CONTENT_TYPE = "Content-Type"
        internal const val HEADER_CONTENT_ENCODING = "Content-Encoding"
        internal const val HEADER_USER_AGENT = "User-Agent"
        internal const val CONTENT_TYPE_JSON = "application/json"

        /**
         * OTLP user-agent string per
         * [the spec](https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/protocol/exporter.md#user-agent).
         */
        internal val userAgent: String = run {
            val sdk = BuildConfig.OBSERVABILITY_SDK_VERSION.removePrefix("v")
            "OTel-OTLP-Exporter-Kotlin/$OTLP_VERSION LaunchDarkly-Observability-Android/$sdk"
        }

        internal val DEFAULT_CONNECTION_PROVIDER: UrlConnectionProvider =
            object : UrlConnectionProvider {
                override fun openConnection(url: String): HttpURLConnection =
                    URL(url).openConnection() as HttpURLConnection
            }
    }
}
