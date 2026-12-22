/// The page as the player has it, and the changes that take it to the next captured screen.
///
/// Two properties of the player shape the result. It ignores the children of a node added by a mutation, so each one is
/// added on its own, after its parent. And removing a node takes everything below it along, so a node that moves is
/// removed and added again with all of its content.
struct ReplayPage {
    /// An element the player has, with the id it has it under.
    private struct Element {
        var id: Int
        /// The id of the text node inside, for an element with text.
        var textId: Int?
        /// Without its children, which are in `children`.
        var node: ReplayNode
        var children: [Element]
    }

    struct Changes {
        var adds: [AddedNode] = []
        var removes: [RemovedNode] = []
        var texts: [TextMutation] = []
        var attributes: [AttributeMutation] = []
        var estimatedByteCount = 0

        var isEmpty: Bool { adds.isEmpty && removes.isEmpty && texts.isEmpty && attributes.isEmpty }
    }

    private var root: Element

    /// The id of the element that holds the screen.
    var rootId: Int { root.id }

    /// Starts a page, returning the node for its full snapshot.
    static func make(_ node: ReplayNode, nextId: () -> Int) -> (page: ReplayPage, node: EventNode, byteCount: Int) {
        var byteCount = 0
        let (element, eventNode) = makeTree(node, byteCount: &byteCount, nextId: nextId)
        return (ReplayPage(root: element), eventNode, byteCount)
    }

    /// Moves the page on to `node`. Returns `nil`, leaving the page alone, if that takes a new full snapshot.
    mutating func update(to node: ReplayNode, nextId: () -> Int) -> Changes? {
        guard root.node.canBecome(node) else { return nil }
        var changes = Changes()
        Self.update(&root, to: node, changes: &changes, nextId: nextId)
        return changes
    }

    // MARK: - Updating

    private static func update(_ element: inout Element, to node: ReplayNode, changes: inout Changes, nextId: () -> Int) {
        if element.node.attributes != node.attributes {
            var changed = [String: String?]()
            for (name, value) in node.attributes where element.node.attributes[name] != value {
                changed[name] = .some(value)
                changes.estimatedByteCount += name.utf8.count + value.utf8.count + 6
            }
            for name in element.node.attributes.keys where node.attributes[name] == nil {
                changed.updateValue(nil, forKey: name)
            }
            changes.attributes.append(AttributeMutation(id: element.id, attributes: changed))
            changes.estimatedByteCount += 40
        }
        if let text = node.text, text != element.node.text, let textId = element.textId {
            changes.texts.append(TextMutation(id: textId, value: text))
            changes.estimatedByteCount += text.utf8.count + 30
        }
        updateChildren(of: &element, to: node.children, changes: &changes, nextId: nextId)
        element.node = node.withoutChildren
    }

    private static func updateChildren(of parent: inout Element,
                                to nodes: [ReplayNode],
                                changes: inout Changes,
                                nextId: () -> Int) {
        guard !parent.children.isEmpty || !nodes.isEmpty else { return }

        var available = [ReplayNode.Key: Int]()
        for (index, child) in parent.children.enumerated() { available[child.node.key] = index }

        // Where each new child already is, if it is there at all.
        let positions = nodes.map { node -> Int? in
            guard let index = available[node.key], parent.children[index].node.canBecome(node) else { return nil }
            available[node.key] = nil
            return index
        }
        let kept = longestIncreasingRun(positions)

        let keptPositions = Set(kept.compactMap { positions[$0] })
        for (index, child) in parent.children.enumerated() where !keptPositions.contains(index) {
            changes.removes.append(RemovedNode(parentId: parent.id, id: child.id))
            changes.estimatedByteCount += 30
        }

        // Back to front, so that the sibling a new node goes before is always there already.
        let keptNodes = Set(kept)
        var children = [Element]()
        children.reserveCapacity(nodes.count)
        for (index, node) in nodes.enumerated().reversed() {
            if keptNodes.contains(index), let position = positions[index] {
                var child = parent.children[position]
                update(&child, to: node, changes: &changes, nextId: nextId)
                children.append(child)
            } else {
                children.append(add(node, to: parent.id, before: children.last?.id, changes: &changes, nextId: nextId))
            }
        }
        children.reverse()
        parent.children = children
    }

    private static func add(_ node: ReplayNode,
                            to parentId: Int,
                            before siblingId: Int?,
                            changes: inout Changes,
                            nextId: () -> Int) -> Element {
        let id = nextId()
        changes.adds.append(AddedNode(parentId: parentId, nextId: siblingId, node: node.eventNode(id: id)))
        changes.estimatedByteCount += node.estimatedByteCount + 30

        var textId: Int?
        if let text = node.text {
            let newId = nextId()
            changes.adds.append(AddedNode(parentId: id, nextId: nil, node: .text(text, id: newId)))
            textId = newId
        }
        let children = node.children.map { add($0, to: id, before: nil, changes: &changes, nextId: nextId) }
        return Element(id: id, textId: textId, node: node.withoutChildren, children: children)
    }

    private static func makeTree(_ node: ReplayNode, byteCount: inout Int, nextId: () -> Int) -> (Element, EventNode) {
        var eventNode = node.eventNode(id: nextId())
        var element = Element(id: eventNode.id ?? 0, textId: nil, node: node.withoutChildren, children: [])
        byteCount += node.estimatedByteCount
        if let text = node.text {
            let textId = nextId()
            eventNode.childNodes.append(.text(text, id: textId))
            element.textId = textId
        }
        for child in node.children {
            let (childElement, childNode) = makeTree(child, byteCount: &byteCount, nextId: nextId)
            element.children.append(childElement)
            eventNode.childNodes.append(childNode)
        }
        return (element, eventNode)
    }

    /// Indices of the most entries whose values are in increasing order: the children that can stay where they are.
    static func longestIncreasingRun(_ values: [Int?]) -> [Int] {
        var tails = [Int]()
        var previous = [Int?](repeating: nil, count: values.count)
        for (index, value) in values.enumerated() {
            guard let value else { continue }
            var low = 0
            var high = tails.count
            while low < high {
                let middle = (low + high) / 2
                if values[tails[middle]] ?? 0 < value { low = middle + 1 } else { high = middle }
            }
            if low > 0 { previous[index] = tails[low - 1] }
            if low == tails.count { tails.append(index) } else { tails[low] = index }
        }

        var run = [Int]()
        var next = tails.last
        while let index = next {
            run.append(index)
            next = previous[index]
        }
        return run.reversed()
    }
}

private extension ReplayNode {
    var withoutChildren: ReplayNode {
        var node = self
        node.children = []
        return node
    }

    func eventNode(id: Int) -> EventNode {
        var values = attributes.mapValues { NodeAttributeValue.text($0) }
        if let image { values["src"] = .imageDataURL(mimeType: image.mimeType, data: image.data) }
        return EventNode(id: id,
                         type: .Element,
                         tagName: tag.rawValue,
                         attributes: values,
                         isSVG: tag.isSVG ? true : nil)
    }
}

private extension EventNode {
    static func text(_ text: String, id: Int) -> EventNode {
        EventNode(id: id, type: .Text, textContent: text)
    }
}
