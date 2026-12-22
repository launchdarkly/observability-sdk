package com.launchdarkly.observability.replay.capture

import android.graphics.Bitmap
import androidx.core.graphics.createBitmap
import java.util.Collections
import java.util.WeakHashMap

/**
 * Keeps a few capture-sized bitmaps alive between frames so each capture reuses their pixel memory
 * instead of allocating and recycling full-screen bitmaps every frame.
 *
 * A bitmap returned by [acquire] belongs to the caller until it is handed to [release]. Its pixels
 * are whatever an earlier capture left there, so the caller must overwrite or clear all of them.
 * Bitmaps this pool did not hand out are recycled by [release] rather than pooled.
 */
class BitmapPool(private val maxPooled: Int = 3) {
    private val pooled = ArrayList<Bitmap>(maxPooled + 1)
    private val outstanding: MutableSet<Bitmap> = Collections.newSetFromMap(WeakHashMap())

    fun acquire(width: Int, height: Int): Bitmap {
        val neededBytes = width.toLong() * height * BYTES_PER_PIXEL
        synchronized(this) {
            val index = indexOfSmallestFitting(neededBytes)
            if (index >= 0) {
                val bitmap = pooled.removeAt(index)
                if (bitmap.width != width || bitmap.height != height) {
                    bitmap.reconfigure(width, height, Bitmap.Config.ARGB_8888)
                }
                outstanding.add(bitmap)
                return bitmap
            }
        }
        val bitmap = createBitmap(width, height)
        synchronized(this) { outstanding.add(bitmap) }
        return bitmap
    }

    fun release(bitmap: Bitmap) {
        if (bitmap.isRecycled) return
        val evicted: Bitmap? = synchronized(this) {
            when {
                outstanding.remove(bitmap) -> {
                    pooled.add(bitmap)
                    if (pooled.size > maxPooled) pooled.removeAt(indexOfSmallest()) else null
                }
                pooled.any { it === bitmap } -> null
                else -> bitmap
            }
        }
        evicted?.recycle()
    }

    /** Recycles every pooled bitmap. Bitmaps still held by callers are recycled when released. */
    fun clear() {
        val toRecycle = synchronized(this) {
            outstanding.clear()
            pooled.toList().also { pooled.clear() }
        }
        toRecycle.forEach { it.recycle() }
    }

    private fun indexOfSmallestFitting(neededBytes: Long): Int {
        var best = -1
        for (i in pooled.indices) {
            val bytes = pooled[i].allocationByteCount
            if (bytes < neededBytes) continue
            if (best < 0 || bytes < pooled[best].allocationByteCount) best = i
        }
        return best
    }

    private fun indexOfSmallest(): Int {
        var smallest = 0
        for (i in 1 until pooled.size) {
            if (pooled[i].allocationByteCount < pooled[smallest].allocationByteCount) smallest = i
        }
        return smallest
    }

    private companion object {
        const val BYTES_PER_PIXEL = 4
    }
}
