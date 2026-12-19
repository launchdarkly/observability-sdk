package com.launchdarkly.observability.replay.masking

import android.graphics.Color
import android.graphics.Matrix
import android.graphics.drawable.ColorDrawable
import android.view.View
import android.view.ViewGroup
import android.view.animation.Animation
import com.launchdarkly.observability.context.ObserveLogger
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.unmockkStatic
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * Tests how [MaskCollector] positions masks under a running tween, which moves pixels without
 * moving the view's geometry. The tween lookup is substituted with fixed samples, since
 * `Animation` and `Transformation` are stubs in unit tests.
 */
class MaskCollectorTweenTest {
    private val logger = mockk<ObserveLogger>(relaxed = true)
    private val identity = mockk<Matrix> { every { isIdentity } returns true }

    private fun translation(dx: Float, dy: Float = 0f, alpha: Float = 1f) =
        TweenSample(floatArrayOf(1f, 0f, dx, 0f, 1f, dy, 0f, 0f, 1f), alpha)

    private fun View.stubCommon(left: Int, top: Int, width: Int, height: Int, tweening: Boolean) {
        every { isShown } returns true
        every { alpha } returns 1f
        every { id } returns View.NO_ID
        every { this@stubCommon.left } returns left
        every { this@stubCommon.top } returns top
        every { this@stubCommon.width } returns width
        every { this@stubCommon.height } returns height
        every { scrollX } returns 0
        every { scrollY } returns 0
        every { matrix } returns identity
        every { animation } returns if (tweening) mockk<Animation>(relaxed = true) else null
    }

    private fun maskedLeaf(left: Int, top: Int, width: Int = 40, height: Int = 20): View =
        mockk<View>(relaxed = true).also {
            it.stubCommon(left, top, width, height, tweening = false)
            every { it.getTag(any()) } returns true
        }

    private fun group(
        vararg children: View,
        left: Int = 0,
        top: Int = 0,
        tweening: Boolean = false,
        opaque: Boolean = false,
    ): ViewGroup = mockk<ViewGroup>(relaxed = true).also {
        it.stubCommon(left, top, 1000, 2000, tweening)
        every { it.getTag(any()) } returns null
        every { it.childCount } returns children.size
        every { it.parent } returns null
        every { it.background } returns
            if (opaque) mockk<ColorDrawable>(relaxed = true) { every { alpha } returns 255 } else null
        children.forEachIndexed { i, child ->
            every { it.getChildAt(i) } returns child
            every { child.parent } returns it
        }
    }

    private fun collect(root: View, tweens: Map<View, TweenSample>): List<Mask> =
        MaskCollector(logger, { null }, { view, _ -> tweens[view] }, { 0L })
            .collectMasks(root, emptyList(), emptyList(), emptyList())

    @Test
    fun `masks follow a tween on an ancestor`() {
        val leaf = maskedLeaf(left = 10, top = 30)
        val screen = group(leaf, left = 0, top = 100, tweening = true)
        val root = group(screen)

        val masks = collect(root, mapOf(screen to translation(dx = 600f)))

        assertEquals(1, masks.size)
        val mask = masks[0]
        assertEquals(610f, mask.rect.left)
        assertEquals(130f, mask.rect.top)
        assertEquals(650f, mask.rect.right)
        assertEquals(150f, mask.rect.bottom)
        assertArrayEquals(floatArrayOf(610f, 130f, 650f, 130f, 650f, 150f, 610f, 150f), mask.points)
    }

    @Test
    fun `masks under a tween carry the window pan`() {
        val leaf = maskedLeaf(left = 10, top = 30)
        val screen = group(leaf, tweening = true)
        val root = group(screen)
        // adjustPan: ViewRootImpl scrolls the window, which getLocationInWindow reports on the root.
        every { root.getLocationInWindow(any()) } answers { firstArg<IntArray>()[1] = -200 }

        val masks = collect(root, mapOf(screen to translation(dx = 600f)))

        assertEquals(610f, masks.single().rect.left)
        assertEquals(-170f, masks.single().rect.top)
    }

    @Test
    fun `nested tweens compound`() {
        val leaf = maskedLeaf(left = 0, top = 0)
        val inner = group(leaf, tweening = true)
        val outer = group(inner, tweening = true)
        val root = group(outer)

        val masks = collect(root, mapOf(outer to translation(dx = 100f), inner to translation(dx = 0f, dy = 50f)))

        assertEquals(100f, masks.single().rect.left)
        assertEquals(50f, masks.single().rect.top)
    }

    @Test
    fun `masks outside the tweening subtree keep the framework geometry`() {
        val still = maskedLeaf(left = 10, top = 10)
        val moving = maskedLeaf(left = 10, top = 10)
        val screen = group(moving, tweening = true)
        val root = group(still, screen)

        val masks = collect(root, mapOf(screen to translation(dx = 300f)))

        assertEquals(2, masks.size)
        // Framework path: getLocationInWindow and RectF's constructor are stubs, so it reads zero.
        assertEquals(0f, masks[0].rect.left)
        assertEquals(null, masks[0].points)
        assertEquals(310f, masks[1].rect.left)
    }

    @Test
    fun `a tween faded below the minimum alpha prunes its subtree`() {
        val leaf = maskedLeaf(left = 0, top = 0)
        val screen = group(leaf, tweening = true)
        val root = group(screen)

        val masks = collect(root, mapOf(screen to translation(dx = 0f, alpha = 0.01f)))

        assertTrue(masks.isEmpty())
    }

    @Test
    fun `a translucent tweening cover keeps the masks behind it`() {
        val behind = maskedLeaf(left = 0, top = 0)
        val cover = group(tweening = true, opaque = true)
        val root = group(behind, cover)

        val masks = withOpaqueColors { collect(root, mapOf(cover to translation(dx = 0f, alpha = 0.3f))) }

        assertEquals(1, masks.size)
    }

    @Test
    fun `an opaque tweening cover culls only where it is drawn`() {
        val behind = maskedLeaf(left = 0, top = 0)
        val cover = group(tweening = true, opaque = true)
        val root = group(behind, cover)

        // The mask behind reads as a zero rect at the origin (see above). Drawn at its layout
        // position the cover hides it; slid off to the right, it doesn't.
        val atRest = withOpaqueColors { collect(root, mapOf(cover to translation(dx = 0f))) }
        val slidAway = withOpaqueColors { collect(root, mapOf(cover to translation(dx = 500f))) }

        assertTrue(atRest.isEmpty())
        assertEquals(1, slidAway.size)
    }

    private fun <T> withOpaqueColors(block: () -> T): T {
        mockkStatic(Color::class)
        try {
            every { Color.alpha(any()) } returns 255
            return block()
        } finally {
            unmockkStatic(Color::class)
        }
    }
}
