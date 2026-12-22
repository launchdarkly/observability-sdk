package com.launchdarkly.observability.replay.capture

import android.graphics.Rect
import android.view.View
import android.view.WindowManager
import android.view.WindowManager.LayoutParams.TYPE_APPLICATION
import android.view.WindowManager.LayoutParams.TYPE_APPLICATION_STARTING
import android.view.WindowManager.LayoutParams.TYPE_BASE_APPLICATION


enum class WindowType {
    ACTIVITY,
    DIALOG,
    OTHER
}

data class WindowEntry(
    val rootView: View,
    var type: WindowType,
    val layoutParams: WindowManager.LayoutParams?,
    val width: Int,
    val height: Int,
    val screenLeft: Int,
    val screenTop: Int
) {
    fun rect(): Rect {
        return Rect(0, 0, width, height)
    }

    fun isPixelCopyCandidate(): Boolean {
        if (type != WindowType.ACTIVITY) {
            return false
        }

        if (layoutParams?.type == TYPE_APPLICATION_STARTING) { // Starting/Splash screen
            return false
        }

        if (((layoutParams?.flags ?: 0) and WindowManager.LayoutParams.FLAG_SECURE) != 0) {
            // Secure window
            return false
        }

        return true
    }
}

/** The window the recording is as large as. Anything below it is left out. */
internal fun List<WindowEntry>.baseWindowIndex(): Int? {
    val appIdx = indexOfFirst {
        val wmType = it.layoutParams?.type ?: 0
        wmType == TYPE_APPLICATION || wmType == TYPE_BASE_APPLICATION
    }
    if (appIdx >= 0) return appIdx

    val activityIdx = indexOfFirst { it.type == WindowType.ACTIVITY }
    if (activityIdx >= 0) return activityIdx

    val dialogIdx = indexOfFirst { it.type == WindowType.DIALOG }
    if (dialogIdx >= 0) return dialogIdx

    // Fallback to the first available
    return if (isNotEmpty()) 0 else null
}
