package com.launchdarkly.observability.persistence

import java.nio.ByteBuffer
import java.util.zip.CRC32

/**
 * The on-disk shape of a segment of stored events, the same as the Swift SDK's.
 *
 * A segment opens with a magic and a format version, and holds a sequence of frames:
 *
 *     +- 4 bytes -+- 2 bytes -+     +- 2 bytes -+- 4 bytes -+- n bytes -+- 4 bytes -+
 *     |   LDOB    |  version  | ... |   type    |  size (n) |  payload  |   CRC-32  |
 *     +-----------+-----------+     +-----------+-----------+-----------+-----------+
 *
 * The size prefix is what lets a reader tell a frame the writer finished from one it did not, without parsing the
 * payload. The checksum, over the type, the size and the payload, tells a finished frame from one the storage has
 * since damaged; a reader stops at either and keeps everything before it.
 *
 * A frame is either an item, whose type is the payload kind ([EventRecordCodec.Encoded.kind]), or a release. Items are
 * numbered by their position among the item frames of their segment, starting at zero; a release lists the numbers of
 * items delivered or dropped since they were written, so that a later launch does not send them again.
 */
internal object EventLogFormat {
    /** Bump this whenever the framing or the meaning of a frame changes. */
    const val VERSION = 1
    val MAGIC = "LDOB".toByteArray(Charsets.US_ASCII)
    const val FILE_HEADER_SIZE = 6

    /** The type and the size, before a frame's payload. */
    const val FRAME_HEADER_SIZE = 6

    /** The checksum, after a frame's payload. */
    const val FRAME_TRAILER_SIZE = 4
    const val FRAME_OVERHEAD = FRAME_HEADER_SIZE + FRAME_TRAILER_SIZE

    /** The payload is the item numbers it releases, each a big-endian 32-bit integer. */
    const val RELEASE_FRAME = 0

    val fileHeader: ByteArray
        get() = ByteBuffer.allocate(FILE_HEADER_SIZE).put(MAGIC).putShort(VERSION.toShort()).array()

    fun frame(type: Int, payload: ByteArray): ByteArray = frame(type, payload.size) { it.put(payload) }

    /**
     * A frame whose payload [writePayload] puts straight into it, so that the payload is never held apart from the
     * frame. Throws where the payload is not [size] bytes.
     */
    fun frame(type: Int, size: Int, writePayload: (ByteBuffer) -> Unit): ByteArray {
        val buffer = ByteBuffer.allocate(FRAME_OVERHEAD + size)
        buffer.putShort(type.toShort())
        buffer.putInt(size)
        writePayload(buffer)
        check(buffer.position() == FRAME_HEADER_SIZE + size) { "A payload is not the size it said" }
        buffer.putInt(checksum(buffer.array(), 0, FRAME_HEADER_SIZE + size).toInt())
        return buffer.array()
    }

    fun releaseFrame(itemNumbers: List<Int>): ByteArray {
        val payload = ByteBuffer.allocate(itemNumbers.size * 4)
        itemNumbers.forEach { payload.putInt(it) }
        return frame(RELEASE_FRAME, payload.array())
    }

    fun itemNumbers(segment: ByteArray, release: Frame): List<Int> {
        val buffer = ByteBuffer.wrap(segment, release.offset, release.size)
        return List(release.size / 4) { buffer.int }
    }

    /** Where a frame's payload is, as an offset into the segment and a size. */
    class Frame(val type: Int, val offset: Int, val size: Int)

    /**
     * @property intactLength How much of the segment is whole frames. Shorter than the segment where the walk stopped
     *   at a frame that is torn or fails its checksum; anything appended later has to go here, not behind that frame.
     */
    class Walk(val frames: List<Frame>, val intactLength: Int)

    /**
     * Walks the frames of a segment, stopping at the first one that is not wholly there or fails its checksum. Null
     * where the segment is not one this version reads.
     */
    fun walk(segment: ByteArray): Walk? {
        if (segment.size < FILE_HEADER_SIZE) return null
        val buffer = ByteBuffer.wrap(segment)
        for (byte in MAGIC) {
            if (buffer.get() != byte) return null
        }
        if (buffer.short.toInt() and 0xFFFF != VERSION) return null

        val frames = mutableListOf<Frame>()
        var cursor = FILE_HEADER_SIZE
        while (cursor + FRAME_OVERHEAD <= segment.size) {
            val type = buffer.getShort(cursor).toInt() and 0xFFFF
            val size = buffer.getInt(cursor + 2).toLong() and 0xFFFF_FFFFL
            if (size > segment.size - cursor - FRAME_OVERHEAD) break
            val start = cursor + FRAME_HEADER_SIZE
            val end = start + size.toInt()
            if (checksum(segment, cursor, end - cursor) != buffer.getInt(end).toLong() and 0xFFFF_FFFFL) break

            frames.add(Frame(type, start, size.toInt()))
            cursor = end + FRAME_TRAILER_SIZE
        }
        return Walk(frames, cursor)
    }

    /** CRC-32 (IEEE 802.3), the one zlib's `crc32` computes. */
    private fun checksum(bytes: ByteArray, offset: Int, length: Int): Long =
        CRC32().apply { update(bytes, offset, length) }.value
}
