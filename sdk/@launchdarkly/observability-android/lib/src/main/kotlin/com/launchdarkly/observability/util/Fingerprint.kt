package com.launchdarkly.observability.util

import java.security.MessageDigest

/**
 * Identifies [value] on disk without writing the value itself. Only equality matters, so a truncated
 * digest is enough.
 */
internal fun fingerprint(value: String): String =
    MessageDigest.getInstance("SHA-256")
        .digest(value.toByteArray())
        .take(8)
        .joinToString("") { "%02x".format(it) }
