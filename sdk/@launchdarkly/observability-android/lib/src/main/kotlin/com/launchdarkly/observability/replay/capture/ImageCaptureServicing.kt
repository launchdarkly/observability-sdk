package com.launchdarkly.observability.replay.capture

import com.launchdarkly.observability.replay.PrivacyProfile

interface ImageCaptureServicing {
    suspend fun captureRawFrame(): RawFrame?

    /** Pool the [RawFrame] bitmaps came from; consumers hand them back here once done with them. */
    val bitmapPool: BitmapPool?
        get() = null

    /** Replaces the masking rules for the captures that follow. */
    fun setPrivacyProfile(privacyProfile: PrivacyProfile) {}
}

typealias RawFrame = ImageCaptureService.RawFrame
