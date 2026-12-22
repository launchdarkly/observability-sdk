package com.launchdarkly.observability.replay.capture

import com.launchdarkly.observability.replay.ReplayOptions
import com.launchdarkly.observability.replay.transport.EventQueueItemPayload
import io.opentelemetry.android.session.SessionManager
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow

/**
 * Takes frames from [frameSource] and emits them, ready to be queued, on [captureFlow].
 *
 * @param sessionManager Used to get current session for tagging frames with session id
 */
internal class CaptureManager(
    private val sessionManager: SessionManager,
    options: ReplayOptions,
    private val frameSource: FrameSource,
    // TODO: O11Y-628 - add captureQuality options
) {
    private val _captureEventFlow = MutableSharedFlow<EventQueueItemPayload>()
    val captureFlow: SharedFlow<EventQueueItemPayload> = _captureEventFlow.asSharedFlow()
    val captureDelayMillis: Long = if (options.frameRate > 0) {
        (1000.0 / options.frameRate).toLong().coerceAtLeast(1L)
    } else {
        Long.MAX_VALUE
    }

    /**
     * Requests a frame be taken now.
     */
    suspend fun captureNow() {
        val payload = frameSource.captureFrame(sessionId = sessionManager::getSessionId) ?: return
        _captureEventFlow.emit(payload)
    }

    /**
     * Frees the bitmaps kept for reuse between captures. Call while capture is paused; the next
     * capture allocates them again.
     */
    fun releaseCachedBitmaps() {
        frameSource.releaseCachedBitmaps()
    }
}
