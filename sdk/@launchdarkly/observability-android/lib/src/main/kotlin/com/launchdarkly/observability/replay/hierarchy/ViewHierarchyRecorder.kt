package com.launchdarkly.observability.replay.hierarchy

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.view.SurfaceView
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.view.animation.AnimationUtils
import android.webkit.WebView
import android.widget.CompoundButton
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.Space
import android.widget.Switch
import android.widget.TextView
import com.launchdarkly.observability.context.ObserveLogger
import com.launchdarkly.observability.replay.PrivacyProfile
import com.launchdarkly.observability.replay.capture.WindowEntry
import com.launchdarkly.observability.replay.hierarchy.ViewSnapshot.Bounds
import com.launchdarkly.observability.replay.hierarchy.ViewSnapshot.Content
import com.launchdarkly.observability.replay.masking.LegacyAnimationSampler
import com.launchdarkly.observability.replay.masking.MaskRules
import com.launchdarkly.observability.replay.masking.NativeMaskTarget
import com.launchdarkly.observability.replay.masking.Transform3
import com.launchdarkly.observability.replay.masking.TweenTransforms
import kotlin.math.max
import kotlin.math.min

/**
 * Copies the visible views into [ViewSnapshot]s. Main thread only.
 *
 * Masking follows the same [MaskRules] as image mode, and is settled before anything is read out of a view. A masked view
 * becomes a plain shape and nothing below it is visited, so masked content is never in the snapshot to begin with.
 */
