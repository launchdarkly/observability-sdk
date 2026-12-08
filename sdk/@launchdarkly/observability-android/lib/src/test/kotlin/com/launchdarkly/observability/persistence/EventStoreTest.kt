package com.launchdarkly.observability.persistence

import com.launchdarkly.observability.context.ObserveLogger
import com.launchdarkly.observability.replay.transport.EventExporting
import com.launchdarkly.observability.replay.transport.EventQueue
import com.launchdarkly.observability.replay.transport.EventQueueItem
import com.launchdarkly.observability.replay.transport.EventQueueItemPayload
import io.mockk.mockk
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.io.RandomAccessFile
import java.util.UUID

internal data class TestPayload(val value: String) : EventQueueItemPayload {
    override fun cost(): Int = 100
    override val timestamp: Long = 1L
    override val exporterClass: Class<out EventExporting> = NoOpExporter::class.java
}

internal class NoOpExporter : EventExporting {
    override suspend fun export(items: List<EventQueueItem>) = Unit
}

internal object TestCodec : EventRecordCodec {
    const val KIND = 900

    override fun handles(payload: EventQueueItemPayload) = payload is TestPayload

    override fun encode(payload: EventQueueItemPayload) =
        (payload as? TestPayload)?.let { EventRecordCodec.Encoded(KIND, it.value.toByteArray()) }

    override fun decode(kind: Int, bytes: ByteArray, offset: Int, size: Int): EventQueueItemPayload? =
        if (kind == KIND) TestPayload(String(bytes, offset, size)) else null
}

/** Tries a lock file from a JVM of its own, since a process's locks never refuse the process itself. */
object LockProbe {
    @JvmStatic
    fun main(args: Array<String>) {
        val channel = RandomAccessFile(args[0], "rw").channel
        print(if (channel.tryLock() == null) "refused" else "acquired")
    }

    fun inAnotherProcess(lockFile: File): String {
        val java = File(System.getProperty("java.home"), "bin/java").path
        val process = ProcessBuilder(java, "-cp", System.getProperty("java.class.path"), LockProbe::class.java.name, lockFile.path)
            .redirectErrorStream(true)
            .start()
        val output = process.inputStream.bufferedReader().readText()
        process.waitFor()
        return output.trim()
    }
}

/** A launch of the app: a store over the directory a previous one left. */
internal class Launch(
    val directory: File,
    maxBytes: Int = EventStore.DEFAULT_MAX_BYTES,
    val clock: () -> Long = { System.currentTimeMillis() },
    commitDelayMillis: Long = 3_600_000,
    uptime: () -> Long = { System.nanoTime() / 1_000_000 },
    codec: EventRecordCodec = TestCodec,
) {
    val store = EventStore(
        directory = directory,
        maxBytes = maxBytes,
        logger = mockk<ObserveLogger>(relaxed = true),
        codec = codec,
        commitDelayMillis = commitDelayMillis,
        clock = clock,
        uptime = uptime,
    )

    /** The next launch, once this one's process has ended. */
    fun next(): Launch {
        store.relinquish()
        return Launch(directory)
    }

    private var lastId = 0L

    /** Stages each value under the next id, starting from 1. */
    fun stage(vararg values: String) {
        values.forEach { store.stage(++lastId, TestPayload(it)) }
    }

    fun recover(): Pair<List<String>, List<Long>> {
        val items = store.recover()
        return items.mapNotNull { (it.payload as? TestPayload)?.value } to items.map { it.storeId }
    }

    fun values() = recover().first

    val files: List<String>
        get() = directory.list()?.sorted() ?: emptyList()

    fun size(file: String) = File(directory, file).length()
}

class EventStoreTest {
    @TempDir
    lateinit var root: File

    private val directory by lazy { File(root, "events") }
    private val launch by lazy { Launch(directory) }

    @Test
    fun `an item delivered before the commit is never written`() {
        launch.stage("a")
        launch.store.release(listOf(1))
        launch.store.commitAndWait()

        assertEquals(emptyList<String>(), launch.files)
    }

    @Test
    fun `committed items are delivered by the next launch, in order`() {
        launch.stage("a", "b", "c")
        launch.store.commitAndWait()

        assertEquals(listOf("a", "b", "c"), launch.next().values())
    }

    @Test
    fun `an item delivered after it was written is not sent again by the next launch`() {
        launch.stage("a", "b", "c")
        launch.store.commitAndWait()
        launch.store.release(listOf(2))
        launch.store.drain()

        assertEquals(listOf("a", "c"), launch.next().values())
    }

    @Test
    fun `the open segment is cut back to its header once everything in it is delivered`() {
        launch.stage("a", "b")
        launch.store.commitAndWait()
        launch.store.release(listOf(1, 2))
        launch.store.drain()

        assertEquals(1, launch.files.size)
        assertEquals(EventLogFormat.FILE_HEADER_SIZE.toLong(), launch.size(launch.files.single()))

        val next = launch.next()
        assertEquals(emptyList<String>(), next.values())
        assertEquals(emptyList<String>(), next.files)
    }

