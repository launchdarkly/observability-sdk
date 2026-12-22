package com.launchdarkly.observability.replay.hierarchy

import android.os.SystemClock
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.LayoutInfo
import androidx.compose.ui.semantics.SemanticsConfiguration
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.unit.IntSize
import java.util.WeakHashMap

/**
 * Remembers the text of Compose layouts from one capture to the next. Compose lays a text out anew each time it is asked
 * how it did, which would take up most of a capture.
 *
 * The class itself is loaded whether or not there is Compose, so nothing outside of [read] may need it.
 */
internal class ComposeTextCache {
    private class Entry(val modifiers: List<Any>, val size: Any, val runs: List<TextRun>, val time: Long)

    private val entries = WeakHashMap<Any, Entry>()

    /** @return the text as positioned in the layout, or `null` if it is not a layout of text. */
    fun read(info: LayoutInfo, config: SemanticsConfiguration): List<TextRun>? {
        // The text and its style are part of the modifiers.
        val modifiers: List<Modifier> = info.getModifierInfo().map { it.modifier }
        val size: IntSize = info.coordinates.size
        val now = SystemClock.uptimeMillis()
        entries[info]?.let { entry ->
            if (entry.size == size && entry.modifiers == modifiers && now - entry.time < MAXIMUM_AGE_MILLIS) return entry.runs
        }

        val layout = ComposeTextReader.layoutOf(config) ?: return null
        val runs = ComposeTextReader.read(layout, config.contains(SemanticsProperties.Password), 0f, 0f)
        entries[info] = Entry(modifiers, size, runs, now)
        return runs
    }

    private companion object {
        /** A color can come from a function, and change without the modifier changing. */
        const val MAXIMUM_AGE_MILLIS = 5_000L
    }
}
