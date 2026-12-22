package com.launchdarkly.observability.remote

import com.launchdarkly.observability.context.ObserveLogger
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Keeps [settings] in step with what is published in LaunchDarkly for the identified contexts.
 *
 * A launch starts from the settings saved by the previous one, or the app's own options the first time.
 * They are fetched after every identify, when the app returns to the foreground with old settings, and when
 * a targeting rule ends. A failed fetch changes nothing.
 */
internal class RemoteCaptureSettings(
    private val store: CaptureSettingsStore,
    private val scope: CoroutineScope,
    private val logger: ObserveLogger,
    private val now: () -> Long = System::currentTimeMillis,
    private val fetch: suspend (contextKeys: Map<String, String>) -> JSONObject,
) {
    private val lock = Any()
    private var contextKeys: Map<String, String>? = null
    private var saved: SavedCaptureSettings? = store.load()
    private var fetchedAtMillis: Long? = null
    private var fetchJob: Job? = null
    private var expiryJob: Job? = null

    private val _settings = MutableStateFlow(effective())
    val settings: StateFlow<CaptureSettings> = _settings.asStateFlow()

    fun onIdentify(contextKeys: Map<String, String>) {
        synchronized(lock) {
            this.contextKeys = contextKeys
            // Settings targeted at the previous contexts must not carry over to these.
            val audience = CaptureSettingsStore.audience(contextKeys)
            saved = saved?.let { if (it.audience == audience) it else it.copy(audience = audience, current = it.defaults) }
            publish()
            refresh()
        }
    }

    fun onForeground() {
        synchronized(lock) {
            val age = fetchedAtMillis?.let { now() - it }
            if (age == null || age !in 0 until MAX_AGE_MILLIS) refresh()
        }
    }

    // Must be called with [lock] held, like the other private functions that change state.
    private fun refresh() {
        val requested = contextKeys ?: return
        fetchJob?.cancel()
        fetchJob = scope.launch {
            val data = try {
                fetch(requested)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                logger.warn("Failed to load Observability SDK settings, keeping the current ones: ${e.message}")
                null
            }
            synchronized(lock) {
                // A newer identify owns the settings now.
                if (contextKeys !== requested) return@launch
                if (data != null) {
                    try {
                        saved = store.save(CaptureSettingsStore.audience(requested), data)
                        fetchedAtMillis = now()
                    } catch (e: Exception) {
                        logger.warn("Ignoring Observability SDK settings that could not be read: ${e.message}")
                    }
                }
                publish()
            }
        }
    }

    private fun publish() {
        _settings.value = effective()
        expiryJob?.cancel()
        val remaining = (saved?.current?.expiresAtMillis ?: return) - now()
        if (remaining <= 0) return
        expiryJob = scope.launch {
            delay(remaining)
            synchronized(lock) {
                refresh()
                // Not identified yet, so there is nothing to fetch with.
                if (contextKeys == null) publish()
            }
        }
    }

    private fun effective(): CaptureSettings {
        val saved = saved ?: return CaptureSettings.LOCAL
        val expiresAt = saved.current.expiresAtMillis
        return if (expiresAt != null && expiresAt <= now()) saved.defaults else saved.current
    }

    internal companion object {
        const val MAX_AGE_MILLIS = 5 * 60 * 1000L
    }
}
