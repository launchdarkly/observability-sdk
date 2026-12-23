package com.launchdarkly.observability.remote

import com.launchdarkly.observability.api.ObservabilityOptions.LogLevel
import com.launchdarkly.observability.network.booleanOrNull
import com.launchdarkly.observability.network.intOrNull
import com.launchdarkly.observability.network.objectOrNull
import com.launchdarkly.observability.network.stringOrNull
import com.launchdarkly.observability.replay.ReplayOptions
import org.json.JSONObject
import java.security.MessageDigest
import java.time.Instant

/**
 * What the published settings say about one product.
 */
internal sealed interface CaptureMode {
    /** The options set in the app apply. */
    data object Local : CaptureMode
    data object Off : CaptureMode

    /** Capture [percent] of sessions, from 0 to 100. */
    data class On(val percent: Double) : CaptureMode
}

/**
 * Observability SDK settings published in LaunchDarkly, already resolved by the backend for the current
 * contexts. A null field means the app's own option applies.
 */
internal data class CaptureSettings(
    val observability: CaptureMode = CaptureMode.Local,
    /** A percentage here is a share of the sessions [observability] captures. */
    val replay: CaptureMode = CaptureMode.Local,
    /** The contexts are targeted with Include, so [observability] sampling does not limit replay. */
    val replayIncluded: Boolean = false,
    val maskTextInputs: Boolean? = null,
    val maskText: Boolean? = null,
    val maskImages: Boolean? = null,
    val maskWebViews: Boolean? = null,
    /** Masked in addition to the elements the app masks itself. */
    val maskIds: List<String> = emptyList(),
    val maskClassNames: List<String> = emptyList(),
    val minimumLogLevel: LogLevel? = null,
    val frameRate: Int? = null,
    /** From 0 to 100. */
    val imageQuality: Int? = null,
    /** When a targeting rule used here ends. */
    val expiresAtMillis: Long? = null,
) {
    fun capturesObservability(sessionId: String): Boolean = when (observability) {
        CaptureMode.Local -> true
        CaptureMode.Off -> false
        is CaptureMode.On -> inShare(sessionId, "observability", observability.percent)
    }

    /**
     * Whether replay records [sessionId].
     *
     * @param ignoreSampling the app asked to record regardless of percentages. Off still applies.
     * @param localSampling the app's own sampling decision, used when replay is left to the app.
     */
    fun capturesReplay(sessionId: String, ignoreSampling: Boolean, localSampling: () -> Boolean): Boolean {
        if (replay == CaptureMode.Off) return false
        if (replayIncluded || ignoreSampling) return true
        if (!capturesObservability(sessionId)) return false
        return when (replay) {
            is CaptureMode.On -> inShare(sessionId, "replay", replay.percent)
            else -> localSampling()
        }
    }

    fun applyTo(options: ReplayOptions): ReplayOptions {
        val privacy = options.privacyProfile
        return options.copy(
            privacyProfile = privacy.copy(
                maskTextInputs = maskTextInputs ?: privacy.maskTextInputs,
                maskText = maskText ?: privacy.maskText,
                maskImageViews = maskImages ?: privacy.maskImageViews,
                maskWebViews = maskWebViews ?: privacy.maskWebViews,
                maskXMLViewIds = privacy.maskXMLViewIds + maskIds,
                maskClassNames = privacy.maskClassNames + maskClassNames,
            ),
            frameRate = frameRate?.toDouble() ?: options.frameRate,
            imageQuality = imageQuality?.let { it / 100.0 } ?: options.imageQuality,
        )
    }

    companion object {
        /** Nothing is published: every option set in the app applies. */
        val LOCAL = CaptureSettings()

        /** Parses `SdkCaptureSettings`. Unknown values fall back to the app's own option. */
        fun fromJson(json: JSONObject) = CaptureSettings(
            observability = mode(json.getJSONObject("observability")),
            replay = mode(json.getJSONObject("replay")),
            replayIncluded = json.booleanOrNull("replay_included") ?: false,
            expiresAtMillis = json.stringOrNull("expires_at")?.let { Instant.parse(it).toEpochMilli() },
        ).let { settings ->
            val advanced = json.objectOrNull("advanced") ?: return@let settings
            settings.copy(
                maskTextInputs = mask(advanced, "text_inputs"),
                maskText = mask(advanced, "text_labels"),
                maskImages = mask(advanced, "images"),
                maskWebViews = mask(advanced, "web_views"),
                maskIds = strings(advanced, "mask_ids"),
                maskClassNames = strings(advanced, "mask_classes"),
                minimumLogLevel = when (advanced.stringOrNull("minimum_log_level")) {
                    "debug" -> LogLevel.DEBUG
                    "info" -> LogLevel.INFO
                    "warn" -> LogLevel.WARN
                    "error" -> LogLevel.ERROR
                    "off" -> LogLevel.NONE
                    else -> null
                },
                frameRate = advanced.intOrNull("frame_rate"),
                imageQuality = advanced.intOrNull("image_quality"),
            )
        }

        private fun mode(json: JSONObject): CaptureMode = when (json.getString("mode")) {
            "off" -> CaptureMode.Off
            "on" -> CaptureMode.On(json.getDouble("rate"))
            else -> CaptureMode.Local
        }

        private fun mask(json: JSONObject, name: String): Boolean? = when (json.stringOrNull(name)) {
            "mask" -> true
            "unmask" -> false
            else -> null
        }

        private fun strings(json: JSONObject, name: String): List<String> {
            val values = json.optJSONArray(name) ?: return emptyList()
            return (0 until values.length()).map(values::getString)
        }

        /**
         * Places the session at a fixed point of 0-100 per product, so the answer never changes during a
         * session and raising a percentage only adds sessions. Each product has its own point, which is
         * what makes the two percentages multiply.
         */
        private fun inShare(sessionId: String, product: String, percent: Double): Boolean {
            if (percent <= 0.0) return false
            if (percent >= 100.0) return true
            val digest = MessageDigest.getInstance("SHA-256").digest("$product:$sessionId".toByteArray())
            val point = digest.take(4).fold(0L) { value, byte -> (value shl 8) or (byte.toLong() and 0xff) }
            return point * 100.0 / (1L shl 32) < percent
        }
    }
}
