package com.launchdarkly.observability.replay.hierarchy

import com.launchdarkly.observability.replay.exporter.HierarchyItemPayload

internal fun div(id: Int, vararg children: ReplayNode, style: String = "", part: Int = 0) =
    ReplayNode(ReplayNode.Key(id, part), ReplayNode.Tag.DIV, mapOf("style" to style), children = children.toList())

internal fun text(id: Int, value: String) =
    ReplayNode(ReplayNode.Key(id, 0), ReplayNode.Tag.TEXT, mapOf("x" to "1"), text = value)

internal fun frame(root: ReplayNode, timestamp: Long = 1_000, width: Int = 400, height: Int = 800) =
    HierarchyFrame(root, width, height, timestamp, orientation = 0)

internal fun payload(root: ReplayNode, timestamp: Long = 1_000, session: String = "session", width: Int = 400) =
    HierarchyItemPayload(frame(root, timestamp, width), session)
