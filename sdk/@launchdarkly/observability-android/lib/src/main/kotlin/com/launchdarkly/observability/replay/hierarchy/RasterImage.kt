package com.launchdarkly.observability.replay.hierarchy

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Picture
import android.os.Build
import androidx.core.graphics.createBitmap
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/** Something drawn at the size it is replayed at. Used once, by [RasterImageEncoder]. */
internal class RasterImage private constructor(
    val width: Int,
    val height: Int,
    private val bitmap: Bitmap?,
    private val picture: Picture?,
) {
    constructor(bitmap: Bitmap) : this(bitmap.width, bitmap.height, bitmap, null)
    constructor(picture: Picture) : this(picture.width, picture.height, null, picture)

    /** The pixels, or `null` if they cannot be had. Slow for a recording, so not for the main thread. */
    fun takePixels(): IntArray? {
        val source = bitmap ?: render() ?: return null
        val pixels = IntArray(width * height)
        source.getPixels(pixels, 0, width, 0, 0, width, height)
        source.recycle()
        return pixels
    }

    private fun render(): Bitmap? {
        if (picture == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null
        val hardware = Bitmap.createBitmap(picture, width, height, Bitmap.Config.HARDWARE)
        return hardware.copy(Bitmap.Config.ARGB_8888, false).also { hardware.recycle() }
    }
}

/**
 * Draws images and drawables into bitmaps, on the main thread because that is the only one they may be drawn from.
 *
 * @param scale replay units per pixel.
 */
internal class Rasterizer(private val scale: Float) {
    private var remainingPixels = MAXIMUM_PIXELS

    /**
     * @param keepsText whether text may be part of the image. See [RasterCanvas].
     * @param draw draws something of [width] by [height] pixels at the origin.
     * @return `null` when it cannot be drawn, or the capture has drawn as much as it may.
     */
    fun draw(width: Float, height: Float, keepsText: Boolean = false, draw: (Canvas) -> Unit): RasterImage? {
        val target = target(width, height) ?: return null
        val bitmap = createBitmap(target.width, target.height)
        try {
            target.render(if (keepsText) Canvas(bitmap) else RasterCanvas(bitmap), draw)
            return RasterImage(bitmap)
        } catch (_: Throwable) {
            bitmap.recycle()
        }
        return record(target, draw)
    }

    /**
     * Whether [draw] leaves everything as it was, as overlays do most of the time. Looked at in small, so something very
     * faint may be missed. Anything that cannot be drawn here counts as something.
     */
    fun isBlank(width: Float, height: Float, draw: (Canvas) -> Unit): Boolean {
        if (!(width > 0f && height > 0f)) return true
        val fit = min(1f, PROBE_SIDE / max(width, height))
        val bitmap = createBitmap(max(1, ceil(width * fit).toInt()), max(1, ceil(height * fit).toInt()))
        return try {
            val canvas = RasterCanvas(bitmap)
            canvas.scale(fit, fit)
            draw(canvas)
            val pixels = IntArray(bitmap.width * bitmap.height)
            bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
            !canvas.refusedText && pixels.all { it ushr 24 == 0 }
        } catch (_: Throwable) {
            false
        } finally {
            bitmap.recycle()
        }
    }

    /** What a Compose modifier drew [under] and [over] the content it was given. */
    class Drawing(val under: RasterImage?, val over: RasterImage?, val refusedText: Boolean)

    /** @param draw as for the other function, and calls the function it is given where the content goes. */
    fun drawAround(width: Float, height: Float, draw: (Canvas, drawContent: () -> Unit) -> Unit): Drawing {
        val target = target(width, height) ?: return Drawing(null, null, refusedText = false)
        val bitmap = createBitmap(target.width, target.height)
        val canvas = RasterCanvas(bitmap)
        var under: Bitmap? = null
        try {
            target.render(canvas) {
                draw(it) {
                    if (under == null) {
                        under = bitmap.copy(Bitmap.Config.ARGB_8888, false)
                        bitmap.eraseColor(Color.TRANSPARENT)
                    }
                }
            }
            return Drawing(
                under = RasterImage(under ?: bitmap),
                over = if (under == null) null else RasterImage(bitmap),
                refusedText = canvas.refusedText,
            )
        } catch (_: Throwable) {
            under?.recycle()
            bitmap.recycle()
        }
        // Text cannot be kept out of a recording.
        val recording = if (canvas.refusedText) null else record(target) { draw(it) {} }
        return Drawing(recording, over = null, canvas.refusedText)
    }

    /** A hardware bitmap cannot be drawn in software. Recording it is cheap, and it is rendered off the main thread. */
    private fun record(target: Target, draw: (Canvas) -> Unit): RasterImage? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null
        return try {
            val picture = Picture()
            target.render(picture.beginRecording(target.width, target.height), draw)
            picture.endRecording()
            RasterImage(picture)
        } catch (_: Throwable) {
            null
        }
    }

    /** The size something is drawn at. */
    private class Target(val width: Int, val height: Int, private val scaleX: Float, private val scaleY: Float) {
        fun render(canvas: Canvas, draw: (Canvas) -> Unit) {
            canvas.scale(scaleX, scaleY)
            draw(canvas)
        }
    }

    private fun target(width: Float, height: Float): Target? {
        if (!(width > 0f && height > 0f)) return null
        val fit = min(scale, MAXIMUM_SIDE / max(width, height))
        val targetWidth = max(1, ceil(width * fit - ROUNDING).toInt())
        val targetHeight = max(1, ceil(height * fit - ROUNDING).toInt())
        if (targetWidth * targetHeight > remainingPixels) return null
        remainingPixels -= targetWidth * targetHeight
        return Target(targetWidth, targetHeight, targetWidth / width, targetHeight / height)
    }

    private companion object {
        const val MAXIMUM_SIDE = 1_024f
        const val PROBE_SIDE = 128f

        /** About ten full screens at the default scale. Bounds the time and memory one capture takes. */
        const val MAXIMUM_PIXELS = 4_000_000

        /** Keeps a length that is a whole number, give or take floating point, from taking one more pixel. */
        const val ROUNDING = 0.01f
    }
}
