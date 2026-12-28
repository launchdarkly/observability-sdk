package com.launchdarkly.observability.replay.utils

import android.view.View

/**
 * Returns this view's top-left screen coordinates as a Pair of Floats (x, y).
 */
fun View.locationOnScreen(): Pair<Float, Float> {
    val loc = IntArray(2)
    getLocationOnScreen(loc)
    return loc[0].toFloat() to loc[1].toFloat()
}

/**
 * Returns the screen coordinates of the top-left corner of the window hosting this view, as a
 * Pair of Floats (x, y).
 *
 * Unlike [locationOnScreen] of the root view, this doesn't move when the window is panned
 * (`adjustPan`): the pan is part of every location in window, so it cancels out here.
 */
fun View.windowOriginOnScreen(): Pair<Float, Float> {
    val onScreen = IntArray(2)
    val inWindow = IntArray(2)
    getLocationOnScreen(onScreen)
    getLocationInWindow(inWindow)
    return (onScreen[0] - inWindow[0]).toFloat() to (onScreen[1] - inWindow[1]).toFloat()
}
