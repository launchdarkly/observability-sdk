package com.launchdarkly.observability.replay.capture

import android.graphics.Bitmap
import android.util.Base64
import com.launchdarkly.observability.replay.ReplayOptions
import java.io.ByteArrayOutputStream

class ExportDiffManager(
    private val compression: ReplayOptions.CompressionMethod,
    private val scale: Double = 1.0,
    imageQuality: Double = 0.3,
    private val bitmapPool: BitmapPool = BitmapPool(),
    private val tileDiffManager: TileDiffManager = TileDiffManager(
        compression = compression,
        scale = scale,
        bitmapPool = bitmapPool,
    ),
) {
    private val currentImages = mutableListOf<ExportFrame.RemoveImage>()
    private val currentImagesIndex = mutableMapOf<ImageSignature, Int>()
    private val lock = Any()

    @Volatile
    private var format = ExportFrame.ExportFormat.Jpeg(quality = imageQuality.toFloat())
    private val compressedImageStream = CompressedImageStream()

    private var keyFrameId = 0

    fun setImageQuality(imageQuality: Double) {
        format = ExportFrame.ExportFormat.Jpeg(quality = imageQuality.toFloat())
    }

    fun createCaptureEvent(
        rawFrame: RawFrame,
        session: String
    ): ExportFrame? {
        synchronized(lock) {
            val tiledFrame = tileDiffManager.computeTiledFrame(rawFrame) ?: return null
            return createCaptureEventInternal(tiledFrame, session)
        }
    }

    private fun createCaptureEventInternal(tiledFrame: TiledFrame, session: String): ExportFrame? {
        try {
            val adds = mutableListOf<ExportFrame.AddImage>()
            var removes = mutableListOf<ExportFrame.RemoveImage>()

            if (tiledFrame.isKeyframe) {
                removes = currentImages.toMutableList()
                currentImages.clear()
                currentImagesIndex.clear()
                keyFrameId += 1
            }

            val signature = tiledFrame.imageSignature
            val useBacktracking =
                compression is ReplayOptions.CompressionMethod.OverlayTiles &&
                    compression.backtracking

            if (signature != null && useBacktracking) {
                val lastKeyNodeIdx = currentImagesIndex[signature]
                if (lastKeyNodeIdx != null && lastKeyNodeIdx < currentImages.size) {
                    removes = currentImages.subList(lastKeyNodeIdx + 1, currentImages.size).toMutableList()
                    currentImages.subList(lastKeyNodeIdx + 1, currentImages.size).clear()

                    val filtered = currentImagesIndex.filterValues { value -> value <= lastKeyNodeIdx }
                    currentImagesIndex.clear()
                    currentImagesIndex.putAll(filtered)
                } else {
                    for (tile in tiledFrame.tiles) {
                        val addImage =
                            tile.bitmap.asExportedImage(
                                format = format,
                                rect = tile.rect,
                                imageSignature = signature,
                                outputStream = compressedImageStream,
                            ) ?: return null
                        adds.add(addImage)
                        currentImages.add(
                            ExportFrame.RemoveImage(
                                keyFrameId = keyFrameId,
                                imageSignature = signature,
                            )
                        )
                    }
                    currentImagesIndex[signature] = currentImages.size - 1
                }
            } else {
                for (tile in tiledFrame.tiles) {
                    val imageSignature = tiledFrame.imageSignature
                    val addImage = tile.bitmap.asExportedImage(
                        format = format,
                        rect = tile.rect,
                        imageSignature = imageSignature,
                        outputStream = compressedImageStream,
                    ) ?: return null
                    adds.add(addImage)
                    if (imageSignature != null) {
                        currentImages.add(
                            ExportFrame.RemoveImage(
                                keyFrameId = keyFrameId,
                                imageSignature = imageSignature,
                            )
                        )
                    }
                }
                if (signature != null) {
                    currentImagesIndex[signature] = currentImages.size - 1
                }
            }

            if (adds.isEmpty() && removes.isEmpty()) {
                return null
            }

            return ExportFrame(
                keyFrameId = keyFrameId,
                addImages = adds,
                removeImages = removes,
                originalSize = tiledFrame.originalSize,
                scale = tiledFrame.scale,
                timestamp = tiledFrame.timestamp,
                orientation = tiledFrame.orientation,
                isKeyframe = tiledFrame.isKeyframe,
                imageSignature = tiledFrame.imageSignature,
                session = session,
            )
        } finally {
            tiledFrame.releaseBitmaps(bitmapPool)
        }
    }
}

private fun Bitmap.asExportedImage(
    format: ExportFrame.ExportFormat,
    rect: IntRect,
    imageSignature: ImageSignature?,
    outputStream: CompressedImageStream,
): ExportFrame.AddImage? {
    outputStream.reset()
    val compressionOk = when (format) {
        ExportFrame.ExportFormat.Png -> compress(Bitmap.CompressFormat.PNG, 100, outputStream)
        is ExportFrame.ExportFormat.Jpeg -> compress(
            Bitmap.CompressFormat.JPEG,
            (format.quality * 100).toInt().coerceIn(0, 100),
            outputStream
        )
        is ExportFrame.ExportFormat.Webp -> compress(
            Bitmap.CompressFormat.WEBP,
            format.quality.coerceIn(0, 100),
            outputStream
        )
    }
    if (!compressionOk) {
        return null
    }
    return ExportFrame.AddImage(
        imageBase64 = outputStream.toBase64(),
        rect = rect,
        imageSignature = imageSignature,
    )
}

/** Reused across frames so its buffer, once grown to fit a frame, is not reallocated per tile. */
private class CompressedImageStream : ByteArrayOutputStream() {
    /** The bytes written so far as base64 ASCII, encoded from the stream's own buffer rather than a copy of it. */
    fun toBase64(): ByteArray = Base64.encode(buf, 0, count, Base64.NO_WRAP)
}
