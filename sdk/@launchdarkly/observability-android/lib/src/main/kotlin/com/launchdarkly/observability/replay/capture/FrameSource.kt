package com.launchdarkly.observability.replay.capture

import android.os.SystemClock
import com.launchdarkly.observability.context.ObserveLogger
import com.launchdarkly.observability.coroutines.DispatcherProviderHolder
import com.launchdarkly.observability.replay.ReplayOptions
import com.launchdarkly.observability.replay.calculateScaleFactor
import com.launchdarkly.observability.replay.exporter.ImageItemPayload
import com.launchdarkly.observability.replay.hierarchy.HierarchyFrameEncoder
import com.launchdarkly.observability.replay.hierarchy.ViewHierarchyRecorder
import com.launchdarkly.observability.replay.transport.EventQueueItemPayload
import kotlinx.coroutines.withContext

/** Captures the screen in one of the ways [ReplayOptions.CaptureMode] offers. [CaptureManager] decides when. */
internal interface FrameSource {
    /**
     * @param sessionId asked for once the screen has been read.
     * @return what to queue, or `null` when there is nothing new to send.
     */
    suspend fun captureFrame(sessionId: () -> String): EventQueueItemPayload?

    /** Frees the bitmaps kept for reuse between captures, if there are any. */
    fun releaseCachedBitmaps() = Unit
}

internal class ImageFrameSource(
    options: ReplayOptions,
    private val captureService: ImageCaptureServicing,
) : FrameSource {
    private val bitmapPool = captureService.bitmapPool ?: BitmapPool()
    private val exportDiffManager = ExportDiffManager(
        compression = options.compression,
        scale = options.scale ?: 1.0,
        imageQuality = options.imageQuality,
        bitmapPool = bitmapPool,
    )

    override fun releaseCachedBitmaps() = bitmapPool.clear()

    override suspend fun captureFrame(sessionId: () -> String): EventQueueItemPayload? {
        val rawFrame = captureService.captureRawFrame() ?: return null
        return exportDiffManager.createCaptureEvent(rawFrame, sessionId())?.let(::ImageItemPayload)
    }
}

internal class HierarchyFrameSource(
    private val options: ReplayOptions,
    private val logger: ObserveLogger,
) : FrameSource {
    private val windowInspector = WindowInspector(logger)
    private val frameSynchronizer = FrameSynchronizer(logger)
    private val recorder = ViewHierarchyRecorder(options.privacyProfile, logger)
    private val encoder = HierarchyFrameEncoder(options.imageQuality)
    private val drawMonitor = DrawMonitor()
    private var lastCaptureTime = 0L

    override suspend fun captureFrame(sessionId: () -> String): EventQueueItemPayload? {
        val capture = withContext(DispatcherProviderHolder.current.main) { capture() } ?: return null
        return withContext(DispatcherProviderHolder.current.default) { encoder.encode(capture, sessionId()) }
    }

    private suspend fun capture(): HierarchyFrameEncoder.Capture? {
        val currentWindows = windowInspector.appWindows()
        val base = currentWindows.getOrNull(currentWindows.baseWindowIndex() ?: return null) ?: return null
        val now = SystemClock.elapsedRealtime()
        // Read again now and then even so, in case the last capture did not make it to the player.
        if (!drawMonitor.hasChanged(currentWindows) &&
            now - lastCaptureTime < HierarchyFrameEncoder.REFRESH_INTERVAL_MILLIS
        ) {
            return null
        }
        lastCaptureTime = now

        // Everything is laid out by the time a draw begins. Layout, content and masks are read in one go, so they cannot
        // disagree the way a screenshot and its masks can.
        var isRecorded = false
        var capture: HierarchyFrameEncoder.Capture? = null
        frameSynchronizer.sampleAtDraw(base.rootView) {
            // It samples again if this takes longer than it is prepared to wait for a draw.
            if (!isRecorded) capture = record()
            isRecorded = true
        }
        return capture
    }

    private fun record(): HierarchyFrameEncoder.Capture? {
        val windows = windowInspector.appWindows()
        val baseIndex = windows.baseWindowIndex() ?: return null
        val scale = calculateScaleFactor(options.scale, windows[baseIndex].rootView).toFloat()
        return HierarchyFrameEncoder.Capture(
            windows = recorder.record(windows.drop(baseIndex), windows[baseIndex], scale),
            width = windows[baseIndex].width,
            height = windows[baseIndex].height,
            scale = scale,
            timestamp = System.currentTimeMillis(),
        )
    }
}
