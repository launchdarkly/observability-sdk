package com.launchdarkly.observability.replay.hierarchy

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import kotlin.math.hypot
import kotlin.math.min

class ShapeFitTest {
    private val fill = 0xFF3366CC.toInt()
    private val line = 0xFF202020.toInt()

    /** Draws a rounded rectangle with soft edges, sampling each pixel in 8 by 8 places. */
    private fun draw(width: Int, height: Int, radius: Float, border: Float = 0f, inset: Float = 0f, fill: Int = this.fill) =
        IntArray(width * height) { index ->
            var inFill = 0
            var inBorder = 0
            for (row in 0 until 8) for (column in 0 until 8) {
                val x = index % width + (column + 0.5f) / 8
                val y = index / width + (row + 0.5f) / 8
                val side = min(x, width - x)
                val end = min(y - inset, height - inset - y)
                val depth = if (side >= radius || end >= radius) min(side, end) else radius - hypot(radius - side, radius - end)
                if (depth >= border) inFill++ else if (depth >= 0) inBorder++
            }
            val alpha = inFill * (fill ushr 24) + inBorder * 255
            if (alpha == 0) return@IntArray 0
            var color = (alpha / 64) shl 24
            for (shift in listOf(16, 8, 0)) {
                val value = inFill * (fill ushr 24) * (fill ushr shift and 0xff) + inBorder * 255 * (line ushr shift and 0xff)
                color = color or ((value / alpha) shl shift)
            }
            color
        }

    private fun fit(width: Int, height: Int, radius: Float, border: Float = 0f, inset: Float = 0f, fill: Int = this.fill) =
        ShapeFit.of(draw(width, height, radius, border, inset, fill), width, height)

    @Test
    fun `recognizes rectangles`() {
        assertEquals(ShapeFit(fill, listOf(0f, 0f, 0f, 0f), 0, 0), fit(40, 20, radius = 0f))
    }

    @Test
    fun `recognizes rounded corners, up to pills and circles`() {
        for ((width, height, radius) in listOf(Triple(100, 60, 4f), Triple(100, 60, 12f), Triple(118, 40, 20f), Triple(24, 24, 12f))) {
            val fit = fit(width, height, radius)!!
            assertEquals(fill, fit.fill)
            assertEquals(0, fit.borderWidth)
            fit.cornerRadii.forEach { assertEquals(radius, it, 1.5f, "$width x $height, $radius") }
        }
    }

    @Test
    fun `recognizes borders, around a color or around nothing`() {
        for (inside in listOf(fill, 0)) {
            val fit = fit(120, 56, radius = 8f, border = 1f, fill = inside)!!
            assertEquals(inside, fit.fill)
            assertEquals(1, fit.borderWidth)
            assertEquals(line, fit.borderColor)
        }
    }

    @Test
    fun `measures edges that are not on a whole pixel`() {
        val fit = fit(100, 40, radius = 0f, inset = 0.5f)!!
        assertEquals(listOf(0f, 0.5f, 0f, 0.5f), fit.insets.map { Math.round(it * 10) / 10f })
    }

    @Test
    fun `recognizes lines`() {
        assertEquals(fill, fit(200, 3, radius = 0f, inset = 0.25f)?.fill)
    }

    @Test
    fun `leaves pictures alone`() {
        assertNull(ShapeFit.of(IntArray(400) { 0xFF000000.toInt() or it * 40_000 }, 20, 20))
        val icon = draw(40, 40, radius = 0f)
        for (index in 0 until 40) icon[index * 40 + index] = line
        assertNull(ShapeFit.of(icon, 40, 40))
    }
}
