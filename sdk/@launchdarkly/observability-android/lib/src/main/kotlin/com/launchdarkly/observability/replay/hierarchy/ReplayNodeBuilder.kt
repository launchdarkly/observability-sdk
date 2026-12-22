package com.launchdarkly.observability.replay.hierarchy

import com.launchdarkly.observability.replay.exporter.RRWebEventGenerator.Companion.RRWEB_DOCUMENT_PADDING
import com.launchdarkly.observability.replay.hierarchy.RasterImageEncoder.Result
import com.launchdarkly.observability.replay.hierarchy.ViewSnapshot.Bounds
import com.launchdarkly.observability.replay.hierarchy.ViewSnapshot.Content
import com.launchdarkly.observability.replay.masking.Transform3
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.round

/**
 * Turns captured views into page elements. Runs off the main thread.
 *
 * @param encode finds out how to send what was drawn.
 */
internal class ReplayNodeBuilder(private val encode: (RasterImage) -> Result) {
    /**
     * @param windows bottom to top, positioned in the page.
     * @param scale replay units per pixel.
     */
    fun makePage(windows: List<ViewSnapshot>, width: Int, height: Int, scale: Float): ReplayNode {
        // Touches are recorded this far in from the corner of the page, so the screen has to be as well.
        val style = Style(1f)
            .add("position", "absolute")
            .frame(Bounds(PADDING, PADDING, width.toFloat(), height.toFloat()))
            .add("overflow", "hidden")
            .add("background-color", "#000")
        return ReplayNode(
            key = ReplayNode.Key(view = 0, part = PART_VIEW),
            tag = ReplayNode.Tag.DIV,
            attributes = mapOf("style" to style.text),
            children = windows.map { Page(scale).makeNode(it) },
        )
    }

