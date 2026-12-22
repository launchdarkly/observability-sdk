package com.launchdarkly.observability.replay

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class ReplayOptionsTest {

    @Test
    fun `frameRate defaults to one frame per second`() {
        assertEquals(1.0, ReplayOptions().frameRate)
    }

    @Test
    fun `frameRate can be configured`() {
        assertEquals(2.0, ReplayOptions(frameRate = 2.0).frameRate)
    }

    @Test
    fun `sampleRate defaults to always sample`() {
        assertEquals(1.0, ReplayOptions().sampleRate)
    }

    @Test
    fun `sampleRate can be configured`() {
        assertEquals(0.25, ReplayOptions(sampleRate = 0.25).sampleRate)
    }

    @Test
    fun `imageQuality defaults to thirty percent`() {
        assertEquals(0.3, ReplayOptions().imageQuality)
    }

    @Test
    fun `imageQuality can be configured`() {
        assertEquals(0.75, ReplayOptions(imageQuality = 0.75).imageQuality)
        assertEquals(0.75, ReplayOptions.builder().imageQuality(0.75).build().imageQuality)
    }

    @Test
    fun `images are recorded unless the view hierarchy is asked for`() {
        assertEquals(ReplayOptions.CaptureMode.Image, ReplayOptions().captureMode)
        assertEquals(ReplayOptions.CaptureMode.Image, ReplayOptions.builder().build().captureMode)

        val mode = ReplayOptions.CaptureMode.viewHierarchy()
        assertEquals(mode, ReplayOptions.builder().captureMode(mode).build().captureMode)
    }
}
