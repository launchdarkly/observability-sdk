package com.launchdarkly.observability.replay.hierarchy

import com.launchdarkly.observability.replay.Base64DataUrl
import com.launchdarkly.observability.replay.EventNode
import com.launchdarkly.observability.replay.NodeType

/** An image as it goes on the wire. Shared by every frame that shows it. */
internal class EncodedImage(val url: Base64DataUrl) {
    override fun equals(other: Any?): Boolean = this === other || other is EncodedImage && url == other.url
    override fun hashCode(): Int = url.hashCode()
}

/** An element of the page the player shows. A whole captured screen is one tree of these. */
internal data class ReplayNode(
    val key: Key,
    val tag: Tag,
    val attributes: Map<String, String>,
    val image: EncodedImage? = null,
    val text: String? = null,
    val children: List<ReplayNode> = emptyList(),
) {
    /** Which element this is, across captures. One view can take several elements, told apart by [part]. */
    data class Key(val view: Int, val part: Int)

    enum class Tag(val tagName: String, val isSVG: Boolean) {
        DIV("div", false),
        IMG("img", false),
        SVG("svg", true),
        TEXT("text", true),
    }

    /** Whether [next] can be shown by updating this element rather than by replacing it. */
    fun canBecome(next: ReplayNode): Boolean =
        key == next.key && tag == next.tag && image == next.image && (text == null) == (next.text == null)

    /** Roughly what this element alone takes up once written. */
    val estimatedByteCount: Int
        get() = 60 + attributes.entries.sumOf { it.key.length + it.value.length + 6 } +
            (text?.length ?: 0) + (image?.url?.length ?: 0)

    fun eventNode(id: Int, childNodes: List<EventNode> = emptyList()) = EventNode(
        id = id,
        type = NodeType.ELEMENT,
        tagName = tag.tagName,
        attributes = if (image == null) attributes else attributes + ("src" to image.url),
        isSVG = if (tag.isSVG) true else null,
        childNodes = childNodes,
    )
}

/**
 * One captured screen, ready to be queued. It is complete in itself: what changed since the previous one is worked out at
 * export, so losing one on the way does not affect the next.
 */
internal data class HierarchyFrame(
    val root: ReplayNode,
    val width: Int,
    val height: Int,
    val timestamp: Long,
    val orientation: Int,
)
