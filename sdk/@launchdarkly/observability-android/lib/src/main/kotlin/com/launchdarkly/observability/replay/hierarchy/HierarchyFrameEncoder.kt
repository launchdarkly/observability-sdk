package com.launchdarkly.observability.replay.hierarchy

import com.launchdarkly.observability.replay.exporter.HierarchyItemPayload
import com.launchdarkly.observability.replay.scaleCoordinate

/** Turns captured views into what gets queued. Runs off the main thread, one capture at a time. */
internal class HierarchyFrameEncoder(encode: (RasterImage) -> RasterImageEncoder.Result) {
    constructor(imageQuality: Double) : this(RasterImageEncoder(imageQuality)::encode)

    /** @param width in pixels, as are [height] and everything in [windows]. */
    class Capture(
        val windows: List<ViewSnapshot>,
        val width: Int,
        val height: Int,
        /** Replay units per pixel. */
        val scale: Float,
        val timestamp: Long,
    )

    private val builder = ReplayNodeBuilder(encode)
    private var last: HierarchyItemPayload? = null

    /** @return `null` when nothing changed. */
    @Synchronized
    fun encode(capture: Capture, sessionId: String): HierarchyItemPayload? {
        val last = last
        // The clock may have been set back. The player expects events in order.
        if (last != null && capture.timestamp in last.timestamp - CLOCK_CHANGE_MILLIS..last.timestamp) return null

        val width = scaleCoordinate(capture.width.toFloat(), capture.scale.toDouble())
        val height = scaleCoordinate(capture.height.toFloat(), capture.scale.toDouble())
        val frame = HierarchyFrame(
            root = builder.makePage(capture.windows, width, height, capture.scale),
            width = width,
            height = height,
            timestamp = capture.timestamp,
            orientation = 0,
        )
        if (last != null && last.sessionId == sessionId && last.frame.isSameAs(frame) &&
            capture.timestamp - last.timestamp in 0 until REFRESH_INTERVAL_MILLIS
        ) {
            return null
        }
        return HierarchyItemPayload(frame, sessionId, previous = last).also { this.last = it }
    }

    private fun HierarchyFrame.isSameAs(other: HierarchyFrame) =
        root == other.root && width == other.width && height == other.height

    companion object {
        /**
         * An unchanged screen is queued again after this long. The exporter sends nothing for it, unless the player never got
         * the previous one: the queue may have been full, or the backend may have refused it.
         */
        const val REFRESH_INTERVAL_MILLIS = 10_000L

        /** Further back than this is a changed clock, and waiting for it to catch up would stop the recording. */
        private const val CLOCK_CHANGE_MILLIS = 1_000L
    }
}
