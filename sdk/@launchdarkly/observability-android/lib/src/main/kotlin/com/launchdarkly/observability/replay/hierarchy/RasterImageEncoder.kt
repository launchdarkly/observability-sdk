package com.launchdarkly.observability.replay.hierarchy

import android.graphics.Bitmap
import android.os.Build
import android.util.Base64
import com.launchdarkly.observability.replay.Base64DataUrl
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

/** Works out how to send what was drawn. Remembers recent images, so that a screen that stays put is not encoded again. */
internal class RasterImageEncoder(imageQuality: Double) {
    sealed interface Result {
        /** Nothing was drawn. */
        data object Empty : Result

        /** Cannot be shown. */
        data object Unavailable : Result

        /** Placed in pixels of the raster, leaving out what was transparent around it. */
        data class Shape(val area: Area, val fit: ShapeFit) : Result
        data class Image(val area: Area, val image: EncodedImage) : Result
    }

    data class Area(val left: Int, val top: Int, val width: Int, val height: Int)

    private data class Key(val hash: Long, val width: Int, val height: Int)

    private val quality = (imageQuality.coerceIn(0.0, 1.0) * 100).roundToInt()
    private val results = object : LinkedHashMap<Key, Result>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Key, Result>) = size > MAXIMUM_ENTRIES
    }

    fun encode(raster: RasterImage): Result {
        val pixels = try {
            raster.takePixels()
        } catch (_: Exception) {
            null
        } ?: return Result.Unavailable
        val key = Key(hash(pixels), raster.width, raster.height)
        return results.getOrPut(key) { encode(pixels, raster.width, raster.height) }
    }

    private fun encode(pixels: IntArray, width: Int, height: Int): Result {
        val area = drawnArea(pixels, width, height) ?: return Result.Empty
        val drawn = if (area.width == width && area.height == height) pixels else crop(pixels, width, area)
        ShapeFit.of(drawn, area.width, area.height)?.let { return Result.Shape(area, it) }

        val bitmap = Bitmap.createBitmap(drawn, area.width, area.height, Bitmap.Config.ARGB_8888)
        val output = ByteArrayOutputStream()
        val mimeType = when {
            drawn.all { it ushr 24 == 0xff } -> {
                bitmap.compress(Bitmap.CompressFormat.JPEG, quality, output)
                "image/jpeg"
            }
            // Lossless is smallest for icons, and far too large for a photo with rounded corners.
            drawn.size <= MAXIMUM_LOSSLESS_PIXELS -> {
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, output)
                "image/png"
            }
            else -> {
                bitmap.compress(lossyWithAlpha, quality, output)
                "image/webp"
            }
        }
        bitmap.recycle()
        if (output.size() == 0 || output.size() > MAXIMUM_BYTES) return Result.Unavailable
        val base64 = Base64.encode(output.toByteArray(), Base64.NO_WRAP)
        return Result.Image(area, EncodedImage(Base64DataUrl(mimeType, base64)))
    }

    private fun drawnArea(pixels: IntArray, width: Int, height: Int): Area? {
        fun isRowEmpty(y: Int) = (0 until width).all { pixels[y * width + it] ushr 24 == 0 }
        val top = (0 until height).firstOrNull { !isRowEmpty(it) } ?: return null
        val bottom = (height - 1 downTo top).first { !isRowEmpty(it) }
        fun isColumnEmpty(x: Int) = (top..bottom).all { pixels[it * width + x] ushr 24 == 0 }
        val left = (0 until width).first { !isColumnEmpty(it) }
        val right = (width - 1 downTo left).first { !isColumnEmpty(it) }
        return Area(left, top, right - left + 1, bottom - top + 1)
    }

    private fun crop(pixels: IntArray, width: Int, area: Area) = IntArray(area.width * area.height) { index ->
        pixels[(area.top + index / area.width) * width + area.left + index % area.width]
    }

    private fun hash(pixels: IntArray): Long {
        var hash = -3750763034362895579L
        for (pixel in pixels) hash = (hash xor pixel.toLong()) * 1099511628211L
        return hash
    }

    private companion object {
        const val MAXIMUM_ENTRIES = 256

        /** A larger image is left out. It would take most of the export queue by itself. */
        const val MAXIMUM_BYTES = 500_000
        const val MAXIMUM_LOSSLESS_PIXELS = 64 * 64

        @Suppress("DEPRECATION")
        val lossyWithAlpha: Bitmap.CompressFormat
            get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Bitmap.CompressFormat.WEBP_LOSSY
            } else {
                Bitmap.CompressFormat.WEBP
            }
    }
}
