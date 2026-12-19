package com.launchdarkly.observability.replay.capture

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import com.launchdarkly.observability.replay.ReplayOptions

class TileDiffManager(
    private val compression: ReplayOptions.CompressionMethod,
    private val scale: Double,
    private val tileSignatureManager: TileSignatureManager = TileSignatureManager(),
    private val bitmapPool: BitmapPool = BitmapPool(),
) {
    private var previousSignature: ImageSignature? = null
    private var incrementalSnapshots = 0
    private var frameId = 0
    private val copyPaint by lazy { Paint().apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC) } }
    private val cropSourceRect by lazy { Rect() }
    private val cropTargetRect by lazy { Rect() }

    fun computeTiledFrame(frame: RawFrame): TiledFrame? {
        val frameWidth = frame.bitmap.width
        val frameHeight = frame.bitmap.height
        val imageSignature = tileSignatureManager.compute(frame.bitmap) ?: run {
            bitmapPool.release(frame.bitmap)
            return null
        }

        frameId += 1
        val diffRect = imageSignature.diffRectangle(previousSignature) ?: run {
            bitmapPool.release(frame.bitmap)
            return null
        }
        previousSignature = imageSignature

        val isKeyframe = when (val method = compression) {
            is ReplayOptions.CompressionMethod.OverlayTiles -> {
                if (method.layers <= 0) {
                    true
                } else {
                    incrementalSnapshots = (incrementalSnapshots + 1) % method.layers
                    if (incrementalSnapshots == 0) {
                        true
                    } else {
                        val needWholeScreen =
                            diffRect.width >= frameWidth && diffRect.height >= frameHeight
                        if (needWholeScreen) incrementalSnapshots = 0
                        needWholeScreen
                    }
                }
            }

            is ReplayOptions.CompressionMethod.ScreenImage -> true
        }

        val finalRect: IntRect
        val finalBitmap: Bitmap
        if (isKeyframe) {
            finalBitmap = frame.bitmap
            finalRect = IntRect(
                left = 0,
                top = 0,
                width = frameWidth,
                height = frameHeight,
            )
        } else {
            val croppedWidth = minOf(frameWidth - diffRect.left, diffRect.width)
            val croppedHeight = minOf(frameHeight - diffRect.top, diffRect.height)
            if (croppedWidth <= 0 || croppedHeight <= 0) {
                bitmapPool.release(frame.bitmap)
                return null
            }
            finalRect = IntRect(
                left = diffRect.left,
                top = diffRect.top,
                width = croppedWidth,
                height = croppedHeight,
            )
            finalBitmap = try {
                crop(frame.bitmap, finalRect)
            } catch (_: Throwable) {
                return null
            } finally {
                bitmapPool.release(frame.bitmap)
            }
        }

        val imageSignatureForTransfer = when (compression) {
            is ReplayOptions.CompressionMethod.OverlayTiles -> imageSignature
            is ReplayOptions.CompressionMethod.ScreenImage -> null
        }

        return TiledFrame(
            id = frameId,
            tiles = listOf(TiledFrame.Tile(bitmap = finalBitmap, rect = finalRect)),
            scale = scale,
            originalSize = IntSize(width = frameWidth, height = frameHeight),
            timestamp = frame.timestamp,
            orientation = frame.orientation,
            isKeyframe = isKeyframe,
            imageSignature = imageSignatureForTransfer,
        )
    }

    private fun crop(source: Bitmap, rect: IntRect): Bitmap {
        val cropped = bitmapPool.acquire(rect.width, rect.height)
        cropSourceRect.set(rect.left, rect.top, rect.left + rect.width, rect.top + rect.height)
        cropTargetRect.set(0, 0, rect.width, rect.height)
        try {
            Canvas(cropped).drawBitmap(source, cropSourceRect, cropTargetRect, copyPaint)
        } catch (t: Throwable) {
            bitmapPool.release(cropped)
            throw t
        }
        return cropped
    }
}
