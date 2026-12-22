package com.launchdarkly.observability.replay.exporter

import com.launchdarkly.observability.replay.hierarchy.EncodedImage
import com.launchdarkly.observability.replay.hierarchy.HierarchyFrame
import com.launchdarkly.observability.replay.hierarchy.ReplayNode
import com.launchdarkly.observability.replay.transport.EventExporting
import com.launchdarkly.observability.replay.transport.EventQueueItemPayload
import java.util.Collections
import java.util.IdentityHashMap

/**
 * @param previous the payload queued before this one. Images it already holds take no extra memory, so they are not
 *   counted again.
 */
internal class HierarchyItemPayload(
    val frame: HierarchyFrame,
    val sessionId: String,
    previous: HierarchyItemPayload? = null,
) : EventQueueItemPayload {
    private val images: MutableSet<EncodedImage> = Collections.newSetFromMap(IdentityHashMap())
    private val cost: Int

    init {
        var cost = 0
        val pending = ArrayDeque(listOf(frame.root))
        while (pending.isNotEmpty()) {
            val node: ReplayNode = pending.removeLast()
            cost += NODE_COST
            val image = node.image
            if (image != null && images.add(image) && previous?.images?.contains(image) != true) cost += image.url.length
            pending.addAll(node.children)
        }
        this.cost = cost
    }

    override val timestamp: Long
        get() = frame.timestamp

    override val exporterClass: Class<out EventExporting>
        get() = SessionReplayExporter::class.java

    override fun cost(): Int = cost

    private companion object {
        const val NODE_COST = 200
    }
}
