package com.launchdarkly.observability.persistence

import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import java.io.ByteArrayOutputStream

class EventLogFormatTest {

    private fun segment(payloads: List<String>, type: Int = 1): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(EventLogFormat.fileHeader)
        payloads.forEach { out.write(EventLogFormat.frame(type, it.toByteArray())) }
        return out.toByteArray()
    }

    private fun payloads(segment: ByteArray): List<String>? =
        EventLogFormat.walk(segment)?.frames?.map { String(segment, it.offset, it.size) }

    @Test
    fun `a frame is its type, size, payload and the CRC-32 of all three, big-endian`() {
        val frame = EventLogFormat.frame(type = 2, payload = "hi".toByteArray())

        val expected = byteArrayOf(0, 2, 0, 0, 0, 2, 'h'.code.toByte(), 'i'.code.toByte())
        assertArrayEquals(expected, frame.copyOfRange(0, 8))
        // zlib's crc32 of the eight bytes above.
        assertArrayEquals(byteArrayOf(0x68, 0x73, 0x22, 0x7D), frame.copyOfRange(8, 12))
    }

    @Test
    fun `the segment header is the magic and the version`() {
        assertArrayEquals("LDOB".toByteArray() + byteArrayOf(0, 1), EventLogFormat.fileHeader)
    }

    @Test
    fun `frames read back in the order they were written`() {
        assertEquals(listOf("a", "bb", ""), payloads(segment(listOf("a", "bb", ""))))
    }

    @Test
    fun `a torn last frame leaves every earlier one`() {
        val whole = segment(listOf("a", "b", "c"))
        val torn = whole.copyOf(whole.size - 3)

        val walk = EventLogFormat.walk(torn)
        assertNotNull(walk)
        assertEquals(listOf("a", "b"), payloads(torn))
        assertEquals(whole.size - (EventLogFormat.FRAME_OVERHEAD + 1), walk!!.intactLength)
    }

    @Test
    fun `a frame failing its checksum ends the walk`() {
        val bytes = segment(listOf("a", "b", "c"))
        val secondPayload = EventLogFormat.FILE_HEADER_SIZE + EventLogFormat.FRAME_OVERHEAD + 1 +
            EventLogFormat.FRAME_HEADER_SIZE
        bytes[secondPayload] = (bytes[secondPayload].toInt() xor 1).toByte()

        assertEquals(listOf("a"), payloads(bytes))
    }

    @Test
    fun `a segment of another format or version is not read`() {
        assertNull(EventLogFormat.walk("not a segment".toByteArray()))
        assertNull(EventLogFormat.walk(byteArrayOf(1, 2)))
        val otherVersion = segment(listOf("a")).also { it[5] = 2 }
        assertNull(EventLogFormat.walk(otherVersion))
    }

    @Test
    fun `a release frame carries the item numbers it releases`() {
        val bytes = EventLogFormat.fileHeader + EventLogFormat.releaseFrame(listOf(0, 7, 70_000))

        val frame = EventLogFormat.walk(bytes)!!.frames.single()
        assertEquals(EventLogFormat.RELEASE_FRAME, frame.type)
        assertEquals(listOf(0, 7, 70_000), EventLogFormat.itemNumbers(bytes, frame))
    }
}
