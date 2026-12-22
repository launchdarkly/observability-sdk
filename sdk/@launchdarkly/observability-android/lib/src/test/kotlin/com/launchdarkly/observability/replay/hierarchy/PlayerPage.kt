package com.launchdarkly.observability.replay.hierarchy

import com.launchdarkly.observability.replay.Event
import com.launchdarkly.observability.replay.EventDataUnion
import com.launchdarkly.observability.replay.EventNode
import com.launchdarkly.observability.replay.EventType
import com.launchdarkly.observability.replay.IncrementalSource
import com.launchdarkly.observability.replay.NodeType

/** Applies events the way the player does, and fails where it would. */
internal class PlayerPage {
    class Node(val source: EventNode) {
        val id = source.id
        var text = source.textContent
        val attributes = source.attributes.orEmpty().mapValues { it.value.toString() }.toMutableMap()
        val children = mutableListOf<Node>()
        var parent: Node? = null
    }

    private val nodes = HashMap<Int?, Node>()
    private lateinit var document: Node

    fun apply(events: List<Event>) = events.forEach(::apply)

    private fun apply(event: Event) {
        val data = (event.data as? EventDataUnion.StandardEventData)?.data ?: return
        when {
            event.type == EventType.FULL_SNAPSHOT -> {
                nodes.clear()
                document = insertAll(checkNotNull(data.node))
            }
            event.type != EventType.INCREMENTAL_SNAPSHOT || data.source != IncrementalSource.MUTATION -> return
            else -> {
                data.removes.orEmpty().forEach { removal ->
                    val node = checkNotNull(nodes[removal.id]) { "Removing ${removal.id}, which is not there" }
                    check(node.parent?.id == removal.parentId) { "${removal.id} is not in ${removal.parentId}" }
                    node.parent?.children?.remove(node)
                    forget(node)
                }
                data.adds.orEmpty().forEach { addition ->
                    val parent = checkNotNull(nodes[addition.parentId]) { "Adding to ${addition.parentId}, which is not there" }
                    check(nodes[addition.node.id] == null) { "${addition.node.id} is there already" }
                    // Whatever is nested in it is lost on the player.
                    val node = Node(addition.node).also { it.parent = parent }
                    val index = when (val next = addition.nextId) {
                        null -> parent.children.size
                        else -> parent.children.indexOfFirst { it.id == next }.also { check(it >= 0) { "No sibling $next" } }
                    }
                    parent.children.add(index, node)
                    nodes[node.id] = node
                }
                data.texts.orEmpty().forEach { checkNotNull(nodes[it.id]).text = it.value }
                data.attributes.orEmpty().forEach { change ->
                    val node = checkNotNull(nodes[change.id])
                    change.attributes.orEmpty().forEach { (name, value) ->
                        if (value == null) node.attributes.remove(name) else node.attributes[name] = value
                    }
                }
            }
        }
    }

    private fun insertAll(source: EventNode): Node = Node(source).also { node ->
        nodes[node.id] = node
        source.childNodes.forEach { child -> node.children += insertAll(child).also { it.parent = node } }
    }

    private fun forget(node: Node) {
        nodes.remove(node.id)
        node.children.forEach(::forget)
    }

    /** What is in the body, without ids, so that pages reached in different ways can be compared. */
    fun describe(): String = buildString { describe(body, this) }

    private val body: Node get() = checkNotNull(nodes.values.firstOrNull { it.source.tagName == "body" })

    private fun describe(node: Node, out: StringBuilder) {
        if (node.source.type == NodeType.TEXT) {
            out.append('"').append(node.text).append('"')
            return
        }
        out.append('<').append(node.source.tagName)
        node.attributes.toSortedMap().forEach { (name, value) -> out.append(" $name=[$value]") }
        out.append('>')
        node.children.forEach { describe(it, out) }
        out.append("</>")
    }
}
