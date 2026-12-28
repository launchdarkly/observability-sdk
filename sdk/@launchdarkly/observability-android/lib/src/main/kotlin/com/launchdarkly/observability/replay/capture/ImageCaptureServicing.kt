package com.launchdarkly.observability.replay.capture

interface ImageCaptureServicing {
    suspend fun captureRawFrame(): RawFrame?

    /** Pool the [RawFrame] bitmaps came from; consumers hand them back here once done with them. */
    val bitmapPool: BitmapPool?
        get() = null
}

typealias RawFrame = ImageCaptureService.RawFrame
