package com.launchdarkly.observability.replay.hierarchy

import android.view.View
import android.view.ViewGroup
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.DefaultCameraDistance
import androidx.compose.ui.graphics.DefaultShadowColor
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.drawscope.ContentDrawScope
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.LayoutInfo
import androidx.compose.ui.node.DrawModifierNode
import androidx.compose.ui.node.LayoutModifierNode
import androidx.compose.ui.node.PointerInputModifierNode
import androidx.compose.ui.node.RootForTest
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.toSize
import com.launchdarkly.observability.replay.hierarchy.ViewSnapshot.Bounds
import com.launchdarkly.observability.replay.hierarchy.ViewSnapshot.Content
import com.launchdarkly.observability.replay.masking.ComposeMaskTarget
import com.launchdarkly.observability.replay.masking.MaskRules
import com.launchdarkly.observability.replay.masking.Transform3
import java.util.IdentityHashMap
import kotlin.math.abs

/**
 * Reads what a Compose host shows. Only loaded where Compose is.
 *
 * Compose has no views, so this walks its layouts. Text and masking come from their semantics, the same ones image mode
 * masks by. What the layouts draw comes from running their drawing modifiers on a canvas of ours, which refuses text.
 *
 * @param visitView records a view shown by an `AndroidView`, given the resolved masking it inherits.
 */
