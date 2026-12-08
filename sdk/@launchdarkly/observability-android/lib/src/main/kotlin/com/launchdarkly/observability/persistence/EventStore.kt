package com.launchdarkly.observability.persistence

import com.launchdarkly.observability.context.ObserveLogger
import com.launchdarkly.observability.replay.transport.EventQueueItem
import com.launchdarkly.observability.replay.transport.EventQueueItemPayload
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.channels.FileLock
import java.nio.channels.OverlappingFileLockException
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * Keeps a copy of undelivered queue items on disk, so that a later launch delivers what this one could not.
 *
 * The queue still delivers from memory. An item is written only once it has waited [commitDelayMillis] undelivered,
 * when the app goes to the background, or when the process is about to die of an uncaught exception. The delay is
 * several of the batch worker's intervals, so that an item is delivered before it is written unless delivery is
 * failing. Writes are appended with `write(2)` and never synced: the durability boundary
 * is the kernel's page cache, which the process dying cannot reach.
 *
 * Items are appended to segments (see [EventLogFormat]). One delivered or dropped after it was written is recorded as
 * released in its segment, and a segment is removed once nothing in it is still undelivered; the open segment is cut
 * back to its header instead, so a steady stream of deliveries does not create and remove a file each time.
 *
 * Every call runs on one thread, so staging, writing and releasing an item happen in the order they were asked for.
 *
 * One store at a time uses a directory, holding a lock beside it for as long as its process lives. Every process of an
 * app initializes the SDK over the same directory, and one store reading another's segments would send its items twice
 * and remove files the other still appends to; a store that cannot take the lock keeps its events in memory only.
 */
