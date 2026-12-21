import Foundation
import LaunchDarklyObservability

struct HierarchyItemPayload: EventQueueItemPayload {
    let frame: HierarchyFrame
    let sessionId: String
    private let byteCount: Int
    private let images: Set<ObjectIdentifier>

    /// - Parameter previous: the payload queued before this one. Images it already holds take no extra memory, so they are
    ///   not counted again.
    init(frame: HierarchyFrame, sessionId: String, previous: HierarchyItemPayload? = nil) {
        self.frame = frame
        self.sessionId = sessionId

        var images = Set<ObjectIdentifier>()
        var byteCount = 0
        var pending = [frame.root]
        while let node = pending.popLast() {
            byteCount += Self.nodeCost
            if let image = node.image, images.insert(ObjectIdentifier(image)).inserted,
               previous?.images.contains(ObjectIdentifier(image)) != true {
                byteCount += image.data.count
            }
            pending += node.children
        }
        self.images = images
        self.byteCount = byteCount
    }

    private static let nodeCost = 200

    var exporterClass: AnyClass {
        SessionReplayExporter.self
    }

    var timestamp: TimeInterval {
        frame.timestamp
    }

    func cost() -> Int {
        byteCount
    }
}
