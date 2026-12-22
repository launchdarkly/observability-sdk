package com.launchdarkly.observability.replay.exporter

import com.launchdarkly.observability.replay.Event
import com.launchdarkly.observability.replay.EventType
import com.launchdarkly.observability.replay.capture.ExportFrame
import com.launchdarkly.observability.replay.hierarchy.PlayerPage
import com.launchdarkly.observability.replay.hierarchy.div
import com.launchdarkly.observability.replay.hierarchy.payload
import com.launchdarkly.observability.replay.transport.EventQueueItem
import com.launchdarkly.observability.replay.transport.EventQueueItemPayload
import io.mockk.coEvery
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

class HierarchyExportTest {
    private val service = mockk<SessionReplayApiService>(relaxed = true)
    private val received = mutableListOf<Event>()
    private var isOffline = false

    private fun exporter(limit: Int = 10_000_000) = SessionReplayExporter(
        organizationVerboseId = "test-org",
        backendUrl = "http://test.com",
        serviceName = "test-service",
        serviceVersion = "1.0.0",
        initialIdentifyItemPayload = IdentifyItemPayload(mapOf("key" to "user"), timestamp = 0L, sessionId = null),
        title = "test-app",
        injectedReplayApiService = service,
        canvasBufferLimit = limit,
        canvasDrawEntourage = 1,
        logger = mockk(relaxed = true),
    )

    @BeforeEach
    fun setUp() {
        coEvery { service.pushPayload(any(), any(), any()) } answers {
            if (isOffline) throw RuntimeException("offline")
            received += thirdArg<List<Event>>()
        }
    }

    private suspend fun SessionReplayExporter.export(vararg payloads: EventQueueItemPayload) =
        export(payloads.map(::EventQueueItem))

    private val fullSnapshots get() = received.count { it.type == EventType.FULL_SNAPSHOT }

    private fun page() = PlayerPage().apply { apply(received) }.describe()

    @Test
    fun `the first screen is a full snapshot and the next ones are changes`() = runTest {
        val exporter = exporter()
        exporter.export(payload(div(0, div(1))), payload(div(0, div(1), div(2)), timestamp = 2_000))
        exporter.export(payload(div(0, div(2)), timestamp = 3_000))

        assertEquals(1, fullSnapshots)
        assertTrue(page().contains("<div style=[]><div style=[]></></>"))
    }

    @Test
    fun `a batch that did not arrive can be sent again`() = runTest {
        val exporter = exporter()
        exporter.export(payload(div(0, div(1))))
        val lost = payload(div(0, div(1), div(2, style = "new")), timestamp = 2_000)
        isOffline = true
        runCatching { exporter.export(lost) }
        isOffline = false
        exporter.export(lost)
        exporter.export(payload(div(0, div(2, style = "newer")), timestamp = 3_000))

        assertEquals(1, fullSnapshots)
        assertTrue(page().contains("newer"))
    }

    @Test
    fun `a batch that was given up on does not break the ones after it`() = runTest {
        val exporter = exporter()
        exporter.export(payload(div(0, div(1))))
        isOffline = true
        runCatching { exporter.export(payload(div(0, div(1), div(2)), timestamp = 2_000)) }
        isOffline = false
        exporter.export(payload(div(0, div(2, div(3, style = "inner"))), timestamp = 3_000))

        assertTrue(page().contains("inner"))
    }

    @Test
    fun `another session, another size and a full player start over`() = runTest {
        exporter().run {
            export(payload(div(0)))
            export(payload(div(0), timestamp = 2_000, session = "other"))
            export(payload(div(0), timestamp = 3_000, session = "other", width = 800))
        }
        assertEquals(3, fullSnapshots)

        received.clear()
        exporter(limit = 100).run {
            export(payload(div(0, div(1))))
            export(payload(div(0, div(2)), timestamp = 2_000))
        }
        assertEquals(2, fullSnapshots)
    }

    @Test
    fun `an image after a view hierarchy starts over, and the other way around`() = runTest {
        val exporter = exporter()
        exporter.export(payload(div(0)))
        exporter.export(ImageItemPayload(ExportFrame("base64data", 400, 800, 2_000L, "session")))
        exporter.export(payload(div(0), timestamp = 3_000))
        assertEquals(3, fullSnapshots)
    }
}
