package com.launchdarkly.observability.replay.hierarchy

import com.launchdarkly.observability.replay.masking.Transform3

/**
 * What one view, or one layer of a Compose layout, looked like when it was captured.
 *
 * Filled in on the main thread, doing as little there as possible. Everything in it is an immutable copy, so formatting
 * and image encoding happen elsewhere. Lengths are in pixels.
 */
internal class ViewSnapshot(
    /** What ties it to the same view in the next capture. */
    val id: Int,
    /** Position in the parent's coordinate space, before [transform]. */
    var frame: Bounds,
) {
    /** Applied about the top-left corner. */
    var transform: Transform3? = null

    /** Set for a view that scrolls its children. They go in a wrapper, so scrolling moves one node. */
    var scroll: Offset? = null
    var opacity = 1f
    var clipsToBounds = false
    var cornerRadii: FloatArray? = null
    var shadow: Shadow? = null

    /** Drawn before the children, in order. */
    val content = mutableListOf<Content>()
    val children = mutableListOf<ViewSnapshot>()

    /** Drawn after the children. */
    val foreground = mutableListOf<Content>()

    data class Offset(val x: Float, val y: Float)

    data class Bounds(val left: Float, val top: Float, val width: Float, val height: Float) {
        val right: Float get() = left + width
        val bottom: Float get() = top + height
    }

    data class Border(val width: Float, val color: Int)

    /** @param bounds what casts it, if that is not the whole view. */
    data class Shadow(val elevation: Float, val cornerRadius: Float, val bounds: Bounds? = null)

    sealed interface Content {
        /** Hidden by the privacy settings. Nothing about the content is recorded. */
        data object Masked : Content

        /** Something is drawn here that the recorder cannot describe. */
        data object Placeholder : Content

        class Shape(
            val bounds: Bounds,
            val color: Int,
            /** From the top left, clockwise. */
            val cornerRadii: FloatArray? = null,
            val border: Border? = null,
        ) : Content

        /** What a drawable drew. Turned back into a [Shape] when that is all it was. */
        class Raster(val bounds: Bounds, val image: RasterImage) : Content

        class Text(val runs: List<TextRun>) : Content
    }
}

/**
 * A piece of one line in a single style, with the position and width it had on the device.
 *
 * The player must not wrap text itself: its fonts differ, so its lines would too.
 */
internal data class TextRun(
    val text: String,
    val x: Float,
    val baseline: Float,
    val width: Float,
    val style: TextStyle,
)

internal data class TextStyle(
    val size: Float,
    val color: Int,
    val weight: Int = 400,
    val isItalic: Boolean = false,
    val family: Family = Family.SANS_SERIF,
    val isUnderlined: Boolean = false,
    val isStruckThrough: Boolean = false,
) {
    enum class Family { SANS_SERIF, SERIF, MONOSPACE }
}
