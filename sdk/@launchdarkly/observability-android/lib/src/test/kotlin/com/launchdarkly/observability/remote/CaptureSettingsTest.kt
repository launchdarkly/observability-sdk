package com.launchdarkly.observability.remote

import com.launchdarkly.observability.api.ObservabilityOptions.LogLevel
import com.launchdarkly.observability.replay.PrivacyProfile
import com.launchdarkly.observability.replay.ReplayOptions
import org.json.JSONObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class CaptureSettingsTest {
    private val sessions = List(20_000) { "session-$it" }

    private fun CaptureSettings.replays(sessionId: String, ignoreSampling: Boolean = false, local: Boolean = true) =
        capturesReplay(sessionId, ignoreSampling) { local }

    @Test
    fun `parses a response`() {
        val settings = CaptureSettings.fromJson(
            JSONObject(
                """{"version":3,"observability":{"mode":"on","rate":20},"replay":{"mode":"off","rate":null},
                "replay_included":false,"expires_at":"2027-01-01T00:00:00Z","advanced":{"text_inputs":"unmask",
                "text_labels":"mask","images":null,"minimum_log_level":"warn","frame_rate":2,"image_quality":40,
                "mask_ids":["card_number"],"mask_classes":["com.example.CardView"]}}"""
            )
        )

        assertEquals(
            CaptureSettings(
                observability = CaptureMode.On(20.0),
                replay = CaptureMode.Off,
                maskTextInputs = false,
                maskText = true,
                minimumLogLevel = LogLevel.WARN,
                frameRate = 2,
                imageQuality = 40,
                maskIds = listOf("card_number"),
                maskClassNames = listOf("com.example.CardView"),
                expiresAtMillis = 1798761600000L,
            ),
            settings,
        )
    }

    @Test
    fun `replay is a share of the sessions observability captures`() {
        val settings = CaptureSettings(observability = CaptureMode.On(20.0), replay = CaptureMode.On(10.0))
        val observed = sessions.filter { settings.capturesObservability(it) }
        val replayed = sessions.filter { settings.replays(it) }

        assertEquals(20.0, observed.size * 100.0 / sessions.size, 1.5)
        assertEquals(2.0, replayed.size * 100.0 / sessions.size, 0.5)
        assertTrue(observed.containsAll(replayed))
    }

    @Test
    fun `raising a percentage keeps the sessions already captured`() {
        val low = CaptureSettings(observability = CaptureMode.On(10.0))
        val high = CaptureSettings(observability = CaptureMode.On(30.0))

        assertTrue(sessions.filter { low.capturesObservability(it) }.all { high.capturesObservability(it) })
    }

    @Test
    fun `an included context is replayed in every session`() {
        for (observability in listOf(CaptureMode.On(20.0), CaptureMode.Off)) {
            val settings = CaptureSettings(observability, replay = CaptureMode.On(100.0), replayIncluded = true)
            assertTrue(sessions.all { settings.replays(it) })
        }
    }

    @Test
    fun `turning observability off stops replay unless included`() {
        val settings = CaptureSettings(observability = CaptureMode.Off, replay = CaptureMode.On(100.0))
        assertFalse(settings.replays("session"))
    }

    @Test
    fun `off wins over the app's request to ignore sampling`() {
        assertFalse(CaptureSettings(replay = CaptureMode.Off).replays("session", ignoreSampling = true))
        assertTrue(CaptureSettings(replay = CaptureMode.On(0.0)).replays("session", ignoreSampling = true))
    }

    @Test
    fun `replay left to the app is still limited by the observability percentage`() {
        val settings = CaptureSettings(observability = CaptureMode.On(20.0))
        val replayed = sessions.count { settings.replays(it) }

        assertEquals(20.0, replayed * 100.0 / sessions.size, 1.5)
        assertFalse(sessions.any { settings.replays(it, local = false) })
        assertTrue(CaptureSettings.LOCAL.replays("session"))
        assertFalse(CaptureSettings.LOCAL.replays("session", local = false))
    }

    @Test
    fun `only published options replace the app's`() {
        val options = ReplayOptions(
            frameRate = 4.0,
            imageQuality = 0.7,
            privacyProfile = PrivacyProfile(maskText = true, maskWebViews = true, maskXMLViewIds = listOf("card")),
        )

        assertEquals(options, CaptureSettings.LOCAL.applyTo(options))
        assertEquals(
            options.copy(
                frameRate = 1.0,
                imageQuality = 0.2,
                privacyProfile = options.privacyProfile.copy(maskText = false, maskImageViews = true),
            ),
            CaptureSettings(maskText = false, maskImages = true, frameRate = 1, imageQuality = 20).applyTo(options),
        )
    }

    @Test
    fun `published elements are masked along with the app's`() {
        val options = ReplayOptions(
            privacyProfile = PrivacyProfile(maskXMLViewIds = listOf("card"), maskClassNames = listOf("com.example.Card")),
        )

        assertEquals(
            PrivacyProfile(
                maskXMLViewIds = listOf("card", "balance"),
                maskClassNames = listOf("com.example.Card", "com.example.Balance"),
            ),
            CaptureSettings(maskIds = listOf("balance"), maskClassNames = listOf("com.example.Balance"))
                .applyTo(options).privacyProfile,
        )
    }
}
