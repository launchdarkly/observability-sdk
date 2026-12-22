package com.launchdarkly.observability.replay.hierarchy

import android.graphics.Typeface
import android.os.Build
import android.text.InputType
import android.text.Layout
import android.text.Spanned
import android.text.StaticLayout
import android.text.TextPaint
import android.text.method.PasswordTransformationMethod
import android.text.style.CharacterStyle
import android.text.style.ReplacementSpan
import android.view.Gravity
import android.widget.TextView
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** Reads the text a [TextView] shows, in the lines it was laid out in. Only for views that are not masked. */
internal object TextViewReader {
    /** Shown for an unmasked password. Fixed, so it does not give away the length of the password. */
    const val SECURE_PLACEHOLDER = "••••••••"
    private const val MAXIMUM_LINES = 500
    private const val MAXIMUM_LINE_LENGTH = 1_000

    /** Stands in for the characters an ellipsis replaced. */
    private const val ELLIPSIS_FILLER = "\uFEFF"

    fun read(view: TextView): List<TextRun> {
        val paint = TextPaint(view.paint)
        paint.color = view.currentTextColor
        paint.linkColor = view.linkTextColors.defaultColor

        val showsHint = view.text.isNullOrEmpty()
        val layout = when {
            showsHint -> {
                if (view.hint.isNullOrEmpty()) return emptyList()
                paint.color = view.currentHintTextColor
                makeLayout(view.hint, paint, view)
            }
            isPassword(view) -> makeLayout(SECURE_PLACEHOLDER, paint, view)
            else -> view.layout
        } ?: return emptyList()

        val top = view.extendedPaddingTop + verticalOffset(view, layout)
        val visibleTop = view.scrollY - top
        val first = layout.getLineForVertical(max(0, visibleTop))
        val last = min(layout.getLineForVertical(visibleTop + view.height), first + MAXIMUM_LINES - 1)
        return (first..last).flatMap { line ->
            if (layout.getLineTop(line) >= visibleTop + view.height) return@flatMap emptyList()
            readLine(layout, line, paint, x = view.compoundPaddingLeft.toFloat(), y = top.toFloat())
        }
    }

    /** Whatever the field shows at the moment: a password that is being revealed is still one. */
    private fun isPassword(view: TextView): Boolean {
        if (view.transformationMethod is PasswordTransformationMethod) return true
        val variation = view.inputType and InputType.TYPE_MASK_VARIATION
        return when (view.inputType and InputType.TYPE_MASK_CLASS) {
            InputType.TYPE_CLASS_TEXT -> variation == InputType.TYPE_TEXT_VARIATION_PASSWORD ||
                variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD ||
                variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
            InputType.TYPE_CLASS_NUMBER -> variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD
            else -> false
        }
    }

    private fun makeLayout(text: CharSequence, paint: TextPaint, view: TextView): Layout? {
        val width = view.width - view.compoundPaddingLeft - view.compoundPaddingRight
        if (width <= 0) return null
        val alignment = when (Gravity.getAbsoluteGravity(view.gravity, view.layoutDirection) and
            Gravity.HORIZONTAL_GRAVITY_MASK) {
            Gravity.CENTER_HORIZONTAL -> Layout.Alignment.ALIGN_CENTER
            Gravity.RIGHT -> Layout.Alignment.ALIGN_OPPOSITE
            else -> Layout.Alignment.ALIGN_NORMAL
        }
        return StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
            .setAlignment(alignment)
            .setIncludePad(view.includeFontPadding)
            .setMaxLines(if (view.maxLines > 0) view.maxLines else Int.MAX_VALUE)
            .build()
    }

    /** As `TextView.getVerticalOffset`, which is private. */
    private fun verticalOffset(view: TextView, layout: Layout): Int {
        val space = view.height - view.extendedPaddingTop - view.extendedPaddingBottom - layout.height
        if (space <= 0) return 0
        return when (view.gravity and Gravity.VERTICAL_GRAVITY_MASK) {
            Gravity.TOP -> 0
            Gravity.BOTTOM -> space
            else -> space / 2
        }
    }

    private class Segment(val start: Int, var end: Int, val style: TextStyle, val isHidden: Boolean)

    private fun readLine(layout: Layout, line: Int, base: TextPaint, x: Float, y: Float): List<TextRun> {
        val text = layout.text
        val start = layout.getLineStart(line)
        val end = min(layout.getLineVisibleEnd(line), start + MAXIMUM_LINE_LENGTH)
        if (start >= end) return emptyList()

        val isLeftToRight = layout.getParagraphDirection(line) == Layout.DIR_LEFT_TO_RIGHT
        val width = layout.getLineMax(line) - if (isLeftToRight) layout.getParagraphLeft(line) else 0
        val left = if (isLeftToRight) layout.getLineLeft(line) else layout.getLineRight(line) - width
        val right = left + width

        val segments = segments(text, start, end, base)
        return segments.mapNotNull { segment ->
            val string = text.subSequence(segment.start, segment.end).toString().replace(ELLIPSIS_FILLER, "")
            if (segment.isHidden || string.isBlank()) return@mapNotNull null
            val from = when {
                segment.start == start -> if (isLeftToRight) left else right
                else -> layout.getPrimaryHorizontal(segment.start)
            }
            val to = when {
                segment.end == end -> if (isLeftToRight) right else left
                else -> layout.getPrimaryHorizontal(segment.end)
            }
            TextRun(
                text = string,
                x = x + min(from, to),
                baseline = y + layout.getLineBaseline(line),
                width = abs(to - from),
                style = segment.style,
            )
        }
    }

    private fun segments(text: CharSequence, start: Int, end: Int, base: TextPaint): List<Segment> {
        if (text !is Spanned) return listOf(Segment(start, end, style(base), isHidden = false))

        val segments = mutableListOf<Segment>()
        var position = start
        while (position < end) {
            val next = text.nextSpanTransition(position, end, CharacterStyle::class.java)
            val spans = text.getSpans(position, next, CharacterStyle::class.java)
            val paint = if (spans.isEmpty()) base else TextPaint(base)
            spans.forEach { it.updateDrawState(paint) }
            val style = style(paint)
            // Drawn by the span itself, in place of the text.
            val isHidden = spans.any { it is ReplacementSpan }
            val previous = segments.lastOrNull()
            if (previous != null && previous.style == style && previous.isHidden == isHidden) {
                previous.end = next
            } else {
                segments += Segment(position, next, style, isHidden)
            }
            position = next
        }
        return segments
    }

    private fun style(paint: TextPaint): TextStyle {
        val typeface: Typeface? = paint.typeface
        val weight = when {
            typeface == null -> 400
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.P -> typeface.weight
            else -> if (typeface.isBold) 700 else 400
        }
        return TextStyle(
            size = paint.textSize,
            color = paint.color,
            weight = if (paint.isFakeBoldText) max(weight, 700) else weight,
            isItalic = typeface?.isItalic == true || paint.textSkewX < 0f,
            family = family(typeface),
            isUnderlined = paint.isUnderlineText,
            isStruckThrough = paint.isStrikeThruText,
        )
    }

    private fun family(typeface: Typeface?): TextStyle.Family {
        val name = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            typeface?.systemFontFamilyName
        } else {
            null
        }
        return when {
            typeface == Typeface.MONOSPACE || name?.contains("mono") == true -> TextStyle.Family.MONOSPACE
            typeface == Typeface.SERIF || name == "serif" -> TextStyle.Family.SERIF
            else -> TextStyle.Family.SANS_SERIF
        }
    }
}
