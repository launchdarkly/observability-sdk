package com.launchdarkly.observability.replay.capture

import com.launchdarkly.observability.context.ObserveLogger
import com.launchdarkly.observability.replay.PrivacyProfile
import com.launchdarkly.observability.replay.ReplayOptions
import io.mockk.mockk
import io.mockk.verify
import io.opentelemetry.android.session.SessionManager
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class CaptureManagerTest {

    @Test
    fun `captureDelayMillis defaults to one second`() {
        val manager = captureManager()

        assertEquals(1000L, manager.captureDelayMillis)
    }

    @Test
    fun `captureDelayMillis is derived from frameRate`() {
        val manager = captureManager(ReplayOptions(frameRate = 2.0))

        assertEquals(500L, manager.captureDelayMillis)
    }

    @Test
    fun `update replaces the options that can change while recording`() {
        val imageCaptureService = mockk<ImageCaptureServicing>(relaxed = true)
        val manager = captureManager(imageCaptureService = imageCaptureService)
        val profile = PrivacyProfile(maskText = true)

        manager.update(ReplayOptions(frameRate = 4.0, privacyProfile = profile))

        assertEquals(250L, manager.captureDelayMillis)
        verify { imageCaptureService.setPrivacyProfile(profile) }
    }

    private fun captureManager(
        options: ReplayOptions = ReplayOptions(),
        imageCaptureService: ImageCaptureServicing = mockk(relaxed = true),
    ) = CaptureManager(
        sessionManager = mockk<SessionManager>(relaxed = true),
        options = options,
        logger = mockk<ObserveLogger>(relaxed = true),
        imageCaptureService = imageCaptureService,
    )
}
