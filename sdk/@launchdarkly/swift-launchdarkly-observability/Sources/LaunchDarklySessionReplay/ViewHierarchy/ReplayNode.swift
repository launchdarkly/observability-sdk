import Foundation
import CoreGraphics

/// An element of the page the player shows. A whole captured screen is one tree of these.
struct ReplayNode: Equatable {
    /// Which element this is, across captures. One layer can take several elements, told apart by `part`.
    struct Key: Hashable {
        var layer: ObjectIdentifier?
        var part: Int
    }

    enum Tag: String {
        case div, img, svg, text, path

        var isSVG: Bool {
            switch self {
            case .div, .img: return false
            case .svg, .text, .path: return true
            }
        }
    }

    var key: Key
    var tag: Tag
    var attributes: [String: String]
    var image: EncodedImage?
    var text: String?
    var children: [ReplayNode] = []

    /// Whether `next` can be shown by updating this element rather than by replacing it.
    func canBecome(_ next: ReplayNode) -> Bool {
        key == next.key && tag == next.tag && image == next.image && (text == nil) == (next.text == nil)
    }

    /// Roughly what this element alone takes up once written.
    var estimatedByteCount: Int {
        var count = 60 + attributes.reduce(0) { $0 + $1.key.utf8.count + $1.value.utf8.count + 6 }
        count += text?.utf8.count ?? 0
        if let image {
            count += JSONWriter.base64DataURLByteCount(mimeType: image.mimeType, byteCount: image.data.count)
        }
        return count
    }
}

/// One captured screen, ready to be queued. It is complete in itself: what changed since the previous one is worked out at
/// export, so losing one on the way does not affect the next.
struct HierarchyFrame {
    var root: ReplayNode
    var size: CGSize
    var timestamp: TimeInterval
    var orientation: Int
}