    private inner class Page(private val scale: Float) {
        fun makeNode(view: ViewSnapshot): ReplayNode {
            val content = resolve(view.content, view.frame)
            // A background is the view's own; anything after it is an element inside.
            val background = (content.firstOrNull() as? Content.Shape)?.takeIf { it.bounds.covers(view.frame) }
            val isMasked = content.firstOrNull() == Content.Masked
            val isPlaceholder = content.firstOrNull() == Content.Placeholder

            val style = Style(scale).add("position", "absolute").frame(view.frame)
            view.transform?.let { style.add("transform", css(it)).add("transform-origin", "0 0") }
            if (view.opacity < 1f) style.add("opacity", css(view.opacity))
            if (view.clipsToBounds) style.add("overflow", "hidden")
            when {
                isMasked -> style.add("background-color", MASK_COLOR)
                isPlaceholder -> style.add("background-color", PLACEHOLDER_COLOR).add("border-radius", "4px")
                background != null -> style.fill(background, fallbackRadii = view.cornerRadii)
                else -> style.corners(view.cornerRadii)
            }
            val shadow = view.shadow
            if (shadow != null && shadow.bounds == null) {
                if (background == null && view.cornerRadii == null) style.corners(shadow.radii)
                style.add("box-shadow", css(shadow))
            }

            val inside = if (background != null || isMasked || isPlaceholder) content.drop(1) else content
            val insetShadow = shadow?.bounds?.let { bounds ->
                val shape = Style(scale).add("position", "absolute").frame(bounds).corners(shadow.radii)
                val key = ReplayNode.Key(view.id, PART_SHADOW)
                ReplayNode(key, ReplayNode.Tag.DIV, mapOf("style" to shape.add("box-shadow", css(shadow)).text))
            }
            var children = listOfNotNull(insetShadow) + inside.mapIndexed { index, item -> makeNode(item, view, PART_CONTENT + index) } +
                view.children.map(::makeNode)
            view.scroll?.let { scroll ->
                // Moving one wrapper makes a scroll a single change, instead of one for every child.
                val offset = "translate(${css(-scroll.x * scale)}px,${css(-scroll.y * scale)}px)"
                children = listOf(
                    ReplayNode(
                        key = ReplayNode.Key(view.id, PART_SCROLLED),
                        tag = ReplayNode.Tag.DIV,
                        attributes = mapOf("style" to "position:absolute;left:0;top:0;transform:$offset;"),
                        children = children,
                    )
                )
            }
            children = children + resolve(view.foreground, view.frame)
                .mapIndexed { index, item -> makeNode(item, view, PART_FOREGROUND + index) }
            return ReplayNode(
                key = ReplayNode.Key(view.id, PART_VIEW),
                tag = ReplayNode.Tag.DIV,
                attributes = mapOf("style" to style.text),
                children = children,
            )
        }

        /** Replaces rasters that turn out to be plain shapes, and drops the ones with nothing in them. */
        private fun resolve(content: List<Content>, frame: Bounds): List<Content> = content.mapNotNull { item ->
            if (item !is Content.Raster) return@mapNotNull item
            when (val result = encode(item.image)) {
                Result.Empty -> null
                Result.Unavailable -> Content.Shape(item.bounds, PLACEHOLDER_ARGB)
                is Result.Image -> ResolvedImage(item.place(result.area), result.image)
                is Result.Shape -> {
                    val unit = item.bounds.width / item.image.width
                    val fit = result.fit
                    Content.Shape(
                        bounds = item.place(result.area, fit.insets),
                        color = fit.fill,
                        cornerRadii = FloatArray(4) { fit.cornerRadii[it] * unit }.takeIf { radii -> radii.any { it > 0 } },
                        border = if (fit.borderWidth == 0) null else {
                            ViewSnapshot.Border(fit.borderWidth * unit, fit.borderColor)
                        },
                    )
                }
            }
        }

        private fun Content.Raster.place(
            area: RasterImageEncoder.Area,
            insets: List<Float> = listOf(0f, 0f, 0f, 0f),
        ): Bounds {
            val x = bounds.width / image.width
            val y = bounds.height / image.height
            val (left, top, right, bottom) = insets
            return Bounds(
                left = bounds.left + (area.left + left) * x,
                top = bounds.top + (area.top + top) * y,
                width = max(0f, area.width - left - right) * x,
                height = max(0f, area.height - top - bottom) * y,
            )
        }

        private fun makeNode(content: Content, view: ViewSnapshot, part: Int): ReplayNode {
            val key = ReplayNode.Key(view.id, part)
            fun box(bounds: Bounds) = Style(scale).add("position", "absolute").frame(bounds)
            return when (content) {
                is Content.Text -> makeText(content, view, key)
                is Content.Shape -> ReplayNode(
                    key,
                    ReplayNode.Tag.DIV,
                    mapOf("style" to box(content.bounds).fill(content).text),
                )
                is ResolvedImage -> ReplayNode(
                    key,
                    ReplayNode.Tag.IMG,
                    mapOf("style" to box(content.bounds).text),
                    image = content.image,
                )
                Content.Masked, Content.Placeholder, is Content.Raster -> {
                    val color = if (content == Content.Masked) MASK_COLOR else PLACEHOLDER_COLOR
                    val bounds = Bounds(0f, 0f, view.frame.width, view.frame.height)
                    ReplayNode(key, ReplayNode.Tag.DIV, mapOf("style" to box(bounds).add("background-color", color).text))
                }
            }
        }

        /** SVG text, because `textLength` fits a run to its width on the device whichever font the viewer has. */
        private fun makeText(content: Content.Text, view: ViewSnapshot, key: ReplayNode.Key): ReplayNode {
            val runs = content.runs.mapIndexed { index, run ->
                val style = Style(scale)
                    .add("font-family", family(run.style.family))
                    .length("font-size", run.style.size)
                    .add("font-weight", run.style.weight.toString())
                if (run.style.isItalic) style.add("font-style", "italic")
                val decorations = listOfNotNull(
                    "underline".takeIf { run.style.isUnderlined },
                    "line-through".takeIf { run.style.isStruckThrough },
                )
                if (decorations.isNotEmpty()) style.add("text-decoration", decorations.joinToString(" "))
                style.add("fill", css(run.style.color)).add("white-space", "pre")

                val attributes = linkedMapOf(
                    "x" to css(run.x * scale),
                    "y" to css(run.baseline * scale),
                    "style" to style.text,
                )
                if (run.width > 0f) {
                    attributes["textLength"] = css(run.width * scale)
                    attributes["lengthAdjust"] = "spacingAndGlyphs"
                }
                ReplayNode(ReplayNode.Key(view.id, index), ReplayNode.Tag.TEXT, attributes, text = run.text)
            }
            return ReplayNode(
                key = key,
                tag = ReplayNode.Tag.SVG,
                attributes = mapOf(
                    "width" to css(max(1f, view.frame.width * scale)),
                    "height" to css(max(1f, view.frame.height * scale)),
                    "style" to "position:absolute;left:0;top:0;overflow:visible;",
                ),
                children = runs,
            )
        }

        private val ViewSnapshot.Shadow.radii get() = FloatArray(4) { cornerRadius }

        private fun css(shadow: ViewSnapshot.Shadow): String {
            val size = shadow.elevation * scale
            return "0 ${css(size / 2)}px ${css(size)}px rgba(0,0,0,0.25)"
        }

        private fun css(transform: Transform3): String {
            val v = transform.values
            fun precise(value: Float) = number(value, 10_000f)
            if (v[6] != 0f || v[7] != 0f) {
                val (x, y) = listOf(v[6], v[7]).map { number(it / scale, 10_000_000f) }
                return "matrix3d(${precise(v[0])},${precise(v[3])},0,$x,${precise(v[1])},${precise(v[4])},0,$y," +
                    "0,0,1,0,${css(v[2] * scale)},${css(v[5] * scale)},0,${precise(v[8])})"
            }
            return "matrix(${precise(v[0])},${precise(v[3])},${precise(v[1])},${precise(v[4])}," +
                "${css(v[2] * scale)},${css(v[5] * scale)})"
        }
    }