internal class ViewHierarchyRecorder(
    private val privacyProfile: PrivacyProfile,
    private val logger: ObserveLogger,
) {
    private val rules = MaskRules(
        explicitMaskMatchers = privacyProfile.explicitMaskMatchers,
        explicitUnmaskMatchers = privacyProfile.explicitUnmaskMatchers,
        globalMaskMatchers = privacyProfile.globalMaskMatchers,
    )
    private val customDrawing = HashMap<Class<*>, Boolean>()
    private val outline = Outline()
    private val outlineRect = Rect()
    private var hasWarnedAboutCompose = false
    private val composeTexts = ComposeTextCache()

    /**
     * @param windows bottom to top.
     * @param base the window the page is as large as.
     * @param scale replay units per pixel.
     */
    fun record(windows: List<WindowEntry>, base: WindowEntry, scale: Float): List<ViewSnapshot> {
        val pass = Pass(Rasterizer(scale), base)
        val snapshots = mutableListOf<ViewSnapshot>()
        for (window in windows) {
            dimming(window, base)?.let { snapshots += it }
            val (panX, panY) = panOf(window.rootView)
            val x = window.screenLeft - base.screenLeft + panX
            val y = window.screenTop - base.screenTop + panY
            val visit = pass.visitWindow(window.rootView, x, y) ?: continue
            if (visit.coversViewport) snapshots.clear()
            snapshots += visit.snapshot
        }
        return snapshots
    }

    /** How far the window's content is moved to keep a focused field above the keyboard (`adjustPan`). */
    private fun panOf(root: View): Pair<Float, Float> {
        val location = IntArray(2)
        root.getLocationInWindow(location)
        // Where the root's own transform puts it is counted with its frame.
        val origin = FloatArray(2)
        if (!root.matrix.isIdentity) root.matrix.mapPoints(origin)
        return location[0] - root.left - origin[0] to location[1] - root.top - origin[1]
    }

    /** The shade a dialog puts over what is behind it. */
    private fun dimming(window: WindowEntry, base: WindowEntry): ViewSnapshot? {
        val params = window.layoutParams ?: return null
        if (window === base || params.flags and WindowManager.LayoutParams.FLAG_DIM_BEHIND == 0) return null
        val bounds = Bounds(0f, 0f, base.width.toFloat(), base.height.toFloat())
        val color = Color.argb((params.dimAmount.coerceIn(0f, 1f) * 255).toInt(), 0, 0, 0)
        return ViewSnapshot(System.identityHashCode(params), bounds).apply { content += Content.Shape(bounds, color) }
    }

    private class Visit(
        val snapshot: ViewSnapshot,
        /** The view hides everything drawn before it. */
        val coversViewport: Boolean,
    )

    private class Inherited(
        val mask: Boolean?,
        val isOpaque: Boolean,
        /** Where the parent's content starts on the page. */
        val x: Float,
        val y: Float,
        /** What the ancestors leave visible of the page; `null` below a transform, where it is not worked out. */
        val clip: Bounds?,
        val clipsChildren: Boolean,
    )

    /** One capture. */
    private inner class Pass(val rasterizer: Rasterizer, base: WindowEntry) {
        private val viewport = Bounds(0f, 0f, base.width.toFloat(), base.height.toFloat())
        private val tweens = TweenTransforms(AnimationUtils::currentAnimationTimeMillis, LegacyAnimationSampler::sample)
        private var remainingViews = MAXIMUM_VIEWS

        fun visitWindow(root: View, x: Float, y: Float): Visit? = visit(
            root,
            Inherited(mask = null, isOpaque = true, x = x - root.left, y = y - root.top, clip = viewport, clipsChildren = true),
        )?.also { visit ->
            val frame = visit.snapshot.frame
            visit.snapshot.frame = frame.copy(left = frame.left + x - root.left, top = frame.top + y - root.top)
        }

        fun visit(view: View, inherited: Inherited): Visit? {
            if (view.visibility != View.VISIBLE || remainingViews <= 0) return null
            val tween = tweens.sampleOf(view)
            val alpha = view.alpha * (tween?.alpha ?: 1f)
            if (alpha <= 0f || alpha < privacyProfile.minimumAlpha) return null
            if (view.width <= 0 || view.height <= 0) return null

            var transform = if (view.matrix.isIdentity) Transform3.IDENTITY else Transform3.of(view.matrix)
            if (tween != null) transform = Transform3(tween.values) * transform
            val isMoved = transform.isTranslation
            val frame = Bounds(
                left = view.left + if (isMoved) transform.values[2] else 0f,
                top = view.top + if (isMoved) transform.values[5] else 0f,
                width = view.width.toFloat(),
                height = view.height.toFloat(),
            )
            val onPage = Bounds(inherited.x + frame.left, inherited.y + frame.top, frame.width, frame.height)

            val target = NativeMaskTarget(view)
            val explicitMask = rules.resolveExplicit(target, inherited.mask)
            val isMasked = rules.shouldMask(target, explicitMask)
            val isScroller = isScroller(view)
            val clips = inherited.clipsChildren || view.clipToOutline || isScroller || clipsReactChildren(view)
            val clip = inherited.clip?.takeIf { isMoved }
            if (clip != null && !onPage.intersects(clip) && (clips || isMasked || view !is ViewGroup)) return null

            remainingViews--
            val snapshot = ViewSnapshot(System.identityHashCode(view), frame)
            if (!isMoved) snapshot.transform = transform
            snapshot.opacity = min(1f, alpha)
            if (isMasked) {
                snapshot.content += Content.Masked
                return Visit(snapshot, coversViewport = false)
            }

            describeOutline(view, snapshot)
            if (isScroller || view.scrollX != 0 || view.scrollY != 0) {
                snapshot.scroll = ViewSnapshot.Offset(view.scrollX.toFloat(), view.scrollY.toFloat())
            }
            // An image view's background is part of what is drawn for its content.
            if (view !is ImageView) describeBackground(view, snapshot)
            describeContent(view, snapshot)
            if (view.foreground != null && view !is ImageView) {
                addDrawable(view.foreground, 0f, 0f, snapshot.foreground)
            }

            val isOpaque = inherited.isOpaque && alpha >= 1f
            val coversPage = clip != null && isOpaque && onPage.contains(viewport) && clip.contains(viewport)
            var coversViewport = coversPage && isSolid(view)
            if (view is ViewGroup && !isExternal(view)) {
                snapshot.clipsToBounds = clips
                val children = Inherited(
                    mask = explicitMask,
                    isOpaque = isOpaque,
                    x = onPage.left - view.scrollX,
                    y = onPage.top - view.scrollY,
                    clip = if (clip == null || !clips) clip else clip.intersection(onPage),
                    clipsChildren = view.clipChildren,
                )
                if (visitChildren(view, children, snapshot)) coversViewport = true
            } else if (snapshot.scroll != null) {
                snapshot.clipsToBounds = true
            }
            return Visit(snapshot, coversViewport)
        }

        /** @return whether one of the children hides everything before it. */
        private fun visitChildren(parent: ViewGroup, inherited: Inherited, snapshot: ViewSnapshot): Boolean {
            if (composeHostClass?.isInstance(parent) == true) {
                visitCompose(parent, inherited, snapshot)
                return false
            }
            var coversViewport = false
            for (child in childrenInDrawingOrder(parent)) {
                val visit = visit(child, inherited) ?: continue
                if (visit.coversViewport) {
                    snapshot.children.clear()
                    coversViewport = true
                }
                snapshot.children += visit.snapshot
            }
            return coversViewport
        }

        private fun visitCompose(host: ViewGroup, inherited: Inherited, snapshot: ViewSnapshot) {
            val reader = ComposeHierarchyReader(
                rules = rules,
                minimumAlpha = privacyProfile.minimumAlpha,
                rasterizer = rasterizer,
                maximumNodes = remainingViews,
                texts = composeTexts,
                visitView = { view, mask ->
                    // Compose knows where the view is, and leaves it out if it cannot be seen.
                    visit(view, Inherited(mask, isOpaque = false, x = 0f, y = 0f, clip = null, clipsChildren = true))?.snapshot
                },
            )
            try {
                snapshot.children += reader.read(host, inherited.mask)
            } catch (e: Throwable) {
                // Compose changed in a way this cannot follow. What it shows, masks included, is then unknown.
                if (!hasWarnedAboutCompose) logger.warn("Session replay could not read a Compose layout", e)
                hasWarnedAboutCompose = true
                snapshot.children.clear()
                snapshot.content += Content.Placeholder
            }
            remainingViews -= reader.visitedNodes
        }

        // MARK: Content

        private fun describeOutline(view: View, snapshot: ViewSnapshot) {
            val elevation = view.elevation + view.translationZ
            if (!view.clipToOutline && elevation <= 0f) return
            val provider: ViewOutlineProvider = view.outlineProvider ?: return
            outline.setEmpty()
            outline.alpha = 1f
            provider.getOutline(view, outline)
            if (outline.isEmpty) return

            val radius = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) max(0f, outline.radius) else 0f
            if (view.clipToOutline && radius > 0f) snapshot.cornerRadii = FloatArray(4) { radius }
            if (elevation > 0f && outline.alpha > 0f) {
                snapshot.shadow = ViewSnapshot.Shadow(elevation, radius, outlineBounds()?.takeIf { it != snapshot.wholeBounds })
            }
        }

        private fun outlineBounds(): Bounds? {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N || !outline.getRect(outlineRect)) return null
            return with(outlineRect) { Bounds(left.toFloat(), top.toFloat(), width().toFloat(), height().toFloat()) }
        }

        private fun describeBackground(view: View, snapshot: ViewSnapshot) {
            val background = view.background ?: return
            // The view sets these when it draws, which it may not have done yet.
            if (background.bounds.width() != view.width || background.bounds.height() != view.height) {
                background.setBounds(0, 0, view.width, view.height)
            }
            addDrawable(background, 0f, 0f, snapshot.content)
        }

        private fun describeContent(view: View, snapshot: ViewSnapshot) {
            when {
                isExternal(view) -> snapshot.content += placeholder(view)
                view is TextView -> {
                    describeDrawables(view, snapshot)
                    val runs = TextViewReader.read(view)
                    if (runs.isNotEmpty()) snapshot.content += Content.Text(runs)
                }
                view is ImageView -> addDrawing(view, snapshot)
                view is ProgressBar -> {
                    if (view.isIndeterminate) snapshot.content += spinner(view) else addDrawing(view, snapshot)
                }
                view !is ViewGroup && view !is Space && drawsItself(view) -> {
                    val isBlank = rasterizer.isBlank(view.width.toFloat(), view.height.toFloat()) { canvas ->
                        canvas.translate(-view.scrollX.toFloat(), -view.scrollY.toFloat())
                        view.draw(canvas)
                    }
                    if (!isBlank) snapshot.content += placeholder(view)
                }
            }
        }

        /** Everything the view draws, for one whose looks are an image to begin with. */
        private fun addDrawing(view: View, snapshot: ViewSnapshot) {
            val bounds = Bounds(0f, 0f, view.width.toFloat(), view.height.toFloat())
            addRaster(bounds, snapshot.content, keepsText = true) { canvas ->
                canvas.translate(-view.scrollX.toFloat(), -view.scrollY.toFloat())
                view.draw(canvas)
            }
        }

        private fun describeDrawables(view: TextView, snapshot: ViewSnapshot) {
            val (left, top, right, bottom) = view.compoundDrawables
            val width = view.width - view.compoundPaddingLeft - view.compoundPaddingRight
            val height = view.height - view.compoundPaddingTop - view.compoundPaddingBottom
            fun centerX(it: Drawable) = view.compoundPaddingLeft + (width - it.bounds.width()) / 2f
            fun centerY(it: Drawable) = view.compoundPaddingTop + (height - it.bounds.height()) / 2f
            left?.let { addDrawable(it, view.paddingLeft.toFloat(), centerY(it), snapshot.content) }
            top?.let { addDrawable(it, centerX(it), view.paddingTop.toFloat(), snapshot.content) }
            right?.let {
                addDrawable(it, view.width - view.paddingRight - it.bounds.width().toFloat(), centerY(it), snapshot.content)
            }
            bottom?.let {
                addDrawable(it, centerX(it), view.height - view.paddingBottom - it.bounds.height().toFloat(), snapshot.content)
            }

            // These keep the bounds they were last drawn at.
            if (view is CompoundButton) view.buttonDrawable?.let { addDrawable(it, snapshot.content) }
            for (drawable in switchDrawables(view)) addDrawable(drawable, snapshot.content)
        }

        private fun switchDrawables(view: TextView): List<Drawable> {
            if (view is Switch) return listOfNotNull(view.trackDrawable, view.thumbDrawable)
            if (view !is CompoundButton || switchCompatClass?.isInstance(view) != true) return emptyList()
            // A material switch draws each together with another drawable, and leaves that one out of the getter.
            val getters = if (materialSwitchClass?.isInstance(view) == true) MATERIAL_SWITCH_DRAWABLES else SWITCH_DRAWABLES
            return getters.mapNotNull { name ->
                runCatching { view.javaClass.getMethod(name).invoke(view) as? Drawable }.getOrNull()
            }
        }

        private fun addDrawable(drawable: Drawable, out: MutableList<Content>) =
            addDrawable(drawable, drawable.bounds.left.toFloat(), drawable.bounds.top.toFloat(), out)

        private fun addDrawable(drawable: Drawable, x: Float, y: Float, out: MutableList<Content>) {
            val size = drawable.bounds
            if (size.isEmpty || !drawable.isVisible) return
            val bounds = Bounds(x, y, size.width().toFloat(), size.height().toFloat())
            if (drawable is ColorDrawable && drawable.colorFilter == null && !isTinted(drawable)) {
                if (Color.alpha(drawable.color) > 0) out += Content.Shape(bounds, drawable.color)
                return
            }
            addRaster(bounds, out) { canvas ->
                canvas.translate(-size.left.toFloat(), -size.top.toFloat())
                drawable.draw(canvas)
            }
        }

        /** The color a tinted drawable reports is the one before the tint, and it does not say that it has one. */
        private fun isTinted(drawable: ColorDrawable): Boolean = (drawable.callback as? View)?.let {
            (it.background === drawable && it.backgroundTintList != null) ||
                (it.foreground === drawable && it.foregroundTintList != null)
        } ?: false

        /** @param keepsText for images, where text is part of the picture. */
        private fun addRaster(
            bounds: Bounds,
            out: MutableList<Content>,
            keepsText: Boolean = false,
            draw: (Canvas) -> Unit,
        ) {
            val image = rasterizer.draw(bounds.width, bounds.height, keepsText, draw)
            out += if (image == null) Content.Shape(bounds, PLACEHOLDER_ARGB) else Content.Raster(bounds, image)
        }

        /** Drawn standing still: following the animation would send an update on every capture. */
        private fun spinner(view: ProgressBar): Content {
            val color = view.indeterminateTintList?.defaultColor ?: SPINNER_COLOR
            val width = view.width.toFloat()
            val height = view.height.toFloat()
            if (width > height * 2) return Content.Shape(Bounds(0f, 0f, width, height), PLACEHOLDER_ARGB)
            val side = min(width, height)
            return Content.Shape(
                bounds = Bounds((width - side) / 2, (height - side) / 2, side, side),
                color = Color.TRANSPARENT,
                cornerRadii = FloatArray(4) { side / 2 },
                border = ViewSnapshot.Border(max(1f, side / 10), color),
            )
        }

        private fun placeholder(view: View): Content {
            // Unreadable content thinner than this is a line, and a placeholder would only be noise.
            val minimumSide = MINIMUM_PLACEHOLDER_SIDE * view.resources.displayMetrics.density
            if (min(view.width, view.height) >= minimumSide) return Content.Placeholder
            return Content.Shape(Bounds(0f, 0f, 0f, 0f), Color.TRANSPARENT)
        }
    }

    // MARK: Views

    /** Its content is composited outside of the app's own drawing. */
    private fun isExternal(view: View) = view is SurfaceView || view is TextureView || view is WebView

    /** Whether the view, or a library's base class of it, draws something only it knows about. */
    private fun drawsItself(view: View): Boolean = !view.willNotDraw() && customDrawing.getOrPut(view.javaClass) {
        generateSequence<Class<*>>(view.javaClass) { it.superclass }
            .takeWhile { it != View::class.java }
            .any { type ->
                DRAWING_METHODS.any { runCatching { type.getDeclaredMethod(it, Canvas::class.java) }.isSuccess }
            }
    }

    private fun isScroller(view: View) =
        view is ScrollView || view is HorizontalScrollView || nestedScrollViewClass?.isInstance(view) == true

    private fun isSolid(view: View): Boolean {
        val background = view.background ?: return false
        @Suppress("DEPRECATION")
        return background.opacity == PixelFormat.OPAQUE && background.alpha == 255
    }

    private fun childrenInDrawingOrder(parent: ViewGroup): List<View> {
        val count = parent.childCount
        val children = ArrayList<View>(count)
        for (index in 0 until count) {
            val position = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) parent.getChildDrawingOrder(index) else index
            parent.getChildAt(position)?.let { children += it }
        }
        if (children.any { it.z != 0f }) children.sortBy { it.z }
        return children
    }

    /** React Native leaves clipping to each view rather than to its parent. */
    private fun clipsReactChildren(view: View): Boolean {
        if (reactOverflow == null || !reactOverflow.declaringClass.isInstance(view)) return false
        val overflow = runCatching { reactOverflow.invoke(view) as? String }.getOrNull()
        return overflow == "hidden" || overflow == "scroll"
    }

    internal companion object {
        /** Past this many views the rest of the screen is left out, which bounds the time spent on the main thread. */
        const val MAXIMUM_VIEWS = 4_000
        const val MINIMUM_PLACEHOLDER_SIDE = 4f
        const val PLACEHOLDER_ARGB = 0x29787880
        const val SPINNER_COLOR = 0xFF888888.toInt()
        val DRAWING_METHODS = listOf("onDraw", "draw", "dispatchDraw")

        /** Classes the app may not have. */
        val composeHostClass = classOrNull("androidx.compose.ui.node.RootForTest")
        val nestedScrollViewClass = classOrNull("androidx.core.widget.NestedScrollView")
        val switchCompatClass = classOrNull("androidx.appcompat.widget.SwitchCompat")
        val materialSwitchClass = classOrNull("com.google.android.material.materialswitch.MaterialSwitch")

        /** In drawing order. */
        val SWITCH_DRAWABLES = listOf("getTrackDrawable", "getThumbDrawable")
        val MATERIAL_SWITCH_DRAWABLES =
            listOf("getTrackDrawable", "getTrackDecorationDrawable", "getThumbDrawable", "getThumbIconDrawable")
        val reactOverflow = classOrNull("com.facebook.react.uimanager.ReactOverflowView")
            ?.let { runCatching { it.getMethod("getOverflow") }.getOrNull() }

        private fun classOrNull(name: String): Class<*>? = try {
            Class.forName(name)
        } catch (_: Throwable) {
            null
        }

        private val ViewSnapshot.wholeBounds: Bounds get() = Bounds(0f, 0f, frame.width, frame.height)

        private val Transform3.isTranslation: Boolean
            get() = values[0] == 1f && values[1] == 0f && values[3] == 0f && values[4] == 1f &&
                values[6] == 0f && values[7] == 0f && values[8] == 1f

        private fun Bounds.intersects(other: Bounds) =
            left < other.right && other.left < right && top < other.bottom && other.top < bottom

        private fun Bounds.contains(other: Bounds) =
            left <= other.left && top <= other.top && right >= other.right && bottom >= other.bottom

        private fun Bounds.intersection(other: Bounds): Bounds {
            val left = max(left, other.left)
            val top = max(top, other.top)
            return Bounds(left, top, max(0f, min(right, other.right) - left), max(0f, min(bottom, other.bottom) - top))
        }
    }
}
