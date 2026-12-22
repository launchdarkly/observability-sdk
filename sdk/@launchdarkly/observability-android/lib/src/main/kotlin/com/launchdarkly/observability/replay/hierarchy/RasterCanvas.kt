package com.launchdarkly.observability.replay.hierarchy

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.fonts.Font
import android.graphics.text.MeasuredText
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * Draws everything but text. Text is recorded as text, where the privacy settings apply to it, and must not get into a
 * recording as part of an image as well.
 */
internal class RasterCanvas(bitmap: Bitmap) : Canvas(bitmap) {
    /** Whether something tried to draw text. */
    var refusedText = false
        private set

    private fun refuse() {
        refusedText = true
    }

    override fun drawText(text: CharArray, index: Int, count: Int, x: Float, y: Float, paint: Paint) = refuse()
    override fun drawText(text: String, x: Float, y: Float, paint: Paint) = refuse()
    override fun drawText(text: String, start: Int, end: Int, x: Float, y: Float, paint: Paint) = refuse()
    override fun drawText(text: CharSequence, start: Int, end: Int, x: Float, y: Float, paint: Paint) = refuse()

    override fun drawTextRun(
        text: CharArray, index: Int, count: Int, contextIndex: Int, contextCount: Int,
        x: Float, y: Float, isRtl: Boolean, paint: Paint,
    ) = refuse()

    override fun drawTextRun(
        text: CharSequence, start: Int, end: Int, contextStart: Int, contextEnd: Int,
        x: Float, y: Float, isRtl: Boolean, paint: Paint,
    ) = refuse()

    @RequiresApi(Build.VERSION_CODES.Q)
    override fun drawTextRun(
        text: MeasuredText, start: Int, end: Int, contextStart: Int, contextEnd: Int,
        x: Float, y: Float, isRtl: Boolean, paint: Paint,
    ) = refuse()

    override fun drawTextOnPath(
        text: CharArray, index: Int, count: Int, path: Path, hOffset: Float, vOffset: Float, paint: Paint,
    ) = refuse()

    override fun drawTextOnPath(text: String, path: Path, hOffset: Float, vOffset: Float, paint: Paint) = refuse()

    @Deprecated("Deprecated in Java")
    override fun drawPosText(text: CharArray, index: Int, count: Int, pos: FloatArray, paint: Paint) = refuse()

    @Deprecated("Deprecated in Java")
    override fun drawPosText(text: String, pos: FloatArray, paint: Paint) = refuse()

    @RequiresApi(Build.VERSION_CODES.S)
    override fun drawGlyphs(
        glyphIds: IntArray, glyphIdOffset: Int, positions: FloatArray, positionOffset: Int, glyphCount: Int,
        font: Font, paint: Paint,
    ) = refuse()
}
