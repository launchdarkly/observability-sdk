package com.launchdarkly.observability.replay

import com.launchdarkly.observability.remote.CaptureMode
import com.launchdarkly.observability.remote.CaptureSettings
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class SessionReplaySamplingTest {

    @Test
    fun `sampleRate defaults to always sample`() {
        assertEquals(1.0, ReplayOptions().sampleRate)
        assertTrue(SessionReplaySampling.shouldSample(sampleRate = 1.0) { 0.99 })
    }

    @Test
    fun `sampleRate zero disables session replay`() {
        assertFalse(SessionReplaySampling.shouldSample(sampleRate = 0.0) { 0.0 })
    }

    @Test
    fun `sampleRate samples when random value is below rate`() {
        assertTrue(SessionReplaySampling.shouldSample(sampleRate = 0.5) { 0.49 })
        assertFalse(SessionReplaySampling.shouldSample(sampleRate = 0.5) { 0.5 })
    }

    @Test
    fun `sampling decision is not re-evaluated after sampled out`() {
        var random = 0.99
        val selection = SessionReplaySelection(sampleRate = 0.25, randomValue = { random }) { null }
        assertFalse(selection.selects("session"))
        random = 0.0
        assertFalse(selection.selects("session"))
        assertFalse(selection.selects("next session"))
        selection.reset()
        assertTrue(selection.selects("session"))
    }

    @Test
    fun `ignoreSampling bypasses the sampled-out decision until reset`() {
        val selection = SessionReplaySelection(sampleRate = 0.25, randomValue = { 0.99 }) { null }
        assertFalse(selection.selects("session"))
        selection.ignoreSampling()
        assertTrue(selection.selects("session"))
        selection.reset()
        assertFalse(selection.selects("session"))
    }

    @Test
    fun `published settings apply to a decision already made`() {
        var settings = CaptureSettings.LOCAL
        val selection = SessionReplaySelection(sampleRate = 0.0) { settings }
        assertFalse(selection.selects("session"))
        settings = CaptureSettings(replay = CaptureMode.On(100.0))
        assertTrue(selection.selects("session"))
        settings = CaptureSettings(replay = CaptureMode.Off)
        selection.ignoreSampling()
        assertFalse(selection.selects("session"))
    }
}
