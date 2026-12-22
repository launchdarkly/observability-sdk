package com.launchdarkly.observability.replay

import com.launchdarkly.observability.remote.CaptureSettings
import kotlin.random.Random

internal object SessionReplaySampling {
    fun shouldSample(
        sampleRate: Double,
        randomValue: () -> Double = { Random.nextDouble() },
    ): Boolean {
        if (sampleRate <= 0.0) return false
        if (sampleRate >= 1.0) return true
        return randomValue() < sampleRate
    }
}

/**
 * Decides which sessions replay records during one enable cycle, from the app's own sample rate and the
 * settings published in LaunchDarkly. Not thread safe.
 *
 * @param captureSettings the published settings, or null when only [sampleRate] applies
 */
internal class SessionReplaySelection(
    private val sampleRate: Double,
    private val randomValue: () -> Double = { Random.nextDouble() },
    private val captureSettings: () -> CaptureSettings?,
) {
    private var ignoresSampling = false
    private var localDecision: Boolean? = null

    /** Selects every session for the rest of the enable cycle, unless replay is turned off in LaunchDarkly. */
    fun ignoreSampling() {
        ignoresSampling = true
    }

    fun selects(sessionId: String): Boolean =
        (captureSettings() ?: CaptureSettings.LOCAL).capturesReplay(sessionId, ignoresSampling) {
            // Drawn once: asking again must not give a session left out another chance.
            localDecision ?: SessionReplaySampling.shouldSample(sampleRate, randomValue).also { localDecision = it }
        }

    /** Ends the enable cycle. */
    fun reset() {
        ignoresSampling = false
        localDecision = null
    }
}
