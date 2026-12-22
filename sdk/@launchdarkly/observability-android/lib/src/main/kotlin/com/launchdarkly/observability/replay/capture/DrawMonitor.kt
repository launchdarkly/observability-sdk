package com.launchdarkly.observability.replay.capture

import android.view.View
import android.view.ViewTreeObserver

/**
 * Tells whether any window has drawn since it was last asked. A screen nobody touched does not need to be read again.
 * Main thread only.
 */
internal class DrawMonitor {
    private class Watch(val root: View, val observer: ViewTreeObserver, val listener: ViewTreeObserver.OnDrawListener)

    private var watches = emptyList<Watch>()
    private var places = emptyList<List<Int>>()
    private var hasDrawn = true

    /** @return `true` as well when the windows are not the same, or not in the same place, as the last time. */
    fun hasChanged(windows: List<WindowEntry>): Boolean {
        val newPlaces = windows.map { listOf(it.screenLeft, it.screenTop, it.width, it.height) }
        val isWatching = watches.size == windows.size &&
            watches.zip(windows).all { (watch, window) -> watch.root === window.rootView && watch.observer.isAlive }
        if (!isWatching) {
            stop()
            watches = windows.map { watch(it.rootView) }
        }

        val hasChanged = hasDrawn || !isWatching || places != newPlaces
        places = newPlaces
        hasDrawn = false
        return hasChanged
    }

    fun stop() {
        for (watch in watches) if (watch.observer.isAlive) watch.observer.removeOnDrawListener(watch.listener)
        watches = emptyList()
    }

    private fun watch(root: View): Watch {
        val listener = ViewTreeObserver.OnDrawListener { hasDrawn = true }
        return Watch(root, root.viewTreeObserver, listener).also { it.observer.addOnDrawListener(listener) }
    }
}
