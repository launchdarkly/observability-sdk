package com.example.androidobservability

import android.content.Context
import com.launchdarkly.sdk.LDContext
import com.launchdarkly.sdk.android.integrations.Hook
import com.launchdarkly.sdk.android.integrations.IdentifySeriesContext
import com.launchdarkly.sdk.android.integrations.IdentifySeriesResult
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest

/** Remembers the last identify, including the device context that the LaunchDarkly SDK adds to it. */
object IdentifiedContextHook : Hook("test-app-identified-context") {
    data class Identify(val context: LDContext, val completed: Boolean)

    @Volatile
    var last: Identify? = null

    override fun afterIdentify(
        seriesContext: IdentifySeriesContext,
        seriesData: Map<String, Any>,
        result: IdentifySeriesResult
    ): Map<String, Any> {
        last = Identify(
            context = seriesContext.context,
            completed = result.status == IdentifySeriesResult.IdentifySeriesStatus.COMPLETED
        )
        return seriesData
    }
}

/**
 * Who this app is to LaunchDarkly, and the Observability SDK settings it received for them.
 *
 * The SDK has no API for its settings, so they are read from the preferences where it saves the last answer.
 */
data class RemoteConfigInfo(
    val deviceKey: String?,
    val userKey: String?,
    val email: String?,
    val otherContexts: Map<String, String>,
    /** What came back from the backend, or why nothing did. */
    val status: String,
    val settings: List<Pair<String, String>>,
) {
    companion object {
        private const val PREFERENCES = "com.launchdarkly.observability"
        private const val DEVICE_KIND = "ld_device"
        private const val APPLICATION_KIND = "ld_application"
        private const val USER_KIND = "user"

        fun read(context: Context, mobileKey: String): RemoteConfigInfo {
            val identify = IdentifiedContextHook.last
            val contexts = identify?.context?.let { identified ->
                (0 until identified.individualContextCount)
                    .mapNotNull { identified.getIndividualContext(it) }
                    .associateBy { it.kind.toString() }
            }.orEmpty()
            val keys = contexts.mapValues { it.value.key }
            val saved = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
                .getString("captureSettings.${fingerprint(mobileKey)}", null)
                ?.let(::JSONObject)
            // The SDK keeps the last answer when a request fails, so it can belong to an earlier context.
            val isCurrent = saved?.optString("audience") ==
                fingerprint(keys.toSortedMap().entries.joinToString("\n") { (kind, key) -> "$kind:$key" })
            val current = saved?.getJSONObject("data")?.optJSONObject("current")

            return RemoteConfigInfo(
                deviceKey = keys[DEVICE_KIND],
                userKey = keys[USER_KIND],
                email = contexts[USER_KIND]?.getValue("email")?.stringValue(),
                otherContexts = keys - DEVICE_KIND - USER_KIND - APPLICATION_KIND,
                status = when {
                    identify == null -> "Waiting for identify"
                    !identify.completed -> "Identify did not complete, so settings were not requested"
                    saved == null -> "No answer from the backend yet"
                    !isCurrent -> "No answer for this context yet"
                    current == null -> "Nothing published for Android in this environment"
                    else -> "Received version ${current.optInt("version")}"
                },
                settings = if (isCurrent && current != null) describe(current) else emptyList(),
            )
        }

        private fun describe(settings: JSONObject): List<Pair<String, String>> = buildList {
            add("Observability" to mode(settings.getJSONObject("observability")))
            val replay = mode(settings.getJSONObject("replay"))
            add("Session Replay" to if (settings.optBoolean("replay_included")) "$replay (included by targeting)" else replay)
            settings.optJSONObject("advanced")?.let { advanced ->
                advanced.keys().asSequence()
                    .filterNot { advanced.isNull(it) }
                    .forEach { add(it.replace('_', ' ').replaceFirstChar(Char::uppercase) to describe(advanced.get(it))) }
            }
            if (!settings.isNull("expires_at")) add("Targeting ends" to settings.getString("expires_at"))
            settings.optJSONArray("requested_attributes")?.takeIf { it.length() > 0 }?.let { requested ->
                val names = (0 until requested.length()).map { requested.getJSONObject(it) }
                add("Attributes in rules" to names.joinToString { "${it.getString("kind")}.${it.getString("name")}" })
            }
        }

        private fun describe(value: Any): String = when (value) {
            is JSONArray -> (0 until value.length()).joinToString { value.getString(it) }
            else -> value.toString()
        }

        private fun mode(product: JSONObject): String = when (product.getString("mode")) {
            "on" -> "On, ${product.getDouble("rate").toString().removeSuffix(".0")}%"
            "off" -> "Off"
            else -> "Set in app code"
        }

        /** The SDK's own fingerprint: it names the saved settings and says which contexts they are for. */
        private fun fingerprint(value: String): String =
            MessageDigest.getInstance("SHA-256")
                .digest(value.toByteArray())
                .take(8)
                .joinToString("") { "%02x".format(it) }
    }
}
