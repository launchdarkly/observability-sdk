import UIKit

/// What one `CALayer` looked like when it was captured.
///
/// The recorder fills these in on the main thread and does as little as it can there. Everything in them is an immutable
/// copy or a type that is safe to read elsewhere, so text layout, image encoding and formatting happen off it.
struct ViewSnapshot {
    /// The layer's identity, which is what ties it to the same layer in the next capture.
    var id: ObjectIdentifier
    /// Frame in the parent's coordinate space, before `transform`.
    var frame: CGRect
    var transform: CGAffineTransform = .identity
    var anchorPoint = CGPoint(x: 0.5, y: 0.5)
    /// Non-nil for a layer that scrolls its children. They go in a wrapper, so scrolling moves one node.
    var scrollOffset: CGPoint?
    var opacity: CGFloat = 1
    var clipsToBounds = false
    var backgroundColor: CGColor?
    var border: Border?
    var corners: Corners?
    var shadow: Shadow?
    var content: Content = .none
    var children: [ViewSnapshot] = []

    struct Border {
        var width: CGFloat
        var color: CGColor
    }

    struct Corners {
        var radius: CGFloat
        var mask: CACornerMask
    }

    struct Shadow {
        var color: CGColor
        var opacity: CGFloat
        var offset: CGSize
        var radius: CGFloat
    }

    enum Content {
        case none
        /// Hidden by the privacy settings. Nothing about the content is recorded.
        case masked
        /// Something is drawn here that this recorder cannot describe.
        case placeholder
        case text(Text)
        case image(Image)
        case gradient(Gradient)
        case path(Path)
        /// The parts of a control that is described instead of walked.
        case shapes([Shape])
    }

    struct Text {
        enum VerticalAlignment { case top, center }

        var string: NSAttributedString
        /// Where the text may go, in the layer's coordinates.
        var area: CGRect
        var maximumLines = 0
        var lineBreakMode: NSLineBreakMode = .byWordWrapping
        var alignment: NSTextAlignment = .left
        var verticalAlignment: VerticalAlignment = .top
        /// How far a single line may shrink to fit, as `UILabel.minimumScaleFactor`.
        var minimumScale: CGFloat = 1
        /// Resolves dynamic colors.
        var traits: UITraitCollection
        /// A border and background UIKit draws outside the layer's own properties.
        var field: Shape?
    }

    struct Image {
        var image: UIImage
        var tint: CGColor?
        var contentMode: UIView.ContentMode
    }

    struct Gradient {
        var colors: [CGColor]
        var locations: [CGFloat]?
        var start: CGPoint
        var end: CGPoint
        var isRadial: Bool
    }

    struct Path {
        var path: CGPath
        var fill: CGColor?
        var stroke: CGColor?
        var lineWidth: CGFloat
        var isEvenOdd: Bool
    }

    struct Shape {
        var rect: CGRect
        var color: CGColor?
        var cornerRadius: CGFloat = 0
        var border: Border?
    }
}
