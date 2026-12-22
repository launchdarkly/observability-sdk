package com.launchdarkly.observability.remote

import android.content.SharedPreferences
import com.launchdarkly.observability.network.objectOrNull
import com.launchdarkly.observability.util.fingerprint
import org.json.JSONObject

/**
 * The last settings the backend returned.
 *
 * @property defaults settings for contexts nobody has targeted
 * @property current settings for the contexts identified by [audience]
 * @property requestedAttributes attributes that targeting rules check
 */
internal data class SavedCaptureSettings(
    val audience: String,
    val defaults: CaptureSettings,
    val current: CaptureSettings,
    val requestedAttributes: List<AttributeName>,
)

/**
 * Keeps the last settings on disk so a launch starts with them instead of the app's own options, and keeps
 * them while offline. Context keys are stored only as a fingerprint.
 */
internal class CaptureSettingsStore(
    private val prefs: SharedPreferences,
    sdkKey: String,
) {
    private val key = "$KEY_PREFIX.${fingerprint(sdkKey)}"

    fun load(): SavedCaptureSettings? = try {
        prefs.getString(key, null)?.let { stored ->
            val json = JSONObject(stored)
            parse(json.getString("audience"), json.getJSONObject("data"))
        }
    } catch (_: Exception) {
        null
    }

    /** Saves [data], the response's `data` object, and returns it parsed. Throws when it cannot be parsed. */
    fun save(audience: String, data: JSONObject): SavedCaptureSettings {
        val settings = parse(audience, data)
        val stored = JSONObject().put("audience", audience).put("data", data)
        prefs.edit().putString(key, stored.toString()).apply()
        return settings
    }

    internal companion object {
        const val KEY_PREFIX = "captureSettings"

        fun audience(contextKeys: Map<String, String>): String =
            fingerprint(contextKeys.toSortedMap().entries.joinToString("\n") { (kind, key) -> "$kind:$key" })

        private fun parse(audience: String, data: JSONObject) = SavedCaptureSettings(
            audience = audience,
            defaults = data.objectOrNull("defaults", CaptureSettings::fromJson) ?: CaptureSettings.LOCAL,
            current = data.objectOrNull("current", CaptureSettings::fromJson) ?: CaptureSettings.LOCAL,
            requestedAttributes = requestedAttributes(data),
        )

        fun requestedAttributes(data: JSONObject): List<AttributeName> {
            val requested = data.objectOrNull("current")?.optJSONArray("requested_attributes") ?: return emptyList()
            return (0 until requested.length()).map { requested.getJSONObject(it) }
                .map { AttributeName(it.getString("kind"), it.getString("name")) }
        }
    }
}
