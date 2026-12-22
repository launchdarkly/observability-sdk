package com.launchdarkly.observability.replay.capture

import android.graphics.Bitmap
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.unmockkStatic
import io.mockk.verify
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

class BitmapPoolTest {
    private val created = mutableListOf<Bitmap>()

    @BeforeEach
    fun setUp() {
        mockkStatic(Bitmap::class)
        every { Bitmap.createBitmap(any<Int>(), any<Int>(), any()) } answers {
            fakeBitmap(firstArg(), secondArg()).also { created += it }
        }
    }

    @AfterEach
    fun tearDown() {
        unmockkStatic(Bitmap::class)
    }

    @Test
    fun `released bitmap is reused by the next acquire of the same size`() {
        val pool = BitmapPool()

        val first = pool.acquire(100, 200)
        pool.release(first)
        val second = pool.acquire(100, 200)

        assertSame(first, second)
        assertEquals(1, created.size)
        assertFalse(first.isRecycled)
    }

    @Test
    fun `smaller request reuses a larger bitmap by reconfiguring it`() {
        val pool = BitmapPool()

        val full = pool.acquire(100, 200)
        pool.release(full)
        val crop = pool.acquire(40, 30)

        assertSame(full, crop)
        assertEquals(40, crop.width)
        assertEquals(30, crop.height)
        verify { full.reconfigure(40, 30, any()) }
    }

    @Test
    fun `larger request than anything pooled allocates`() {
        val pool = BitmapPool()

        val small = pool.acquire(10, 10)
        pool.release(small)
        val large = pool.acquire(100, 100)

        assertNotSame(small, large)
        assertEquals(2, created.size)
    }

    @Test
    fun `bitmap not handed out by the pool is recycled on release`() {
        val pool = BitmapPool()
        val foreign = fakeBitmap(100, 100)

        pool.release(foreign)

        assertTrue(foreign.isRecycled)
        pool.acquire(100, 100)
        assertEquals(1, created.size)
    }

    @Test
    fun `releasing the same bitmap twice pools it only once`() {
        val pool = BitmapPool()

        val bitmap = pool.acquire(100, 100)
        pool.release(bitmap)
        pool.release(bitmap)

        assertFalse(bitmap.isRecycled)
        val a = pool.acquire(100, 100)
        val b = pool.acquire(100, 100)
        assertNotSame(a, b)
    }

    @Test
    fun `pool over capacity recycles its smallest bitmap`() {
        val pool = BitmapPool(maxPooled = 2)

        val large = pool.acquire(100, 100)
        val medium = pool.acquire(50, 50)
        val small = pool.acquire(10, 10)
        pool.release(small)
        pool.release(large)
        pool.release(medium)

        assertTrue(small.isRecycled)
        assertFalse(medium.isRecycled)
        assertFalse(large.isRecycled)
    }

    @Test
    fun `clear recycles pooled bitmaps and stops taking back outstanding ones`() {
        val pool = BitmapPool()

        val pooled = pool.acquire(100, 100)
        val outstanding = pool.acquire(100, 100)
        pool.release(pooled)
        pool.clear()

        assertTrue(pooled.isRecycled)
        assertFalse(outstanding.isRecycled)
        pool.release(outstanding)
        assertTrue(outstanding.isRecycled)
    }

    private fun fakeBitmap(width: Int, height: Int): Bitmap {
        var currentWidth = width
        var currentHeight = height
        var recycled = false
        val bitmap = mockk<Bitmap>()
        every { bitmap.width } answers { currentWidth }
        every { bitmap.height } answers { currentHeight }
        every { bitmap.allocationByteCount } returns width * height * 4
        every { bitmap.isRecycled } answers { recycled }
        every { bitmap.recycle() } answers { recycled = true }
        every { bitmap.reconfigure(any(), any(), any()) } answers {
            currentWidth = firstArg()
            currentHeight = secondArg()
        }
        return bitmap
    }
}
