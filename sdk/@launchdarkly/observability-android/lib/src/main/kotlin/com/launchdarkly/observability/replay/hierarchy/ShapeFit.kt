package com.launchdarkly.observability.replay.hierarchy

import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Recognizes a plain rectangle, with or without rounded corners and an even border, from its pixels.
 *
 * Most backgrounds are one, but each library draws them with drawables of its own that do not say so. Looking at the
 * result works for all of them, gets the colors right whatever tints apply, and makes for a sharper and smaller replay
 * than the pixels would.
 */
internal data class ShapeFit(
    val fill: Int,
    /** From the top left, clockwise. */
    val cornerRadii: List<Float>,
    val borderWidth: Int,
    val borderColor: Int,
    /** How much of the outermost pixels the shape leaves uncovered: left, top, right and bottom. */
    val insets: List<Float> = listOf(0f, 0f, 0f, 0f),
) {
    companion object {
        private const val TOLERANCE = 6
        private const val MAXIMUM_BORDER = 8

        /** Pixels this close to an edge are blends of the colors on either side of it. */
        private const val EDGE = 1.25f

        /** @param pixels of an image with nothing transparent around it, unless it is the shape's own corners. */
        fun of(pixels: IntArray, width: Int, height: Int): ShapeFit? {
            fun pixel(x: Int, y: Int) = pixels[y * width + x]

            val fill = pixel(width / 2, height / 2)
            if (pixels.all { it == fill }) return ShapeFit(fill, listOf(0f, 0f, 0f, 0f), 0, 0)
            val shortSide = min(width, height)
            if (shortSide < 4) {
                // A line, most often a divider.
                val color = pixels.maxBy { it ushr 24 }
                if (!pixels.all { isFaded(it, color) }) return null
                return ShapeFit(color, listOf(0f, 0f, 0f, 0f), 0, 0, insets(pixels, width, height, color))
            }

            // Measured across a long side, because a short one may be all curve.
            fun inward(distance: Int) =
                if (width > height) pixel(width / 2, distance) else pixel(distance, height / 2)
            var border = 0
            while (border <= MAXIMUM_BORDER && !isFaded(inward(border), fill)) border++
            if (border > MAXIMUM_BORDER || border * 2 >= shortSide) return null
            val borderColor = if (border == 0) 0 else inward(border / 2)

            // How far down the side a corner starts, which gives its radius: the first pixel of the side is drawn once
            // the circle comes within half a pixel of the edge.
            fun radius(x: Int, rows: IntProgression): Float {
                val gap = rows.indexOfFirst { pixel(x, it) ushr 24 >= 128 }
                if (gap <= 0) return 0f
                val root = (1 + sqrt(1f + 4f * gap)) / 2
                return min(root * root, shortSide / 2f)
            }
            val down = 0 until height / 2 + 1
            val up = height - 1 downTo height / 2
            val radii = listOf(radius(0, down), radius(width - 1, down), radius(width - 1, up), radius(0, up))

            for (y in 0 until height) {
                for (x in 0 until width) {
                    val depth = depth(x + 0.5f, y + 0.5f, width.toFloat(), height.toFloat(), radii)
                    val expected = when {
                        depth < -EDGE -> 0
                        depth < EDGE && isNearCorner(x, y, width, height, radii) -> continue
                        abs(depth - border) < EDGE && isNearCorner(x, y, width, height, radii) -> continue
                        depth < border -> borderColor
                        else -> fill
                    }
                    val actual = pixel(x, y)
                    // The outermost pixels are fainter if the shape does not end on a whole one.
                    if (!matches(actual, expected) && !(depth < 1f && isFaded(actual, expected))) return null
                }
            }
            val insets = insets(pixels, width, height, if (border == 0) fill else borderColor)
            return ShapeFit(fill, radii, border, borderColor, insets)
        }

        private fun insets(pixels: IntArray, width: Int, height: Int, color: Int): List<Float> {
            val row = height / 2 * width
            val sides = listOf(row, width / 2, row + width - 1, (height - 1) * width + width / 2)
            val alpha = max(1, color ushr 24)
            return sides.map { (1f - (pixels[it] ushr 24).toFloat() / alpha).coerceIn(0f, 1f) }
        }

        private fun isNearCorner(x: Int, y: Int, width: Int, height: Int, radii: List<Float>): Boolean {
            val radius = radii[corner(x + 0.5f, y + 0.5f, width.toFloat(), height.toFloat())]
            return min(x + 0.5f, width - x - 0.5f) < radius && min(y + 0.5f, height - y - 0.5f) < radius
        }

        private fun corner(x: Float, y: Float, width: Float, height: Float): Int =
            if (y < height / 2) (if (x < width / 2) 0 else 1) else (if (x < width / 2) 3 else 2)

        /** Distance to the nearest edge; negative outside of the shape. */
        private fun depth(x: Float, y: Float, width: Float, height: Float, radii: List<Float>): Float {
            val radius = radii[corner(x, y, width, height)]
            val fromSide = min(x, width - x)
            val fromEnd = min(y, height - y)
            if (fromSide >= radius || fromEnd >= radius) return min(fromSide, fromEnd)
            return radius - hypot(radius - fromSide, radius - fromEnd)
        }

        private fun matches(a: Int, b: Int): Boolean {
            if (a == b) return true
            val alphaA = a ushr 24
            val alphaB = b ushr 24
            if (abs(alphaA - alphaB) > TOLERANCE) return false
            // The color of a nearly transparent pixel is mostly rounding.
            return max(max(difference(a, b, 16), difference(a, b, 8)), difference(a, b, 0)) *
                max(alphaA, alphaB) <= TOLERANCE * 255
        }

        /** Whether [pixel] is [color] at the same or a lower opacity. */
        private fun isFaded(pixel: Int, color: Int): Boolean {
            val alpha = pixel ushr 24
            if (alpha == 0) return color ushr 24 == 0
            if (alpha > (color ushr 24) + TOLERANCE) return false
            return max(max(difference(pixel, color, 16), difference(pixel, color, 8)), difference(pixel, color, 0)) *
                alpha <= TOLERANCE * 255
        }

        private fun difference(a: Int, b: Int, shift: Int) = abs((a ushr shift and 0xff) - (b ushr shift and 0xff))
    }
}
