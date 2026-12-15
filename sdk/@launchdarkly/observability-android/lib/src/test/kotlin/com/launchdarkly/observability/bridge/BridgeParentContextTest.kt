package com.launchdarkly.observability.bridge

import com.launchdarkly.observability.api.DEFAULT_UPLOAD_INTERVAL
import com.launchdarkly.observability.api.ObservabilityOptions
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import kotlin.time.Duration.Companion.seconds

class BridgeParentContextTest {
    private val traceId = "4bf92f3577b34da6a3ce929d0e0e4736"
    private val spanId = "00f067aa0ba902b7"

    @Test
    fun `builds a sampled remote parent from hex IDs`() {
        val parent = bridgeParentContext(traceId, spanId)
        assertNotNull(parent)
        parent!!

        assertEquals(traceId, parent.traceId)
        assertEquals(spanId, parent.spanId)
        assertTrue(parent.isRemote)
        assertTrue(parent.isSampled)
    }

    @Test
    fun `returns null when an ID is missing or invalid`() {
        assertNull(bridgeParentContext(null, spanId))
        assertNull(bridgeParentContext(traceId, null))
        assertNull(bridgeParentContext("", spanId))
        assertNull(bridgeParentContext(traceId, "0000000000000000"))
        assertNull(bridgeParentContext("00000000000000000000000000000000", spanId))
    }

    @Test
    fun `upload interval defaults to one and a half seconds`() {
        assertEquals(DEFAULT_UPLOAD_INTERVAL, ObservabilityOptions().uploadInterval)
        assertEquals(1_500L, DEFAULT_UPLOAD_INTERVAL.inWholeMilliseconds)
        assertEquals(
            10.seconds,
            ObservabilityOptions.builder().uploadIntervalMillis(10_000).build().uploadInterval,
        )
    }
}
