package com.example.androidobservability

import android.content.Context
import com.launchdarkly.observability.api.ObservabilityOptions
import com.launchdarkly.observability.replay.ReplayOptions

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

    /** Whether session replay records the view hierarchy, as it does unless switched off, or screenshots. */
    private const val VIEW_HIERARCHY = "view_hierarchy_replay"

    fun isViewHierarchyEnabled(context: Context): Boolean =
        preferences(context).getBoolean(VIEW_HIERARCHY, true)

    fun setViewHierarchyEnabled(context: Context, enabled: Boolean) {
        preferences(context).edit().putBoolean(VIEW_HIERARCHY, enabled).apply()
    }

    fun captureMode(context: Context): ReplayOptions.CaptureMode =
        if (isViewHierarchyEnabled(context)) {
            ReplayOptions.CaptureMode.viewHierarchy()
        } else {
            ReplayOptions.CaptureMode.image()
        }

    private fun preferences(context: Context) = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
}
