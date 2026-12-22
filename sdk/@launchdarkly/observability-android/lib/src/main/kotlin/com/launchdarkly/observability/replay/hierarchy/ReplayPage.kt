package com.launchdarkly.observability.replay.hierarchy

import com.launchdarkly.observability.replay.Addition
import com.launchdarkly.observability.replay.Attributes
import com.launchdarkly.observability.replay.EventNode
import com.launchdarkly.observability.replay.NodeType
import com.launchdarkly.observability.replay.Removal
import com.launchdarkly.observability.replay.TextMutation

/**
 * The page as the player has it, and the changes that take it to the next captured screen. Immutable, so an export that
 * fails can go back to the page it started from.
 *
 * Two properties of the player shape the result. It ignores the children of a node added by a mutation, so each one is
 * added on its own, after its parent. And removing a node takes everything below it along, so a node that moves is removed
 * and added again with all of its content.
 */
internal class ReplayPage private constructor(private val root: Element) {
    /** An element the player has, with the id it has it under. */
    private class Element(
        val id: Int,
        /** The id of the text node inside, for an element with text. */
        val textId: Int?,
        /** Its own children are not looked at: the ones the player has are in [children]. */
        val node: ReplayNode,
        val children: List<Element>,
    )

    class Changes {
        val adds = mutableListOf<Addition>()
        val removes = mutableListOf<Removal>()
        val texts = mutableListOf<TextMutation>()
        val attributes = mutableListOf<Attributes>()
        var estimatedByteCount = 0

        val isEmpty: Boolean
            get() = adds.isEmpty() && removes.isEmpty() && texts.isEmpty() && attributes.isEmpty()
    }

    class Start(val page: ReplayPage, val node: EventNode, val estimatedByteCount: Int)

    class Update(val page: ReplayPage, val changes: Changes)

    /** The id of the element that holds the screen. */
    val rootId: Int get() = root.id

    /** Moves on to [node], or returns `null` if that takes a new full snapshot. */
    fun update(node: ReplayNode, nextId: () -> Int): Update? {
        if (!root.node.canBecome(node)) return null
        val updater = Updater(nextId)
        return Update(ReplayPage(updater.update(root, node)), updater.changes)
    }

    private class Updater(private val nextId: () -> Int) {
        val changes = Changes()

        fun update(element: Element, node: ReplayNode): Element {
            val old = element.node.attributes
            if (old != node.attributes) {
                val changed = LinkedHashMap<String, String?>()
                for ((name, value) in node.attributes) {
                    if (old[name] == value) continue
                    changed[name] = value
                    changes.estimatedByteCount += name.length + value.length + 6
                }
                for (name in old.keys) if (name !in node.attributes) changed[name] = null
                changes.attributes += Attributes(element.id, changed)
                changes.estimatedByteCount += 40
            }
            if (node.text != null && element.textId != null && node.text != element.node.text) {
                changes.texts += TextMutation(element.textId, node.text)
                changes.estimatedByteCount += node.text.length + 30
            }
            return Element(element.id, element.textId, node, updateChildren(element, node.children))
        }

        private fun updateChildren(parent: Element, nodes: List<ReplayNode>): List<Element> {
            if (parent.children.isEmpty() && nodes.isEmpty()) return emptyList()

            val available = HashMap<ReplayNode.Key, Int>()
            parent.children.forEachIndexed { index, child -> available[child.node.key] = index }

            // Where each new child already is, if it is there at all.
            val positions = nodes.map { node ->
                val index = available[node.key]
                if (index == null || !parent.children[index].node.canBecome(node)) return@map null
                available.remove(node.key)
                index
            }
            val kept = longestIncreasingRun(positions).toHashSet()
            val keptPositions = kept.mapTo(HashSet()) { positions[it] }

            parent.children.forEachIndexed { index, child ->
                if (index in keptPositions) return@forEachIndexed
                changes.removes += Removal(parentId = parent.id, id = child.id)
                changes.estimatedByteCount += 30
            }

            // Back to front, so that the sibling a new node goes before is always there already.
            val children = ArrayDeque<Element>(nodes.size)
            for (index in nodes.indices.reversed()) {
                val position = positions[index]
                children.addFirst(
                    if (index in kept && position != null) {
                        update(parent.children[position], nodes[index])
                    } else {
                        add(nodes[index], parentId = parent.id, siblingId = children.firstOrNull()?.id)
                    }
                )
            }
            return children
        }

        private fun add(node: ReplayNode, parentId: Int, siblingId: Int?): Element {
            val id = nextId()
            changes.adds += Addition(parentId = parentId, nextId = siblingId, node = node.eventNode(id))
            changes.estimatedByteCount += node.estimatedByteCount + 30

            val textId = node.text?.let { text ->
                nextId().also { changes.adds += Addition(parentId = id, node = textNode(text, it)) }
            }
            return Element(id, textId, node, node.children.map { add(it, parentId = id, siblingId = null) })
        }
    }

    companion object {
        /** Starts a page, with the node for its full snapshot. */
        fun start(node: ReplayNode, nextId: () -> Int): Start {
            var byteCount = 0
            fun make(node: ReplayNode): Pair<Element, EventNode> {
                val id = nextId()
                byteCount += node.estimatedByteCount
                val textId = node.text?.let { nextId() }
                val children = node.children.map(::make)
                val childNodes = listOfNotNull(textId?.let { textNode(node.text, it) }) + children.map { it.second }
                return Element(id, textId, node, children.map { it.first }) to node.eventNode(id, childNodes)
            }

            val (root, eventNode) = make(node)
            return Start(ReplayPage(root), eventNode, byteCount)
        }

        private fun textNode(text: String, id: Int) = EventNode(id = id, type = NodeType.TEXT, textContent = text)

        /** Indices of the most entries whose values are in increasing order: the children that can stay where they are. */
        fun longestIncreasingRun(values: List<Int?>): List<Int> {
            val tails = ArrayList<Int>()
            val previous = arrayOfNulls<Int>(values.size)
            for ((index, value) in values.withIndex()) {
                if (value == null) continue
                var low = 0
                var high = tails.size
                while (low < high) {
                    val middle = (low + high) / 2
                    if ((values[tails[middle]] ?: 0) < value) low = middle + 1 else high = middle
                }
                if (low > 0) previous[index] = tails[low - 1]
                if (low == tails.size) tails += index else tails[low] = index
            }
            return generateSequence(tails.lastOrNull()) { previous[it] }.toList().asReversed()
        }
    }
}
