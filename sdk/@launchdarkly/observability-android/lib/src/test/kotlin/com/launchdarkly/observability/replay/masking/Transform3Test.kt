package com.launchdarkly.observability.replay.masking

import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class Transform3Test {

    private fun scale(sx: Float, sy: Float) = Transform3(floatArrayOf(sx, 0f, 0f, 0f, sy, 0f, 0f, 0f, 1f))

    @Test
    fun `composes in local space like Matrix preConcat`() {
        // Translate, then scale in the translated space: the origin lands on the translation and
        // the far corner is scaled before being moved.
        val transform = Transform3.translate(100f, 50f) * scale(2f, 3f)

        assertArrayEquals(
            floatArrayOf(100f, 50f, 120f, 50f, 120f, 80f, 100f, 80f),
            transform.mapCorners(10f, 10f),
        )
    }

    @Test
    fun `inverse undoes the transform`() {
        val transform = Transform3.translate(-30f, 12f) * scale(4f, 0.5f)
        val roundTrip = transform.inverse()!! * transform

        assertArrayEquals(floatArrayOf(0f, 0f, 8f, 0f, 8f, 6f, 0f, 6f), roundTrip.mapCorners(8f, 6f), 1e-4f)
    }

    @Test
    fun `singular transform has no inverse`() {
        assertNull(scale(0f, 1f).inverse())
    }

    @Test
    fun `alignment survives translation and scale but not rotation`() {
        assertTrue((Transform3.translate(5f, 5f) * scale(2f, 2f)).keepsRectsAligned)
        assertFalse(Transform3(floatArrayOf(0f, -1f, 0f, 1f, 0f, 0f, 0f, 0f, 1f)).keepsRectsAligned)
    }

    @Test
    fun `identity is recognized`() {
        assertTrue(Transform3.IDENTITY.isIdentity)
        assertFalse(Transform3.translate(1f, 0f).isIdentity)
    }
}
