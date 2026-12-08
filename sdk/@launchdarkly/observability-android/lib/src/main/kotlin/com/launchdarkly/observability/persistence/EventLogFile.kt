package com.launchdarkly.observability.persistence

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.ByteBuffer

/**
 * A segment opened for appending. A write goes straight to `write(2)`, with no buffer in between and no sync after it:
 * once it returns, the bytes are in the kernel's page cache, which the process dying cannot reach.
 */
internal class EventLogFile private constructor(private val stream: FileOutputStream) {

    /** @return the failure, or null where every byte was written. */
    fun writeAll(bytes: ByteArray): IOException? = try {
        stream.write(bytes)
        null
    } catch (e: IOException) {
        e
    }

    /** [writeAll] for several arrays in one gathering write, without first joining them into one. */
    fun writeAll(chunks: List<ByteArray>): IOException? = try {
        val buffers = Array(chunks.size) { ByteBuffer.wrap(chunks[it]) }
        var remaining = chunks.sumOf { it.size.toLong() }
        while (remaining > 0) {
            remaining -= stream.channel.write(buffers)
        }
        null
    } catch (e: IOException) {
        e
    }

    fun truncate(size: Long): Boolean = try {
        stream.channel.truncate(size)
        true
    } catch (e: IOException) {
        false
    }

    fun close() {
        try {
            stream.close()
        } catch (_: IOException) {
        }
    }

    companion object {
        /** Creates the file, failing where it already exists. */
        fun create(file: File): EventLogFile? = try {
            if (file.createNewFile()) EventLogFile(FileOutputStream(file, true)) else null
        } catch (e: IOException) {
            null
        }

        fun openExisting(file: File): EventLogFile? = try {
            if (file.isFile) EventLogFile(FileOutputStream(file, true)) else null
        } catch (e: IOException) {
            null
        }
    }
}
