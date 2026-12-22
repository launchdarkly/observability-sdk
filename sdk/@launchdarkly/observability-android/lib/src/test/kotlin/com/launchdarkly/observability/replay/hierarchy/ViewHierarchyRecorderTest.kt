package com.launchdarkly.observability.replay.hierarchy

import android.view.View
import com.launchdarkly.observability.replay.PrivacyProfile
import com.launchdarkly.observability.replay.capture.WindowEntry
import com.launchdarkly.observability.replay.capture.WindowType
import io.mockk.every
import io.mockk.mockk
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class ViewHierarchyRecorderTest {

    private fun window(screenTop: Int = 0, pan: Int = 0): WindowEntry {
        val root = mockk<View>(relaxed = true) {
            every { visibility } returns View.VISIBLE
            every { alpha } returns 1f
            every { width } returns 400
            every { height } returns 800
            every { matrix } returns mockk { every { isIdentity } returns true }
            every { animation } returns null
            every { background } returns null
            every { foreground } returns null
            every { willNotDraw() } returns true
            // ViewRootImpl scrolls the window, which getLocationInWindow reports on the root.
            every { getLocationInWindow(any()) } answers { firstArg<IntArray>()[1] = pan }
        }
        return WindowEntry(root, WindowType.ACTIVITY, null, 400, 800, 0, screenTop)
    }

    private fun tops(vararg windows: WindowEntry) =
        ViewHierarchyRecorder(PrivacyProfile(), mockk(relaxed = true))
            .record(windows.toList(), windows.first(), scale = 1f)
            .map { it.frame.top }

    @Test
    fun `content moves with a window panned for the keyboard`() {
        assertEquals(listOf(-200f), tops(window(pan = -200)))
    }

    @Test
    fun `a window above a panned one stays where it is`() {
        assertEquals(listOf(-200f, 50f), tops(window(screenTop = 10, pan = -200), window(screenTop = 60)))
    }
}