    @Test
    fun `items written after the open segment was cut back are numbered from the start again`() {
        launch.stage("a")
        launch.store.commitAndWait()
        launch.store.release(listOf(1))
        launch.stage("b", "c")
        launch.store.commitAndWait()
        launch.store.release(listOf(3))
        launch.store.drain()

        assertEquals(listOf("b"), launch.next().values())
    }

    @Test
    fun `recovered items are released like any other, and their segment removed once all are`() {
        launch.stage("a", "b")
        launch.store.commitAndWait()

        val second = launch.next()
        val (values, ids) = second.recover()
        assertEquals(listOf("a", "b"), values)
        assertTrue(ids.all { it >= EventStore.FIRST_RESTORED_ID })

        second.store.release(listOf(ids[0]))
        second.store.drain()

        val third = second.next()
        val (left, leftIds) = third.recover()
        assertEquals(listOf("b"), left)

        third.store.release(leftIds)
        third.store.drain()
        assertEquals(emptyList<String>(), third.files)
    }

    @Test
    fun `recovery runs once per launch, and leaves this launch's own segment alone`() {
        val second = launch.next()
        second.stage("mine")
        second.store.commitAndWait()

        assertEquals(emptyList<String>(), second.values())
        assertEquals(emptyList<String>(), second.values())
        assertEquals(listOf("mine"), second.next().values())
    }

    @Test
    fun `items past the byte capacity are not written`() {
        val frameSize = EventLogFormat.frame(TestCodec.KIND, "a".toByteArray()).size
        val small = Launch(directory, maxBytes = EventLogFormat.FILE_HEADER_SIZE + 2 * frameSize)
        small.stage("a", "b", "c")
        small.store.commitAndWait()

        assertEquals(listOf("a", "b"), small.next().values())
    }

    @Test
    fun `a timed commit writes only the items that have waited the delay`() {
        var now = 0L
        val timed = Launch(directory, commitDelayMillis = 1_000, uptime = { now })
        timed.stage("old")
        timed.store.drain()
        now = 600
        timed.stage("new")
        timed.store.drain()

        now = 1_000
        timed.store.commitDue()
        timed.store.drain()

        assertEquals(listOf("old"), timed.next().values())
    }

    @Test
    fun `a full store does not encode what it cannot write`() {
        val counting = CountingCodec()
        val frameSize = EventLogFormat.frame(TestCodec.KIND, "a".toByteArray()).size
        val small = Launch(directory, maxBytes = EventLogFormat.FILE_HEADER_SIZE + frameSize, codec = counting)
        small.stage("a", "b", "c")
        small.store.commitAndWait()
        assertEquals(1, counting.encoded)

        small.stage("d")
        small.store.commitAndWait()
        assertEquals(1, counting.encoded)
        assertEquals(listOf("a"), small.next().values())
    }

    @Test
    fun `an item whose payload is not the size its codec said is skipped, and the rest are written`() {
        val lying = object : EventRecordCodec by TestCodec {
            override fun encode(payload: EventQueueItemPayload) =
                if ((payload as TestPayload).value == "bad") {
                    EventRecordCodec.Encoded(TestCodec.KIND, 10) { it.put("bad".toByteArray()) }
                } else {
                    TestCodec.encode(payload)
                }
        }
        val launch = Launch(directory, codec = lying)
        launch.stage("a", "bad", "c")
        launch.store.commitAndWait()

        assertEquals(listOf("a", "c"), launch.next().values())
    }

    private class CountingCodec : EventRecordCodec by TestCodec {
        var encoded = 0

        override fun encode(payload: EventQueueItemPayload): EventRecordCodec.Encoded? {
            encoded++
            return TestCodec.encode(payload)
        }
    }

    @Test
    fun `a torn last frame is dropped, and releases appended after the frames before it are read`() {
        launch.stage("a", "b", "c")
        launch.store.commitAndWait()
        val file = File(directory, launch.files.single())
        RandomAccessFile(file, "rw").use { it.setLength(file.length() - 3) }

        val second = launch.next()
        val (values, ids) = second.recover()
        assertEquals(listOf("a", "b"), values)
        second.store.release(listOf(ids[0]))
        second.store.drain()

        assertEquals(listOf("b"), second.next().values())
    }

    @Test
    fun `a segment opened longer ago than the maximum age is removed unread`() {
        launch.stage("a")
        launch.store.commitAndWait()
        val openedLongAgo = System.currentTimeMillis() - EventStore.MAX_AGE_MS - 60_000
        File(directory, launch.files.single()).renameTo(File(directory, EventStore.segmentName(openedLongAgo)))

        val next = launch.next()
        assertEquals(emptyList<String>(), next.values())
        assertEquals(emptyList<String>(), next.files)
    }

    @Test
    fun `a file that is not a segment is removed`() {
        directory.mkdirs()
        File(directory, "junk").writeText("not a segment")
        File(directory, "${System.currentTimeMillis()}-${UUID.randomUUID()}").writeText("not a segment either")

        assertEquals(emptyList<String>(), launch.values())
        assertEquals(emptyList<String>(), launch.files)
    }