internal class ComposeHierarchyReader(
    private val rules: MaskRules,
    private val minimumAlpha: Float,
    private val rasterizer: Rasterizer,
    private val maximumNodes: Int,
    private val texts: ComposeTextCache,
    private val visitView: (View, Boolean?) -> ViewSnapshot?,
) {
    var visitedNodes = 0
        private set

    private val semantics = IdentityHashMap<LayoutInfo, SemanticsNode>()
    private val drawScope = CanvasDrawScope()
    private lateinit var host: View
    private lateinit var root: LayoutCoordinates

    /** @throws Throwable when this version of Compose cannot be read. */
    fun read(host: ViewGroup, inheritedMask: Boolean?): List<ViewSnapshot> {
        check(ComposeInternals.isSupported) { "This version of Compose is not supported" }
        val rootNode = (host as RootForTest).semanticsOwner.unmergedRootSemanticsNode
        // What masking has always seen as the view of a Compose node.
        this.host = host.parent as? View ?: host
        root = rootNode.layoutInfo.coordinates
        if (!root.isAttached) return emptyList()

        index(rootNode)
        val page = ViewSnapshot(0, Bounds(0f, 0f, host.width.toFloat(), host.height.toFloat()))
        val clip = Rect(0f, 0f, host.width.toFloat(), host.height.toFloat())
        visit(rootNode.layoutInfo, Layer(page, root, parent = null, clip), Inherited(inheritedMask, inheritedMask, null, isPassword = false))
        return page.children
    }

    private fun index(node: SemanticsNode) {
        semantics[node.layoutInfo] = node
        node.children.forEach(::index)
    }

    /** Its bounds are only for masking pixels, and take long to work out. */
    private fun target(node: SemanticsNode) = ComposeMaskTarget(host, node, node.config, Rect.Zero)

    private class Inherited(
        val mask: Boolean?,
        /** As [mask], but only from views: what an embedded view inherits, as in image mode. */
        val viewMask: Boolean?,
        val textField: TextField?,
        /**
         * Whether it is anywhere inside a password. Only the password itself says that it is one, while an app can show what
         * was typed with texts of its own, such as a box for each digit of a code.
         */
        val isPassword: Boolean,
    )

    private class TextField(val text: TextLayoutResult, val isPassword: Boolean) {
        var isPlaced = false
    }

    /** A snapshot being filled in, and what its contents are positioned in. */
    private class Layer(
        val snapshot: ViewSnapshot,
        val coordinates: LayoutCoordinates,
        val parent: Layer?,
        /** What is visible of the root. */
        val clip: Rect,
    ) {
        /** Only there to hold its children. */
        val isPlain: Boolean
            get() = with(snapshot) {
                content.isEmpty() && foreground.isEmpty() && transform == null && scroll == null && opacity == 1f &&
                    !clipsToBounds && cornerRadii == null && shadow == null
            }
    }

    private fun visit(info: LayoutInfo, parent: Layer, inherited: Inherited) {
        if (visitedNodes >= maximumNodes || !info.isPlaced || !info.isAttached) return
        visitedNodes++

        val node = semantics[info]
        var mask = inherited.mask
        if (node != null) {
            val target = target(node)
            mask = rules.resolveExplicit(target, inherited.mask)
            if (rules.shouldMask(target, mask)) {
                parent.snapshot.children += masked(node, parent)
                return
            }
        }

        // Every size and position its modifiers give the layout, outermost first.
        val chain = (info.getModifierInfo().map { it.coordinates } + info.coordinates)
            .filterIndexed { index, item -> item.isAttached || index == 0 }
            .fold(ArrayList<LayoutCoordinates>()) { all, item -> all.apply { if (lastOrNull() !== item) add(item) } }
        if (chain.any { !it.isAttached }) return
        val outer = root.localBoundingBoxOf(chain.first(), clipBounds = false)
        if (outer.width > 0 && outer.height > 0 && !outer.overlaps(parent.clip)) return

        val children = ComposeInternals.childrenOf(info)
        val interopView = ComposeInternals.interopViewOf(info)
        val isTextField = node != null && target(node).isTextInput()
        val isPassword = inherited.isPassword || node?.config?.contains(SemanticsProperties.Password) == true
        // Of a field, the text is drawn by a layout somewhere inside.
        val fieldText = if (isTextField) ComposeTextReader.layoutOf(node!!.config) else null
        val textField = if (fieldText != null) TextField(fieldText, isPassword) else inherited.textField
        val ownText = when {
            node == null || isTextField -> null
            // Labels go as well: nothing tells them from what was typed.
            inherited.isPassword -> if (node.config.contains(SemanticsActions.GetTextLayoutResult)) emptyList() else null
            else -> texts.read(info, node.config)
        }
        val showsFieldText = textField != null && !textField.isPlaced && children.isEmpty() &&
            info.coordinates.size.isAbout(textField.text.size)

        // Drawing an embedded view would record it past its masks. A field's own drawing is its text and a blinking cursor.
        val drawings = if (interopView != null || showsFieldText) emptyList() else {
            drawings(info, hasText = ownText != null, isLeaf = children.isEmpty())
        }

        val first = begin(chain.first(), parent) ?: return
        var layer = first
        for ((index, coordinates) in chain.withIndex()) {
            if (index > 0) {
                val previous = chain[index - 1]
                val offset = previous.localPositionOf(coordinates, Offset.Zero)
                if (coordinates.isScrolledIn(previous, offset)) {
                    // Whatever is drawn already stays in place.
                    if (layer.coordinates !== previous || layer.snapshot.content.isNotEmpty()) {
                        layer = begin(previous, layer, readsLayer = false) ?: return
                    }
                    layer.snapshot.scroll = ViewSnapshot.Offset(-offset.x, -offset.y)
                    layer = Layer(layer.snapshot, coordinates, layer.parent, layer.clip)
                } else if (hasLayer(coordinates)) {
                    layer = begin(coordinates, layer) ?: return
                }
            }
            for (drawing in drawings) if (drawing.coordinates === coordinates) draw(drawing, info, layer, ownText != null)
        }

        val origin = layer.coordinates.localPositionOf(info.coordinates, Offset.Zero)
        when {
            showsFieldText -> {
                textField!!.isPlaced = true
                addText(textField, origin, layer)
            }
            !ownText.isNullOrEmpty() ->
                layer.snapshot.content += Content.Text(ownText.map { it.copy(x = it.x + origin.x, baseline = it.baseline + origin.y) })
        }
        if (interopView != null) {
            addView(interopView, info, origin, layer, if (mask == true || isPassword) true else inherited.viewMask)
        } else {
            val passedOn = Inherited(mask, inherited.viewMask, textField, isPassword)
            children.forEach { visit(it, layer, passedOn) }
        }
        simplify(first)
    }

    /** Leaves out an element that only holds one other, or none. Most Compose layouts do. */
    private fun simplify(layer: Layer) {
        val siblings = layer.parent?.snapshot?.children ?: return
        if (!layer.isPlain || layer.snapshot.children.size > 1 || siblings.lastOrNull() !== layer.snapshot) return
        siblings.removeAt(siblings.lastIndex)
        val child = layer.snapshot.children.firstOrNull() ?: return
        val offset = layer.snapshot.frame
        child.frame = child.frame.copy(left = child.frame.left + offset.left, top = child.frame.top + offset.top)
        siblings += child
    }

    // MARK: Layers

    /** @return `null` when it is too transparent to see. */
    private fun begin(coordinates: LayoutCoordinates, parent: Layer, readsLayer: Boolean = true): Layer? {
        val (frame, transform) = place(coordinates, parent.coordinates)
        val id = System.identityHashCode(coordinates)
        val snapshot = ViewSnapshot(id, frame)
        snapshot.transform = transform
        var clip = parent.clip
        if (readsLayer) {
            snapshot.opacity = ComposeInternals.explicitAlphaOf(coordinates).coerceIn(0f, 1f)
            ComposeInternals.layerBlockOf(coordinates)?.let { block ->
                val scope = LayerScope(coordinates.size.toSize(), density)
                block(scope)
                snapshot.opacity *= scope.alpha.coerceIn(0f, 1f)
                val radii = radii(scope.shape, scope.size)
                if (scope.clip) {
                    snapshot.clipsToBounds = true
                    snapshot.cornerRadii = radii
                    clip = clip.intersect(root.localBoundingBoxOf(coordinates, clipBounds = false))
                }
                if (scope.shadowElevation > 0f) {
                    snapshot.shadow = ViewSnapshot.Shadow(scope.shadowElevation, radii?.max() ?: 0f)
                }
            }
            if (snapshot.opacity <= 0f || snapshot.opacity < minimumAlpha) return null
        }
        parent.snapshot.children += snapshot
        return Layer(snapshot, coordinates, parent, clip)
    }

    private var density = Density(1f)

    private fun hasLayer(coordinates: LayoutCoordinates) =
        ComposeInternals.layerBlockOf(coordinates) != null || ComposeInternals.explicitAlphaOf(coordinates) != 1f

    /** Where [coordinates] are in [parent], as a frame and, if that is not enough, a transform. */
    private fun place(coordinates: LayoutCoordinates, parent: LayoutCoordinates): Pair<Bounds, Transform3?> {
        val origin = parent.localPositionOf(coordinates, Offset.Zero)
        val x = parent.localPositionOf(coordinates, Offset(UNIT, 0f)) - origin
        val y = parent.localPositionOf(coordinates, Offset(0f, UNIT)) - origin
        val frame = Bounds(origin.x, origin.y, coordinates.size.width.toFloat(), coordinates.size.height.toFloat())
        fun isAbout(value: Float, expected: Float) = abs(value - expected) < UNIT / 1_000
        if (isAbout(x.x, UNIT) && isAbout(x.y, 0f) && isAbout(y.x, 0f) && isAbout(y.y, UNIT)) return frame to null
        val values = floatArrayOf(x.x / UNIT, y.x / UNIT, 0f, x.y / UNIT, y.y / UNIT, 0f, 0f, 0f, 1f)
        return frame to Transform3(values)
    }

    private fun radii(shape: Shape, size: Size): FloatArray? {
        if (shape === RectangleShape) return null
        val outline = shape.createOutline(size, layoutDirection, density)
        val rounded = (outline as? Outline.Rounded)?.roundRect ?: return null
        return with(rounded) {
            floatArrayOf(topLeftCornerRadius.x, topRightCornerRadius.x, bottomRightCornerRadius.x, bottomLeftCornerRadius.x)
        }
    }

    private var layoutDirection = androidx.compose.ui.unit.LayoutDirection.Ltr

    private fun masked(node: SemanticsNode, parent: Layer): ViewSnapshot {
        val position = node.positionInRoot
        val size = node.size
        val corners = listOf(
            position, position + Offset(size.width.toFloat(), 0f),
            position + Offset(0f, size.height.toFloat()), position + Offset(size.width.toFloat(), size.height.toFloat()),
        ).map { parent.coordinates.localPositionOf(root, it) }
        val left = corners.minOf { it.x }
        val top = corners.minOf { it.y }
        val frame = Bounds(left, top, corners.maxOf { it.x } - left, corners.maxOf { it.y } - top)
        return ViewSnapshot(System.identityHashCode(node.layoutInfo.coordinates), frame).apply { content += Content.Masked }
    }

    // MARK: Contents

    private fun addText(field: TextField, origin: Offset, layer: Layer) {
        val runs = ComposeTextReader.read(field.text, field.isPassword, origin.x, origin.y)
        if (runs.isNotEmpty()) layer.snapshot.content += Content.Text(runs)
    }

    private fun addView(view: View, info: LayoutInfo, origin: Offset, layer: Layer, mask: Boolean?) {
        val snapshot = visitView(view, mask) ?: return
        val size = info.coordinates.size
        layer.snapshot.children += ViewSnapshot(
            id = System.identityHashCode(info),
            frame = Bounds(origin.x - view.left, origin.y - view.top, size.width.toFloat(), size.height.toFloat()),
        ).apply { children += snapshot }
    }

    private class Drawing(val node: DrawModifierNode, val coordinates: LayoutCoordinates)

    /**
     * The drawing modifiers that are safe to run outside of Compose's own drawing.
     *
     * An app's `drawWithContent` can keep what it is given to draw, for example to share it as a picture. Run by us it would
     * be given nothing, and keep that. So these only run where there is no content to begin with.
     */
    private fun drawings(info: LayoutInfo, hasText: Boolean, isLeaf: Boolean): List<Drawing> {
        density = info.density
        layoutDirection = info.layoutDirection
        val modifiers = ComposeInternals.modifiersOf(info)
        val innermost = modifiers.indexOfLast { it.drawsSomething() }
        return modifiers.flatMapIndexed { index, modifier ->
            val coordinates = ComposeInternals.coordinatesOf(modifier)
            val isSafe = modifier.javaClass.name in SELF_CONTAINED || (isLeaf && !hasText && index == innermost)
            when {
                coordinates == null || !isSafe -> emptyList()
                // Shows touches.
                modifier is PointerInputModifierNode -> emptyList()
                else -> modifier.drawModifiers().map { Drawing(it, coordinates) }
            }
        }
    }

    private fun Modifier.Node.drawsSomething() = this !is PointerInputModifierNode && drawModifiers().isNotEmpty()

    private fun Modifier.Node.drawModifiers(): List<DrawModifierNode> =
        listOfNotNull(this as? DrawModifierNode) + ComposeInternals.delegatesOf(this).flatMap { it.drawModifiers() }

    private fun draw(drawing: Drawing, info: LayoutInfo, layer: Layer, hasText: Boolean) {
        val size = drawing.coordinates.size.toSize()
        val result = rasterizer.drawAround(size.width, size.height) { canvas, drawContent ->
            drawScope.draw(info.density, info.layoutDirection, Canvas(canvas), size) {
                with(drawing.node) { NodeScope(this@draw, drawContent).draw() }
            }
        }
        val origin = layer.coordinates.localPositionOf(drawing.coordinates, Offset.Zero)
        val bounds = Bounds(origin.x, origin.y, size.width, size.height)
        result.under?.let { layer.snapshot.content += Content.Raster(bounds, it) }
        result.over?.let { layer.snapshot.foreground += Content.Raster(bounds, it) }
        if (result.refusedText && !hasText) layer.snapshot.content += Content.Shape(bounds, PLACEHOLDER_ARGB)
    }

    private class NodeScope(scope: DrawScope, private val onContent: () -> Unit) : ContentDrawScope, DrawScope by scope {
        override fun drawContent() = onContent()

        /** The layer is the app's, and on screen. Recording into it would replace what it shows. */
        override fun GraphicsLayer.record(size: IntSize, block: DrawScope.() -> Unit) =
            throw UnsupportedOperationException()
    }

    private class LayerScope(override val size: Size, density: Density) : GraphicsLayerScope, Density by density {
        override var scaleX = 1f
        override var scaleY = 1f
        override var alpha = 1f
        override var translationX = 0f
        override var translationY = 0f
        override var shadowElevation = 0f
        override var ambientShadowColor = DefaultShadowColor
        override var spotShadowColor = DefaultShadowColor
        override var rotationX = 0f
        override var rotationY = 0f
        override var rotationZ = 0f
        override var cameraDistance = DefaultCameraDistance
        override var transformOrigin = TransformOrigin.Center
        override var shape: Shape = RectangleShape
        override var clip = false
    }

    private companion object {
        const val UNIT = 1_000f
        const val PLACEHOLDER_ARGB = 0x29787880

        /** Draw nothing of the layout's content, or draw it and forget it. */
        val SELF_CONTAINED = setOf(
            "androidx.compose.foundation.BackgroundNode",
            "androidx.compose.foundation.BorderModifierNode",
            "androidx.compose.ui.draw.DrawBackgroundModifier",
            "androidx.compose.ui.draw.PainterNode",
        )

        /** Larger than what it is in, and moved back within it. */
        fun LayoutCoordinates.isScrolledIn(outer: LayoutCoordinates, offset: Offset) =
            offset.x <= 0f && offset.y <= 0f && size.width >= outer.size.width && size.height >= outer.size.height &&
                (size.width > outer.size.width + 1 || size.height > outer.size.height + 1)

        fun IntSize.isAbout(other: IntSize) = abs(width - other.width) <= 1 && abs(height - other.height) <= 1
    }
}
