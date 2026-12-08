package com.example.androidobservability

import android.content.Context
import com.launchdarkly.observability.api.ObservabilityOptions

/** Test-app settings that the SDK reads once at start, so a change takes effect at the next launch. */
object TestAppSettings {
    private const val PREFERENCES = "test_app_settings"

    /**
     * Whether undelivered logs, traces and metrics are kept on disk for the next launch. On unless switched off, as
     * in the SDK.
     */
    private const val EVENT_PERSISTENCE = "event_persistence"

    fun isEventPersistenceEnabled(context: Context): Boolean =
        preferences(context).getBoolean(EVENT_PERSISTENCE, true)

    fun setEventPersistenceEnabled(context: Context, enabled: Boolean) {
        preferences(context).edit().putBoolean(EVENT_PERSISTENCE, enabled).apply()
    }

    fun persistence(context: Context): ObservabilityOptions.Persistence =
        if (isEventPersistenceEnabled(context)) {
            ObservabilityOptions.Persistence.enabled()
        } else {
            ObservabilityOptions.Persistence.disabled()
        }

    private fun preferences(context: Context) = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
}