    private class ResolvedImage(val bounds: Bounds, val image: EncodedImage) : Content

    /** @param scale applied to every length. */
    private class Style(private val scale: Float) {
        private val builder = StringBuilder()
        val text: String get() = builder.toString()

        fun add(name: String, value: String) = apply { builder.append(name).append(':').append(value).append(';') }

        fun length(name: String, value: Float) = add(name, "${css(value * scale)}px")

        fun frame(bounds: Bounds) = apply {
            length("left", bounds.left)
            length("top", bounds.top)
            length("width", bounds.width)
            length("height", bounds.height)
        }

        fun corners(radii: FloatArray?) = apply {
            if (radii == null || radii.none { it > 0f }) return@apply
            val values = radii.map { "${css(it * scale)}px" }
            add("border-radius", if (values.toSet().size == 1) values[0] else values.joinToString(" "))
        }

        fun fill(shape: Content.Shape, fallbackRadii: FloatArray? = null) = apply {
            corners(shape.cornerRadii ?: fallbackRadii)
            if (shape.color ushr 24 != 0) add("background-color", css(shape.color))
            shape.border?.let {
                // An outline, because a CSS border would move the children.
                add("outline", "${css(it.width * scale)}px solid ${css(it.color)}")
                length("outline-offset", -it.width)
            }
        }
    }

    private companion object {
        const val PART_VIEW = 0
        const val PART_SCROLLED = 1
        const val PART_SHADOW = 2
        const val PART_CONTENT = 100
        const val PART_FOREGROUND = 10_000
        const val PADDING = RRWEB_DOCUMENT_PADDING.toFloat()

        /** The gray image mode masks with. */
        const val MASK_COLOR = "#808080"
        const val PLACEHOLDER_ARGB = 0x29787880
        val PLACEHOLDER_COLOR = css(PLACEHOLDER_ARGB)

        fun family(family: TextStyle.Family) = when (family) {
            TextStyle.Family.SANS_SERIF -> "Roboto,'Helvetica Neue',Helvetica,Arial,sans-serif"
            TextStyle.Family.SERIF -> "'Noto Serif',Georgia,serif"
            TextStyle.Family.MONOSPACE -> "'Droid Sans Mono',Menlo,Consolas,monospace"
        }

        /** Half a pixel off is still the whole view. */
        fun Bounds.covers(frame: Bounds) = abs(left) < 0.5f && abs(top) < 0.5f &&
            abs(width - frame.width) < 2f && abs(height - frame.height) < 2f

        fun css(color: Int): String {
            val alpha = color ushr 24
            if (alpha == 0xff) return "#" + (color and 0xffffff).toString(16).padStart(6, '0')
            val (red, green, blue) = listOf(16, 8, 0).map { color ushr it and 0xff }
            return "rgba($red,$green,$blue,${css(alpha / 255f)})"
        }

        /** Two decimals are finer than a pixel, and keep rounding noise from looking like a change. */
        fun css(value: Float): String = number(value, 100f)

        fun number(value: Float, precision: Float): String {
            if (value.isNaN() || value.isInfinite()) return "0"
            val scaled = round(value.toDouble() * precision)
            if (scaled % precision == 0.0) return (scaled / precision).toLong().toString()
            return (scaled / precision).toString()
        }
    }
}
