package com.launchdarkly.observability.replay.masking

import android.graphics.Matrix
import android.graphics.RectF
import android.view.View
import android.view.animation.Animation
import android.view.animation.AnimationSet
import android.view.animation.Transformation
import java.lang.reflect.Method
import java.util.IdentityHashMap

/**
 * One frame of a legacy view [Animation] (a "tween": `View.startAnimation`, or
 * `FragmentTransaction.setCustomAnimations` with `res/anim` resources, which is how
 * react-native-screens animates on Android).
 *
 * @param values the tween's 3x3 matrix in [Matrix.getValues] order.
 * @param alpha the tween's alpha, applied on top of the view's own.
 */
internal class TweenSample(val values: FloatArray, val alpha: Float)

/**
 * Running tweens seen during one [MaskCollector.collectMasks] traversal, and the geometry they
 * produce.
 *
 * A tween is applied only while drawing: it transforms the pixels without touching the view's
 * geometry, so `getLocationInWindow`, `transformMatrixToGlobal` and Compose's `boundsInWindow`
 * keep describing where the content will end up, not where it is drawn. Views under a running
 * tween are therefore positioned by [toRoot], which rebuilds the transform the way the renderer
 * applies it.
 *
 * @param frameTimeMs the animation time of the frame being sampled; read once, on first use.
 * @param sampler samples a view's tween at a given time without disturbing the running animation.
 */
class TweenTransforms internal constructor(
    frameTimeMs: () -> Long,
    private val sampler: (View, Long) -> TweenSample?,
) {
    private val frameTime by lazy(LazyThreadSafetyMode.NONE, frameTimeMs)
    private val samples = IdentityHashMap<View, TweenSample?>()
    private val composeCorrections = IdentityHashMap<View, Transform3?>()

    /** How many views on the current traversal path, the current one included, are tweening. */
    internal var activeDepth = 0

    /** `true` while the traversal is inside a tweening subtree. */
    internal val isActive: Boolean get() = activeDepth > 0

    /** The tween [view] is drawn with this frame, or `null` when it has none. */
    internal fun sampleOf(view: View): TweenSample? {
        if (view.animation == null) return null
        if (samples.containsKey(view)) return samples[view]
        return runCatching { sampler(view, frameTime) }.getOrNull().also { samples[view] = it }
    }

    /**
     * Maps [view]'s local coordinates into window coordinates, in the renderer's order: position
     * in the parent less the parent's scroll, then the view's tween, then its own property
     * transform (`translationX`, `scaleX`, `rotation`, …). The root is placed at its location in
     * the window, which carries the window's `adjustPan` shift, the same space as
     * `getLocationInWindow`.
     *
     * @param includeTweens `false` reproduces the framework's tween-blind geometry.
     */
    internal fun toRoot(view: View, includeTweens: Boolean = true): Transform3 {
        val chain = ArrayList<View>()
        var current: View? = view
        while (current != null) {
            chain += current
            current = current.parent as? View
        }

        val rootInWindow = IntArray(2)
        chain.last().getLocationInWindow(rootInWindow)
        var transform = Transform3.translate(rootInWindow[0].toFloat(), rootInWindow[1].toFloat())
        for (i in chain.size - 2 downTo 0) {
            val child = chain[i]
            val parent = chain[i + 1]
            transform *= Transform3.translate(
                (child.left - parent.scrollX).toFloat(),
                (child.top - parent.scrollY).toFloat(),
            )
            if (includeTweens) {
                sampleOf(child)?.let { transform *= Transform3(it.values) }
            }
            val own = child.matrix
            if (!own.isIdentity) transform *= Transform3.of(own)
        }
        return transform
    }

    /** Product of the tween alphas from [view] up to its root. */
    internal fun alphaOf(view: View): Float {
        var alpha = 1f
        var current: View? = view
        while (current != null) {
            sampleOf(current)?.let { alpha *= it.alpha }
            current = current.parent as? View
        }
        return alpha
    }

    /**
     * Moves window coordinates Compose reported for content hosted in [host] to where that
     * content is drawn: back to [host]'s local space with the tween-blind transform, then out
     * through the tweened one. `null` when the tween-blind transform can't be inverted.
     */
    internal fun composeCorrection(host: View): Transform3? {
        if (composeCorrections.containsKey(host)) return composeCorrections[host]
        val correction = toRoot(host, includeTweens = false).inverse()?.let { toRoot(host) * it }
        composeCorrections[host] = correction
        return correction
    }

    internal companion object {
        /** Tracks nothing; for contexts built outside a traversal. */
        fun none() = TweenTransforms({ 0L }, { _, _ -> null })
    }
}

/**
 * Samples a view's tween for a frame on a copy of the running [Animation], so the copy can be
 * advanced freely: advancing the app's own instance from inside a draw pass would move its clock
 * and could fire its end listener, which react-native-screens uses to remove views.
 */
