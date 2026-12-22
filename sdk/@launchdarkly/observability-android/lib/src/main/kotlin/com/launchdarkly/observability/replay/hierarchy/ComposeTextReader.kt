package com.launchdarkly.observability.replay.hierarchy

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.isSpecified
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsConfiguration
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.isSpecified
import androidx.compose.ui.unit.sp
import kotlin.math.abs
import kotlin.math.min

/** Reads the text a Compose layout shows, in the lines it was laid out in. Only for layouts that are not masked. */
internal object ComposeTextReader {
    private const val MAXIMUM_LINES = 500
    private const val MAXIMUM_LINE_LENGTH = 1_000

    /** Stands in for inline content, which is drawn separately. */
    private const val INLINE_CONTENT = '\uFFFD'
    private val DEFAULT_FONT_SIZE = 14.sp

    fun layoutOf(config: SemanticsConfiguration): TextLayoutResult? {
        val results = mutableListOf<TextLayoutResult>()
        config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(results)
        return results.firstOrNull()
    }

    /**
     * @param x where the text is laid out.
     * @param y where the text is laid out.
     */
    fun read(layout: TextLayoutResult, config: SemanticsConfiguration, x: Float, y: Float): List<TextRun> {
        if (config.contains(SemanticsProperties.Password)) return readPassword(layout, x, y)
        return (0 until min(layout.lineCount, MAXIMUM_LINES)).flatMap { readLine(layout, it, x, y) }
    }

    /** Whether it is being revealed or not, and without giving away its length. */
    private fun readPassword(layout: TextLayoutResult, x: Float, y: Float): List<TextRun> {
        if (layout.layoutInput.text.isEmpty()) return emptyList()
        val style = style(layout, layout.layoutInput.style.toSpanStyle())
        return listOf(TextRun(TextViewReader.SECURE_PLACEHOLDER, x, y + layout.getLineBaseline(0), width = 0f, style))
    }

    private fun readLine(layout: TextLayoutResult, line: Int, x: Float, y: Float): List<TextRun> {
        val text = layout.layoutInput.text
        val start = layout.getLineStart(line)
        val end = min(layout.getLineEnd(line, visibleEnd = true), min(start + MAXIMUM_LINE_LENGTH, text.length))
        if (start >= end) return emptyList()

        val spans = text.spanStyles.filter { it.start < end && it.end > start }
        val boundaries = sortedSetOf(start, end)
        for (span in spans) {
            if (span.start > start) boundaries += span.start
            if (span.end < end) boundaries += span.end
        }
        for (index in start until end) {
            if (text[index] == INLINE_CONTENT) boundaries += listOf(index, index + 1).filter { it <= end }
        }

        val base = layout.layoutInput.style.toSpanStyle()
        val isEllipsized = layout.isLineEllipsized(line)
        return boundaries.zipWithNext().mapNotNull { (from, to) ->
            var string = text.text.substring(from, to)
            if (string.isBlank() || string[0] == INLINE_CONTENT) return@mapNotNull null
            if (to == end && isEllipsized) string += "…"
            val style = spans.filter { it.start < to && it.end > from }.fold(base) { style, span -> style.merge(span.item) }

            val isLeftToRight = layout.getParagraphDirection(from).ordinal == 0
            val (lineStart, lineEnd) = layout.getLineLeft(line) to layout.getLineRight(line)
            val first = when {
                from == start -> if (isLeftToRight) lineStart else lineEnd
                else -> layout.getHorizontalPosition(from, usePrimaryDirection = true)
            }
            val last = when {
                to == end -> if (isLeftToRight) lineEnd else lineStart
                else -> layout.getHorizontalPosition(to, usePrimaryDirection = true)
            }
            TextRun(
                text = string,
                x = x + min(first, last),
                baseline = y + layout.getLineBaseline(line),
                width = abs(last - first),
                style = style(layout, style),
            )
        }
    }

    private fun style(layout: TextLayoutResult, style: SpanStyle): TextStyle {
        val density = layout.layoutInput.density
        fun pixels(size: TextUnit, parent: Float): Float = when {
            size.isSp -> with(density) { size.toPx() }
            size.isEm -> size.value * parent
            else -> parent
        }

        val default = with(density) { DEFAULT_FONT_SIZE.toPx() }
        val color = if (style.color.isSpecified) style.color else Color.Black
        return TextStyle(
            size = pixels(style.fontSize, parent = pixels(layout.layoutInput.style.fontSize, default)),
            color = color.toArgb(),
            weight = (style.fontWeight ?: FontWeight.Normal).weight,
            isItalic = style.fontStyle == FontStyle.Italic,
            family = when (style.fontFamily) {
                FontFamily.Monospace -> TextStyle.Family.MONOSPACE
                FontFamily.Serif -> TextStyle.Family.SERIF
                else -> TextStyle.Family.SANS_SERIF
            },
            isUnderlined = style.textDecoration?.contains(TextDecoration.Underline) == true,
            isStruckThrough = style.textDecoration?.contains(TextDecoration.LineThrough) == true,
        )
    }
}
