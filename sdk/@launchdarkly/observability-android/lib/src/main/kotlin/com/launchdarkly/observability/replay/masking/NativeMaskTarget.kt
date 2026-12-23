package com.launchdarkly.observability.replay.masking

import android.view.View
import android.widget.EditText
import android.widget.TextView
import android.text.method.PasswordTransformationMethod
import kotlin.text.lowercase
import com.launchdarkly.observability.R
import android.graphics.RectF
import android.os.Build

/**
 *   Native view target
 */
data class NativeMaskTarget(
    override val view: View,
) : MaskTarget {

    override fun isTextInput(): Boolean {
        return view is EditText
    }

    override fun isText(): Boolean {
        return view is TextView
    }

    override fun isSensitive(sensitiveKeywords: List<String>): Boolean {
        if (view is TextView) {
            // Treat password fields as sensitive (analogous to Compose SemanticsProperties.Password)
            if (view.transformationMethod is PasswordTransformationMethod) {
                return true
            }

            // Check actual displayed text
            val lowerText = view.text?.toString()?.lowercase()
            if (!lowerText.isNullOrEmpty() && sensitiveKeywords.any { keyword -> lowerText.contains(keyword) }) {
                return true
            }

            // Check hint text, which often contains labels like "email", "password", etc.
            val lowerHint = view.hint?.toString()?.lowercase()
            if (!lowerHint.isNullOrEmpty() && sensitiveKeywords.any { keyword -> lowerHint.contains(keyword) }) {
                return true
            }
        }

        // Fallback to contentDescription check
        val lowerDesc = view.contentDescription?.toString()?.lowercase()
        return !lowerDesc.isNullOrEmpty() && sensitiveKeywords.any { keyword -> lowerDesc.contains(keyword) }
    }

    override fun hasId(ids: Set<String>): Boolean = view.getTag(R.id.ld_id_tag) in ids

    override fun mask(context: MaskContext): Mask? {
        if (view.width <= 0 || view.height <= 0) {
            return null
        }

        if (context.tweens.isActive) {
            val points = context.tweens.toRoot(view).mapCorners(view.width.toFloat(), view.height.toFloat())
            return Mask(boundsOf(points), view.id, points)
        }

        val points = points(context)
        val location = IntArray(2)
        view.getLocationInWindow(location)
        val left = location[0].toFloat()
        val top = location[1].toFloat()

        val rect = RectF(left, top, left + view.width, top + view.height)
        return Mask(rect, view.id, points)
    }

    override fun hasLDMask(): Boolean {
        return view.getTag(R.id.ld_mask_tag) == true
    }

    override fun hasLDUnmask(): Boolean {
        return view.getTag(R.id.ld_mask_tag) == false
    }

    // return 4 points of polygon under transformations
    private fun points(context: MaskContext): FloatArray? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return null
        }

        val width = view.width.toFloat()
        val height = view.height.toFloat()
        if (width <= 0 || height <= 0) { return null }

        val matrix = context.matrix
        matrix.reset() // reusing matrix for performance
        view.transformMatrixToGlobal(matrix)

        val pts = floatArrayOf(
            0f, 0f,
            width, 0f,
            width, height,
            0f, height
        )
        matrix.mapPoints(pts)
        for (i in pts.indices step 2) {
            pts[i] -= context.windowX
            pts[i + 1] -= context.windowY
        }

        return pts
    }
}
