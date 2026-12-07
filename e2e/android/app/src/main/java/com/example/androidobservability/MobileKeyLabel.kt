package com.example.androidobservability

/** Shows which LaunchDarkly mobile key the build uses without revealing the whole key. */
object MobileKeyLabel {
    private const val PREFIX = "mob-"
    private const val VISIBLE_CHARS = 8

    @JvmStatic
    fun of(mobileKey: String): String {
        if (mobileKey.isBlank()) return "Key: not set"
        val body = mobileKey.removePrefix(PREFIX)
        val prefix = if (body.length < mobileKey.length) PREFIX else ""
        return "Key: $prefix${body.take(VISIBLE_CHARS)}…"
    }
}