internal class EventStore(
    private val directory: File,
    maxBytes: Int = DEFAULT_MAX_BYTES,
    private val logger: ObserveLogger,
    private val codec: EventRecordCodec = OtlpRecordCodec,
    private val commitDelayMillis: Long = COMMIT_DELAY_MS,
    private val clock: () -> Long = { System.currentTimeMillis() },
    /** Milliseconds that only go forward, for how long an item has waited. */
    private val uptime: () -> Long = { System.nanoTime() / 1_000_000 },
) {
    private class Segment(
        val name: String,
        /** Null where a restored segment could not be opened for appending; its releases then go unrecorded. */
        var file: EventLogFile?,
        var size: Long,
    ) {
        var nextItemNumber = 0
        var liveCount = 0

        val openedAt: Long?
            get() = openedAt(name)
    }

    private class Location(val segment: Segment, val itemNumber: Int)

    private class Entry(val id: Long, val frame: ByteArray)

    private class Staged(val payload: EventQueueItemPayload, val stagedAt: Long)

    private val maxBytes = if (maxBytes > 0) maxBytes else DEFAULT_MAX_BYTES

    @Volatile
    private var storeThread: Thread? = null
    private val executor: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { runnable ->
        Thread(runnable, "LDObservabilityEventStore").apply {
            isDaemon = true
            storeThread = this
        }
    }

    /** In the order staged, which is also the order of [Staged.stagedAt]. */
    private val pending = LinkedHashMap<Long, Staged>()
    private var isCommitScheduled = false

    /** The segment commits append to; null until the next commit opens one. */
    private var current: Segment? = null
    private val segments = mutableMapOf<String, Segment>()
    private val locations = mutableMapOf<Long, Location>()
    private var storedBytes = 0L
    private var isDisabled = false
    private var hasRecovered = false
    private var isFull = false
    private var nextRestoredId = FIRST_RESTORED_ID
    private var lock: FileLock? = null
    private var lockPath: String? = null

    /** Whether [payload] is one this store keeps. */
    fun handles(payload: EventQueueItemPayload): Boolean = codec.handles(payload)

    /** Takes an item the queue has admitted, to be written if it is still undelivered at the next commit. */
    fun stage(id: Long, payload: EventQueueItemPayload) {
        val stagedAt = uptime()
        onStoreThread {
            if (isDisabled) return@onStoreThread
            pending[id] = Staged(payload, stagedAt)
            scheduleCommit(commitDelayMillis)
        }
    }

    /** Forgets items the queue delivered or dropped. */
    fun release(ids: List<Long>) {
        if (ids.isEmpty()) return
        onStoreThread { releaseNow(ids) }
    }

    /** Writes every staged item still undelivered, however briefly it has waited. */
    fun commit() = onStoreThread { commitNow() }

    /** Writes the staged items that have waited [commitDelayMillis] undelivered, as the store's own timer does. */
    fun commitDue() = onStoreThread { commitDueNow() }

    /**
     * [commit], returning once the items are with the kernel or [timeoutMillis] has passed. For when the process may
     * end as soon as this returns.
     */
    fun commitAndWait(timeoutMillis: Long = COMMIT_AND_WAIT_TIMEOUT_MS) {
        // On the store's own thread, a task submitted to it could only run after this returns.
        if (Thread.currentThread() === storeThread) {
            guarded { commitNow() }
            return
        }
        try {
            executor.submit(Runnable { guarded { commitNow() } }).get(timeoutMillis, TimeUnit.MILLISECONDS)
        } catch (e: Exception) {
            logger.debug("Event storage did not finish writing in time: ${e.message}")
        }
    }

    /**
     * Reads what earlier launches left undelivered, once per process. Each item comes back named, so that the queue
     * releases it like any other. Blocks until read.
     */
    fun recover(): List<EventQueueItem> = try {
        executor.submit(Callable { guarded { recoverNow() } ?: emptyList() }).get()
    } catch (e: Exception) {
        logger.debug("Could not read stored events: ${e.message}")
        emptyList()
    }

    /** Waits for everything asked of the store so far. For tests. */
    fun drain() {
        executor.submit(Runnable { }).get()
    }

    /**
     * Stops using the directory and lets another store take it, as the process ending would. For tests, which run
     * several launches in one process.
     */
    fun relinquish() {
        executor.submit(Runnable {
            isDisabled = true
            pending.clear()
            segments.values.forEach { it.file?.close() }
            segments.clear()
            locations.clear()
            current = null
            releaseLock()
        }).get()
    }

    // On the store's thread

    private fun onStoreThread(block: () -> Unit) {
        executor.execute { guarded(block) }
    }

    /**
     * A failure the store did not foresee costs the disk, not the app. That includes errors such as running out of
     * memory: escaping a task run with `execute`, one would reach the uncaught exception handler and end the process.
     */
    private fun <T> guarded(block: () -> T): T? = try {
        block()
    } catch (e: Throwable) {
        disable("Unexpected failure: $e")
        null
    }

    private fun scheduleCommit(delayMillis: Long) {
        if (isCommitScheduled) return
        isCommitScheduled = true
        executor.schedule(Runnable { guarded { commitDueNow() } }, delayMillis, TimeUnit.MILLISECONDS)
    }

    private fun commitNow() {
        val staged = ArrayList<Pair<Long, EventQueueItemPayload>>(pending.size)
        pending.forEach { (id, item) -> staged.add(id to item.payload) }
        pending.clear()
        store(staged)
    }

    private fun commitDueNow() {
        isCommitScheduled = false
        val dueBy = uptime() - commitDelayMillis
        val due = ArrayList<Pair<Long, EventQueueItemPayload>>()
        val iterator = pending.entries.iterator()
        while (iterator.hasNext()) {
            val (id, item) = iterator.next()
            if (item.stagedAt > dueBy) break
            due.add(id to item.payload)
            iterator.remove()
        }
        store(due)
        pending.values.firstOrNull()?.let { scheduleCommit((it.stagedAt - dueBy).coerceAtLeast(1)) }
    }

    /** Writes [items] in order, up to the byte capacity; the first that does not fit refuses the rest unencoded. */
    private fun store(items: List<Pair<Long, EventQueueItemPayload>>) {
        if (isDisabled || items.isEmpty()) return

        val entries = ArrayList<Entry>(items.size)
        var bytes = storedBytes
        var refused = false
        for ((id, payload) in items) {
            if (bytes + EventLogFormat.FRAME_OVERHEAD > maxBytes) {
                refused = true
                break
            }
            val frame = try {
                codec.encode(payload)?.let { EventLogFormat.frame(it.kind, it.size, it.write) }
            } catch (e: Exception) {
                logger.debug("Could not encode an event to store: $e")
                null
            } ?: continue
            if (bytes + frame.size > maxBytes) {
                refused = true
                break
            }
            bytes += frame.size
            entries.add(Entry(id, frame))
        }
        if (refused) reportFull() else isFull = false
        append(entries)
    }

    /** Appends frames to the open segment, moving on to a new one each time it fills. */
    private fun append(entries: List<Entry>) {
        var rest = entries
        while (rest.isNotEmpty()) {
            val segment = openSegment() ?: return

            var bytes = 0L
            var count = 0
            for (entry in rest) {
                val isFirst = segment.size == EventLogFormat.FILE_HEADER_SIZE.toLong() && count == 0
                if (!isFirst && segment.size + bytes + entry.frame.size > MAX_SEGMENT_SIZE) break
                bytes += entry.frame.size
                count++
            }
            if (count == 0) {
                seal()
                continue
            }
            if (!write(rest.subList(0, count).map { it.frame }, bytes, segment)) return

            for (entry in rest.subList(0, count)) {
                locations[entry.id] = Location(segment, segment.nextItemNumber)
                segment.nextItemNumber++
            }
            segment.liveCount += count
            rest = rest.subList(count, rest.size)
            if (segment.size >= MAX_SEGMENT_SIZE) seal()
        }
    }

    private fun releaseNow(ids: List<Long>) {
        val released = LinkedHashMap<Segment, MutableList<Int>>()
        for (id in ids) {
            if (pending.remove(id) != null) continue
            val location = locations.remove(id) ?: continue
            released.getOrPut(location.segment) { mutableListOf() }.add(location.itemNumber)
        }

        for ((segment, itemNumbers) in released) {
            if (segments[segment.name] !== segment) continue
            segment.liveCount -= itemNumbers.size
            if (segment.liveCount == 0) {
                discard(segment)
                continue
            }
            val file = segment.file ?: continue
            val frame = EventLogFormat.releaseFrame(itemNumbers)
            val failure = file.writeAll(frame)
            if (failure != null) {
                // Left unrecorded, the items are sent again by a later launch only if this one ends first.
                logger.debug("Could not record delivered events: $failure")
                continue
            }
            segment.size += frame.size
            storedBytes += frame.size
        }
    }

    /**
     * Removes a segment nothing in it is undelivered. The open one is cut back to its header instead, to be appended
     * to again.
     */
    private fun discard(segment: Segment) {
        val file = segment.file
        if (segment === current && !isStale(segment) && file != null &&
            file.truncate(EventLogFormat.FILE_HEADER_SIZE.toLong())
        ) {
            storedBytes -= segment.size - EventLogFormat.FILE_HEADER_SIZE
            segment.size = EventLogFormat.FILE_HEADER_SIZE.toLong()
            segment.nextItemNumber = 0
            return
        }
        remove(segment)
    }

    /**
     * Deletes a segment, and forgets where its items were. Those still undelivered are delivered from memory, and are
     * no longer kept for a later launch.
     */
    private fun remove(segment: Segment) {
        if (segment.liveCount > 0) locations.values.removeAll { it.segment === segment }
        segment.file?.close()
        segment.file = null
        File(directory, segment.name).delete()
        storedBytes -= segment.size
        segments.remove(segment.name)
        if (segment === current) current = null
    }

    /** Closes the open segment to appends. It stays until its own items are delivered. */
    private fun seal() {
        val segment = current ?: return
        current = null
        if (segment.liveCount == 0) discard(segment)
    }

    private fun isStale(segment: Segment): Boolean {
        val openedAt = segment.openedAt ?: return true
        return clock() - openedAt > MAX_SEGMENT_AGE_MS
    }

    private fun openSegment(): Segment? {
        current?.let { if (!isStale(it)) return it }
        seal()

        if (!acquireLock()) return null
        if (!directory.isDirectory && !directory.mkdirs()) {
            disable("Could not create the event directory ${directory.path}")
            return null
        }

        // Named by when it was opened, so that a later launch reads segments oldest first.
        val name = segmentName(clock())
        val target = File(directory, name)
        val file = EventLogFile.create(target)
        if (file == null) {
            disable("Could not open an event segment")
            return null
        }
        val failure = file.writeAll(EventLogFormat.fileHeader)
        if (failure != null) {
            file.close()
            target.delete()
            disable("Could not write to an event segment: $failure")
            return null
        }

        val segment = Segment(name, file, EventLogFormat.FILE_HEADER_SIZE.toLong())
        segments[name] = segment
        storedBytes += segment.size
        current = segment
        return segment
    }

    /** Appends [frames], [size] bytes in all, to a segment, leaving none of them in it where the write fails. */
    private fun write(frames: List<ByteArray>, size: Long, segment: Segment): Boolean {
        val file = segment.file ?: return false
        val failure = file.writeAll(frames)
        if (failure == null) {
            segment.size += size
            storedBytes += size
            return true
        }

        // The items stay in memory, so frames of theirs left behind would be sent twice: once from memory, and again
        // by a later launch. Where they cannot be cut off, the whole segment goes.
        if (!file.truncate(segment.size)) remove(segment)
        current = null
        disable("Could not write to an event segment: $failure")
        return false
    }

    /**
     * Takes the directory's lock where this store does not hold it yet. Where another store holds it, in this process or
     * another, this one stores nothing for the rest of the process.
     */
    private fun acquireLock(): Boolean {
        if (lock != null) return true
        if (isDisabled) return false

        // Beside the directory rather than in it, where anything that is not a segment is removed.
        val lockFile = File(directory.parentFile ?: directory, "${directory.name}.lock")
        val parent = lockFile.parentFile
        if (parent != null && !parent.isDirectory && !parent.mkdirs()) {
            disable("Could not create the event directory ${parent.path}")
            return false
        }
        val path = try {
            lockFile.canonicalPath
        } catch (e: IOException) {
            lockFile.absolutePath
        }
        // The lock is the process's, not the channel's: closing any channel on the file would release it. So another
        // store of this process must not open one at all.
        if (!synchronized(locksHeld) { locksHeld.add(path) }) return refuseLock()
        val channel = try {
            RandomAccessFile(lockFile, "rw").channel
        } catch (e: IOException) {
            synchronized(locksHeld) { locksHeld.remove(path) }
            disable("Could not open the event directory's lock: $e")
            return false
        }
        val acquired = try {
            channel.tryLock()
        } catch (e: OverlappingFileLockException) {
            null
        } catch (e: IOException) {
            channel.close()
            synchronized(locksHeld) { locksHeld.remove(path) }
            disable("Could not lock the event directory: $e")
            return false
        }
        if (acquired == null) {
            channel.close()
            synchronized(locksHeld) { locksHeld.remove(path) }
            return refuseLock()
        }
        lock = acquired
        lockPath = path
        return true
    }

    private fun refuseLock(): Boolean {
        isDisabled = true
        pending.clear()
        logger.info("Another store keeps events in ${directory.path}; this one keeps its events in memory only")
        return false
    }

    private fun releaseLock() {
        lock?.let {
            it.release()
            it.channel().close()
        }
        lock = null
        lockPath?.let { path -> synchronized(locksHeld) { locksHeld.remove(path) } }
        lockPath = null
    }

    /**
     * Gives up on the disk for the rest of the process. Items are still delivered from memory; they are only no longer
     * kept for a later launch.
     */
    private fun disable(reason: String) {
        if (isDisabled) return
        isDisabled = true
        pending.clear()
        logger.error("Events will not be stored for a later launch: $reason")
    }

    private fun reportFull() {
        if (isFull) return
        isFull = true
        logger.info("Event storage is full; newer events are kept in memory only")
    }

    private fun recoverNow(): List<EventQueueItem> {
        if (hasRecovered) return emptyList()
        hasRecovered = true
        if (!acquireLock()) return emptyList()

        val names = directory.list() ?: return emptyList()
        val items = mutableListOf<EventQueueItem>()
        for (name in names.sorted()) {
            if (segments.containsKey(name)) continue
            val target = File(directory, name)
            val openedAt = openedAt(name)
            if (openedAt == null || clock() - openedAt > MAX_AGE_MS) {
                target.delete()
                continue
            }
            val contents = try {
                target.readBytes()
            } catch (e: Exception) {
                null
            }
            val walk = contents?.let { EventLogFormat.walk(it) }
            if (contents == null || walk == null) {
                target.delete()
                continue
            }

            val released = HashSet<Int>()
            val itemFrames = mutableListOf<EventLogFormat.Frame>()
            for (frame in walk.frames) {
                if (frame.type == EventLogFormat.RELEASE_FRAME) {
                    released.addAll(EventLogFormat.itemNumbers(contents, frame))
                } else {
                    itemFrames.add(frame)
                }
            }

            val restored = mutableListOf<Pair<Int, EventQueueItemPayload>>()
            itemFrames.forEachIndexed { itemNumber, frame ->
                if (itemNumber in released) return@forEachIndexed
                val payload = try {
                    codec.decode(frame.type, contents, frame.offset, frame.size)
                } catch (e: Exception) {
                    logger.debug("Could not decode a stored event: $e")
                    null
                } ?: return@forEachIndexed
                restored.add(itemNumber to payload)
            }
            if (restored.isEmpty()) {
                target.delete()
                continue
            }

            // Releases are appended after the last whole frame, never behind a torn one, where a reader would not
            // reach them.
            var file = EventLogFile.openExisting(target)
            if (file != null && walk.intactLength < contents.size && !file.truncate(walk.intactLength.toLong())) {
                file.close()
                file = null
            }
            val segment = Segment(name, file, if (file == null) contents.size.toLong() else walk.intactLength.toLong())
            segment.nextItemNumber = itemFrames.size
            segment.liveCount = restored.size
            segments[name] = segment
            storedBytes += segment.size

            for ((itemNumber, payload) in restored) {
                val id = nextRestoredId++
                locations[id] = Location(segment, itemNumber)
                items.add(EventQueueItem(payload).also { it.storeId = id })
            }
        }
        return items
    }

    companion object {
        const val DEFAULT_MAX_BYTES = 5_000_000

        /** The canonical paths of the lock files this process's stores hold. */
        private val locksHeld = HashSet<String>()

        /** Past this a segment is closed to appends, so that it can be removed once its own items are delivered. */
        const val MAX_SEGMENT_SIZE = 512 * 1024

        /**
         * Past this too, so that a segment's name, which says when it was opened, also says roughly how old its newest
         * items are.
         */
        const val MAX_SEGMENT_AGE_MS = 60 * 60 * 1000L
        /** Past the batch worker's interval and an export or two, so that only items whose delivery fails are written. */
        const val COMMIT_DELAY_MS = 5000L
        const val COMMIT_AND_WAIT_TIMEOUT_MS = 2000L

        /** A segment opened longer ago than this is removed unread at the next launch. */
        const val MAX_AGE_MS = 24 * 60 * 60 * 1000L

        /** Restored items are named from here up, apart from the ones the queue names. */
        const val FIRST_RESTORED_ID = 1L shl 62

        /** Inside the app's no-backup directory, so the system neither backs it up nor restores it to a new device. */
        fun defaultDirectory(noBackupFilesDir: File): File =
            File(File(noBackupFilesDir, "com.launchdarkly.observability"), "events")

        /** Milliseconds since 1970 in 13 digits, a dash and a UUID. */
        fun segmentName(openedAtMillis: Long): String =
            String.format(Locale.ROOT, "%013d-%s", openedAtMillis, UUID.randomUUID())

        /** A segment's age is judged by its name, which survives being copied, rather than by the file's timestamps. */
        fun openedAt(name: String): Long? = name.substringBefore('-', "").toLongOrNull()
    }
}
