package com.launchdarkly.observability.replay.hierarchy

import com.launchdarkly.observability.replay.hierarchy.ViewSnapshot.Bounds
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class HierarchyFrameEncoderTest {
    private val encoder = HierarchyFrameEncoder { RasterImageEncoder.Result.Empty }

    private fun encode(x: Float, time: Long, session: String = "a") = encoder.encode(
        HierarchyFrameEncoder.Capture(listOf(ViewSnapshot(1, Bounds(x, 0f, 10f, 10f))), 1080, 2400, 1 / 2.625f, time),
        session,
    )

    @Test
    fun `the page has the size image mode gives it`() {
        val frame = encode(0f, 1_000)?.frame
        assertEquals(411 to 914, frame?.width to frame?.height)
    }

    @Test
    fun `an unchanged screen is left out, but not for long`() {
        assertNotNull(encode(0f, 1_000))
        assertNull(encode(0f, 2_000))
        assertNotNull(encode(1f, 3_000))
        assertNull(encode(1f, 12_999))
        assertNotNull(encode(1f, 13_000))
    }

    @Test
    fun `a new session gets the screen again`() {
        assertNotNull(encode(0f, 1_000))
        assertNotNull(encode(0f, 1_500, session = "b"))
    }

    @Test
    fun `captures stay in order, and survive a changed clock`() {
        assertNotNull(encode(0f, 100_000))
        assertNull(encode(1f, 99_900))
        assertNotNull(encode(1f, 50_000))
    }
}