internal object LegacyAnimationSampler {
    private val cloneMethod: Method? by lazy {
        runCatching {
            Animation::class.java.getDeclaredMethod("clone").apply { isAccessible = true }
        }.getOrNull()
    }

    /** The tween [view] is drawn with at [frameTimeMs], or `null` when it has none or can't be sampled. */
    fun sample(view: View, frameTimeMs: Long): TweenSample? = runCatching {
        val animation = view.animation ?: return null
        val copy = cloneMethod?.invoke(animation) as? Animation ?: return null
        silence(copy)
        if (!copy.isInitialized) {
            val parent = view.parent as? View
            copy.initialize(view.width, view.height, parent?.width ?: view.width, parent?.height ?: view.height)
        }

        val transformation = Transformation()
        copy.getTransformation(frameTimeMs, transformation)
        val values = FloatArray(9)
        transformation.matrix.getValues(values)
        if (Transform3(values).isIdentity && transformation.alpha >= 1f) return null
        TweenSample(values, transformation.alpha)
    }.getOrNull()

    /** Clones share their originals' listeners; clear them so sampling never fires the app's. */
    private fun silence(animation: Animation) {
        animation.setAnimationListener(null)
        (animation as? AnimationSet)?.animations?.forEach(::silence)
    }
}

/**
 * A 3x3 projective transform in [Matrix.getValues] order, composed in plain Kotlin so the
 * geometry doesn't depend on `android.graphics.Matrix` beyond reading a view's own matrix.
 */
internal class Transform3(private val v: FloatArray) {
    /** In [Matrix.getValues] order. */
    val values: FloatArray get() = v

    /** `this` followed, in local space, by [other]; the same as `Matrix.preConcat`. */
    operator fun times(other: Transform3): Transform3 {
        val o = other.v
        val r = FloatArray(9)
        for (row in 0 until 3) {
            for (col in 0 until 3) {
                r[row * 3 + col] = v[row * 3] * o[col] + v[row * 3 + 1] * o[3 + col] + v[row * 3 + 2] * o[6 + col]
            }
        }
        return Transform3(r)
    }

    val isIdentity: Boolean
        get() = v.indices.all { v[it] == IDENTITY_VALUES[it] }

    /** `true` when axis-aligned rectangles stay axis-aligned: no rotation, skew or perspective. */
    val keepsRectsAligned: Boolean
        get() = v[1] == 0f && v[3] == 0f && v[6] == 0f && v[7] == 0f

    /** Maps the corners of a `width` x `height` rectangle at the origin, clockwise from top-left. */
    fun mapCorners(width: Float, height: Float): FloatArray =
        mapPoints(floatArrayOf(0f, 0f, width, 0f, width, height, 0f, height))

    /** Maps interleaved x/y [points] into a new array. */
    fun mapPoints(points: FloatArray): FloatArray {
        val out = FloatArray(points.size)
        for (i in points.indices step 2) {
            val x = points[i]
            val y = points[i + 1]
            val w = v[6] * x + v[7] * y + v[8]
            out[i] = (v[0] * x + v[1] * y + v[2]) / w
            out[i + 1] = (v[3] * x + v[4] * y + v[5]) / w
        }
        return out
    }

    fun inverse(): Transform3? {
        val a = v[0]; val b = v[1]; val c = v[2]
        val d = v[3]; val e = v[4]; val f = v[5]
        val g = v[6]; val h = v[7]; val i = v[8]
        val det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
        if (det == 0f) return null
        val s = 1f / det
        return Transform3(
            floatArrayOf(
                (e * i - f * h) * s, (c * h - b * i) * s, (b * f - c * e) * s,
                (f * g - d * i) * s, (a * i - c * g) * s, (c * d - a * f) * s,
                (d * h - e * g) * s, (b * g - a * h) * s, (a * e - b * d) * s,
            )
        )
    }

    companion object {
        private val IDENTITY_VALUES = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)

        val IDENTITY = Transform3(IDENTITY_VALUES)

        fun translate(dx: Float, dy: Float) = Transform3(floatArrayOf(1f, 0f, dx, 0f, 1f, dy, 0f, 0f, 1f))

        fun of(matrix: Matrix) = Transform3(FloatArray(9).also(matrix::getValues))
    }
}

/** Axis-aligned bounds of interleaved x/y [points]. */
internal fun boundsOf(points: FloatArray): RectF {
    var left = Float.POSITIVE_INFINITY
    var top = Float.POSITIVE_INFINITY
    var right = Float.NEGATIVE_INFINITY
    var bottom = Float.NEGATIVE_INFINITY
    for (i in points.indices step 2) {
        left = minOf(left, points[i])
        right = maxOf(right, points[i])
        top = minOf(top, points[i + 1])
        bottom = maxOf(bottom, points[i + 1])
    }
    return RectF().also {
        it.left = left
        it.top = top
        it.right = right
        it.bottom = bottom
    }
}