    @Test
    fun `a full segment is closed, and removed once its own items are delivered`() {
        val large = "x".repeat(EventStore.MAX_SEGMENT_SIZE * 3 / 4)
        launch.stage(large + "1", large + "2")
        launch.store.commitAndWait()
        assertEquals(2, launch.files.size)

        launch.store.release(listOf(1))
        launch.store.drain()
        assertEquals(1, launch.files.size)
        assertEquals(listOf(large + "2"), launch.next().values())
    }

    @Test
    fun `a segment open longer than the maximum segment age is closed to appends`() {
        var now = System.currentTimeMillis()
        val aging = Launch(directory, clock = { now })
        aging.stage("a")
        aging.store.commitAndWait()

        now += EventStore.MAX_SEGMENT_AGE_MS + 1
        aging.stage("b")
        aging.store.commitAndWait()
        assertEquals(2, aging.files.size)

        aging.store.release(listOf(1))
        aging.store.drain()
        assertEquals(1, aging.files.size)
        assertEquals(listOf("b"), aging.next().values())
    }

    @Test
    fun `nothing is written once the directory cannot be created`() {
        val blocked = File(root, "blocked").apply { writeText("a file where the directory should be") }
        val launch = Launch(File(blocked, "events"))
        launch.stage("a")
        launch.store.commitAndWait()
        launch.stage("b")
        launch.store.commitAndWait()

        assertEquals(emptyList<String>(), launch.next().values())
    }

    @Test
    fun `a second store over the directory neither reads nor writes it while the first holds it`() {
        launch.stage("first")
        launch.store.commitAndWait()
        val filesBefore = launch.files.associateWith { launch.size(it) }

        val other = Launch(directory)
        assertEquals(emptyList<String>(), other.values())
        other.stage("other")
        other.store.commitAndWait()
        other.store.release(listOf(EventStore.FIRST_RESTORED_ID))
        other.store.drain()
        assertEquals(filesBefore, launch.files.associateWith { launch.size(it) })

        assertEquals(listOf("first"), launch.next().values())
    }

    @Test
    fun `a second store refused in this process leaves the first's lock held against other processes`() {
        launch.stage("first")
        launch.store.commitAndWait()

        val other = Launch(directory)
        other.stage("other")
        other.store.commitAndWait()

        assertEquals("refused", LockProbe.inAnotherProcess(File(root, "events.lock")))
    }

    @Test
    fun `the lock is kept beside the directory, not in it`() {
        launch.stage("a")
        launch.store.commitAndWait()

        assertTrue(File(root, "events.lock").isFile)
        assertTrue(launch.files.none { it.endsWith(".lock") })
    }
}

class EventQueuePersistenceTest {
    @TempDir
    lateinit var root: File

    private val directory by lazy { File(root, "events") }
    private val launch by lazy { Launch(directory) }

    private fun values(items: List<EventQueueItem>?) = items?.mapNotNull { (it.payload as? TestPayload)?.value }

    @Test
    fun `the queue stores what it admits and releases what it delivers`() {
        val queue = EventQueue(store = launch.store)
        queue.send(listOf(TestPayload("a"), TestPayload("b"), TestPayload("c")))
        queue.removeFirst(NoOpExporter::class.java, 2)
        launch.store.commitAndWait()

        assertEquals(listOf("c"), launch.next().values())
    }

    @Test
    fun `payloads the store does not keep are queued but not written`() {
        val queue = EventQueue(store = launch.store)
        queue.send(OtherPayload)
        launch.store.commitAndWait()

        assertEquals(1, queue.earliest(costBudget = Int.MAX_VALUE, limit = 10, except = emptySet())?.items?.size)
        assertEquals(emptyList<String>(), launch.files)
    }

    @Test
    fun `restored items queue behind what this launch already queued`() {
        EventQueue(store = launch.store).send(TestPayload("old"))
        launch.store.commitAndWait()

        val next = launch.next()
        val nextQueue = EventQueue(store = next.store)
        nextQueue.send(TestPayload("new"))
        nextQueue.restore(next.store.recover())

        val earliest = nextQueue.earliest(costBudget = Int.MAX_VALUE, limit = 10, except = emptySet())
        assertEquals(listOf("new", "old"), values(earliest?.items))

        nextQueue.removeFirst(NoOpExporter::class.java, 2)
        next.store.commitAndWait()
        assertEquals(emptyList<String>(), next.files)
    }

    @Test
    fun `restored items that no longer fit are dropped and released`() {
        EventQueue(store = launch.store).send(listOf(TestPayload("a"), TestPayload("b")))
        launch.store.commitAndWait()

        val next = launch.next()
        val nextQueue = EventQueue(totalCostLimit = 100, exporterCostLimit = 100, store = next.store)
        nextQueue.send(TestPayload("new"))
        nextQueue.restore(next.store.recover())
        next.store.drain()

        assertEquals(emptyList<String>(), next.files)
    }

    private object OtherPayload : EventQueueItemPayload {
        override fun cost(): Int = 1
        override val timestamp: Long = 1L
        override val exporterClass: Class<out EventExporting> = NoOpExporter::class.java
    }
}
