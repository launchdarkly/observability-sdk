import UIKit

/// Turns captured layers into page elements. Runs off the main thread.
struct ReplayNodeBuilder {
    /// Tells apart the elements made for one layer.
    private enum Part {
        static let layer = 0
        static let scrolled = 1
        static let text = 2
        static let image = 3
        static let path = 4
        static let shapes = 100
        static let runs = 1_000
    }

    private enum Constants {
        /// The gray image mode masks with.
        static let maskColor = "#808080"
        static let placeholderColor = "rgba(120,120,128,0.16)"
        static let maximumPathElements = 2_000
        static let systemFonts = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
        static let monospacedFonts = "ui-monospace,Menlo,Consolas,monospace"
    }

    private var images: HierarchyImageEncoder

    init(images: HierarchyImageEncoder) {
        self.images = images
    }

    /// - Parameter bounds: the area enclosing every window.
    mutating func makePage(_ windows: [ViewSnapshot], bounds: CGRect) -> ReplayNode {
        // Touches are recorded this far in from the corner of the page, so the screen has to be as well.
        let padding = RRWebPlayerConstants.padding
        var style = Style()
        style.add("position", "absolute")
        style.add("left", padding.width, "px")
        style.add("top", padding.height, "px")
        style.add("width", bounds.width, "px")
        style.add("height", bounds.height, "px")
        style.add("overflow", "hidden")
        style.add("background-color", "#000")
        return ReplayNode(key: .init(layer: nil, part: Part.layer),
                          tag: .div,
                          attributes: ["style": style.text],
                          children: windows.map { window in
                              var window = window
                              window.frame.origin.x -= bounds.minX
                              window.frame.origin.y -= bounds.minY
                              return makeNode(window)
                          })
    }

    private mutating func makeNode(_ layer: ViewSnapshot) -> ReplayNode {
        var style = Style()
        style.add("position", "absolute")
        style.add("left", layer.frame.minX, "px")
        style.add("top", layer.frame.minY, "px")
        style.add("width", layer.frame.width, "px")
        style.add("height", layer.frame.height, "px")
        if !layer.transform.isIdentity {
            style.add("transform", layer.transform.css)
            style.add("transform-origin", "\(css(layer.anchorPoint.x * 100))% \(css(layer.anchorPoint.y * 100))%")
        }
        if layer.opacity < 1 { style.add("opacity", layer.opacity, "") }
        if layer.clipsToBounds { style.add("overflow", "hidden") }
        if let corners = layer.corners { style.add("border-radius", corners.css) }
        addBackground(of: layer, to: &style)
        if let border = layer.border { style.add(border) }
        if let shadow = layer.shadow, let color = shadow.color.copy(alpha: shadow.color.alpha * shadow.opacity)?.css {
            style.add("box-shadow", "\(css(shadow.offset.width))px \(css(shadow.offset.height))px "
                + "\(css(shadow.radius * 2))px \(color)")
        }

        var children = makeContent(of: layer)
        for child in layer.children {
            children.append(makeNode(child))
        }
        if let offset = layer.scrollOffset {
            // Moving one wrapper makes a scroll a single change, instead of one for every child.
            children = [ReplayNode(key: .init(layer: layer.id, part: Part.scrolled),
                                   tag: .div,
                                   attributes: ["style": "position:absolute;left:0;top:0;"
                                       + "transform:translate(\(css(-offset.x))px,\(css(-offset.y))px);"],
                                   children: children)]
        }
        return ReplayNode(key: .init(layer: layer.id, part: Part.layer),
                          tag: .div,
                          attributes: ["style": style.text],
                          children: children)
    }

    private func addBackground(of layer: ViewSnapshot, to style: inout Style) {
        switch layer.content {
        case .masked:
            style.add("background-color", Constants.maskColor)
        case .placeholder:
            style.add("background-color", layer.backgroundColor?.css ?? Constants.placeholderColor)
            if layer.corners == nil { style.add("border-radius", "4px") }
        case .gradient(let gradient):
            if let value = gradient.css(size: layer.frame.size) { style.add("background-image", value) }
            fallthrough
        default:
            if let color = layer.backgroundColor?.css { style.add("background-color", color) }
        }
    }

    // MARK: - Content

    private mutating func makeContent(of layer: ViewSnapshot) -> [ReplayNode] {
        switch layer.content {
        case .none, .masked, .placeholder, .gradient:
            return []
        case .text(let text):
            var nodes = [ReplayNode]()
            if let field = text.field { nodes.append(makeShape(field, layer: layer.id, index: 0)) }
            if let node = makeText(text, layer: layer) { nodes.append(node) }
            return nodes
        case .image(let image):
            return [makeImage(image, layer: layer)]
        case .path(let path):
            return makePath(path, layer: layer).map { [$0] } ?? []
        case .shapes(let shapes):
            return shapes.enumerated().map { makeShape($0.element, layer: layer.id, index: $0.offset) }
        }
    }

    private func makeShape(_ shape: ViewSnapshot.Shape, layer: ObjectIdentifier, index: Int) -> ReplayNode {
        var style = Style()
        style.add("position", "absolute")
        style.add("left", shape.rect.minX, "px")
        style.add("top", shape.rect.minY, "px")
        style.add("width", shape.rect.width, "px")
        style.add("height", shape.rect.height, "px")
        if shape.cornerRadius > 0 { style.add("border-radius", shape.cornerRadius, "px") }
        if let color = shape.color?.css { style.add("background-color", color) }
        if let border = shape.border { style.add(border) }
        return ReplayNode(key: .init(layer: layer, part: Part.shapes + index), tag: .div, attributes: ["style": style.text])
    }

    /// SVG text, because `textLength` fits a run to its width on the device whichever font the viewer has.
    private func makeText(_ text: ViewSnapshot.Text, layer: ViewSnapshot) -> ReplayNode? {
        let runs = TextLayout.runs(for: text)
        guard !runs.isEmpty else { return nil }

        let children = runs.enumerated().map { index, run -> ReplayNode in
            var style = Style()
            style.add("font-family", run.font.cssFamily)
            style.add("font-size", run.font.pointSize, "px")
            style.add("font-weight", run.font.cssWeight)
            if run.font.fontDescriptor.symbolicTraits.contains(.traitItalic) { style.add("font-style", "italic") }
            let decorations = [run.isUnderlined ? "underline" : nil, run.isStruckThrough ? "line-through" : nil]
                .compactMap { $0 }
            if !decorations.isEmpty { style.add("text-decoration", decorations.joined(separator: " ")) }
            style.add("fill", run.color.css ?? "#000")
            style.add("white-space", "pre")

            var attributes = ["x": css(run.x), "y": css(run.baseline), "style": style.text]
            if run.width > 0 {
                attributes["textLength"] = css(run.width)
                attributes["lengthAdjust"] = "spacingAndGlyphs"
            }
            return ReplayNode(key: .init(layer: layer.id, part: Part.runs + index),
                              tag: .text,
                              attributes: attributes,
                              text: run.text)
        }
        return makeSVG(part: Part.text, layer: layer, children: children)
    }

    private func makePath(_ path: ViewSnapshot.Path, layer: ViewSnapshot) -> ReplayNode? {
        guard let data = path.path.svgData(maximumElements: Constants.maximumPathElements) else { return nil }

        var attributes = ["d": data, "fill": path.fill?.css ?? "none"]
        if path.isEvenOdd { attributes["fill-rule"] = "evenodd" }
        if let stroke = path.stroke?.css, path.lineWidth > 0 {
            attributes["stroke"] = stroke
            attributes["stroke-width"] = css(path.lineWidth)
        }
        let node = ReplayNode(key: .init(layer: layer.id, part: Part.runs), tag: .path, attributes: attributes)
        return makeSVG(part: Part.path, layer: layer, children: [node])
    }

    private func makeSVG(part: Int, layer: ViewSnapshot, children: [ReplayNode]) -> ReplayNode {
        ReplayNode(key: .init(layer: layer.id, part: part),
                   tag: .svg,
                   attributes: ["width": css(max(1, layer.frame.width)),
                                "height": css(max(1, layer.frame.height)),
                                "style": "position:absolute;left:0;top:0;overflow:visible;"],
                   children: children)
    }

    private mutating func makeImage(_ image: ViewSnapshot.Image, layer: ViewSnapshot) -> ReplayNode {
        let rect = image.contentMode.rect(for: image.image.size, in: CGRect(origin: .zero, size: layer.frame.size))
        var style = Style()
        style.add("position", "absolute")
        style.add("left", rect.minX, "px")
        style.add("top", rect.minY, "px")
        style.add("width", rect.width, "px")
        style.add("height", rect.height, "px")

        let encoded = images.encode(image.image, tint: image.tint, size: rect.size)
        if encoded == nil { style.add("background-color", Constants.placeholderColor) }
        return ReplayNode(key: .init(layer: layer.id, part: Part.image),
                          tag: encoded == nil ? .div : .img,
                          attributes: ["style": style.text],
                          image: encoded)
    }
}

// MARK: - CSS

private struct Style {
    private(set) var text = ""

    mutating func add(_ name: String, _ value: String) {
        text += "\(name):\(value);"
    }

    mutating func add(_ name: String, _ value: CGFloat, _ unit: String) {
        text += "\(name):\(css(value))\(unit);"
    }

    /// An outline, because a CSS border would move the children, and Core Animation draws its borders over them.
    mutating func add(_ border: ViewSnapshot.Border) {
        guard let color = border.color.css else { return }
        add("outline", "\(css(border.width))px solid \(color)")
        add("outline-offset", -border.width, "px")
    }
}

/// Two decimals are finer than a pixel, and keep rounding noise from looking like a change.
private func css(_ value: CGFloat) -> String {
    guard value.isFinite else { return "0" }
    let rounded = (value * 100).rounded() / 100
    if rounded == rounded.rounded(), abs(rounded) < 1e9 { return String(Int(rounded)) }
    return String(Double(rounded))
}

private extension CGColor {
    /// `nil` when nothing would be visible, or for a pattern.
    var css: String? {
        guard alpha > 0, pattern == nil,
              let space = CGColorSpace(name: CGColorSpace.sRGB),
              let components = converted(to: space, intent: .defaultIntent, options: nil)?.components,
              components.count >= 3 else { return nil }
        let rgb = components.prefix(3).map { Int((max(0, min(1, $0)) * 255).rounded()) }
        guard alpha < 0.995 else { return "#" + rgb.map { String(format: "%02x", $0) }.joined() }
        return "rgba(\(rgb[0]),\(rgb[1]),\(rgb[2]),\(LaunchDarklySessionReplay.css(alpha)))"
    }
}

private extension CGAffineTransform {
    var css: String {
        func precise(_ value: CGFloat) -> String { String(Double((value * 10_000).rounded() / 10_000)) }
        return "matrix(\(precise(a)),\(precise(b)),\(precise(c)),\(precise(d)),"
            + "\(LaunchDarklySessionReplay.css(tx)),\(LaunchDarklySessionReplay.css(ty)))"
    }
}

private extension ViewSnapshot.Corners {
    var css: String {
        let value = LaunchDarklySessionReplay.css(radius) + "px"
        let order: [CACornerMask] = [.layerMinXMinYCorner, .layerMaxXMinYCorner, .layerMaxXMaxYCorner, .layerMinXMaxYCorner]
        if order.allSatisfy({ mask.contains($0) }) { return value }
        return order.map { mask.contains($0) ? value : "0" }.joined(separator: " ")
    }
}

private extension ViewSnapshot.Gradient {
    func css(size: CGSize) -> String? {
        let stops = colors.enumerated().map { index, color -> String in
            let name = color.css ?? "transparent"
            guard let locations, locations.count == colors.count else { return name }
            return "\(name) \(LaunchDarklySessionReplay.css(locations[index] * 100))%"
        }.joined(separator: ",")
        guard !isRadial else {
            return "radial-gradient(circle at \(LaunchDarklySessionReplay.css(start.x * 100))% "
                + "\(LaunchDarklySessionReplay.css(start.y * 100))%,\(stops))"
        }
        let dx = (end.x - start.x) * size.width
        let dy = (end.y - start.y) * size.height
        guard dx != 0 || dy != 0 else { return nil }
        // CSS measures the angle clockwise from "up".
        return "linear-gradient(\(LaunchDarklySessionReplay.css(atan2(dx, -dy) * 180 / .pi))deg,\(stops))"
    }
}

private extension UIFont {
    var cssFamily: String {
        if fontDescriptor.symbolicTraits.contains(.traitMonoSpace) {
            return ReplayNodeBuilder.monospacedFonts
        }
        // The names of system fonts start with a dot, and mean nothing to a browser.
        guard !familyName.hasPrefix(".") else { return ReplayNodeBuilder.systemFonts }
        let name = familyName.filter { $0.isLetter || $0.isNumber || $0 == " " || $0 == "-" }
        return "'\(name)',\(ReplayNodeBuilder.systemFonts)"
    }

    var cssWeight: String {
        let traits = fontDescriptor.object(forKey: .traits) as? [UIFontDescriptor.TraitKey: Any]
        let weight = CGFloat((traits?[.weight] as? NSNumber)?.doubleValue ?? 0)
        let steps: [(UIFont.Weight, String)] = [
            (.ultraLight, "100"), (.thin, "200"), (.light, "300"), (.regular, "400"), (.medium, "500"),
            (.semibold, "600"), (.bold, "700"), (.heavy, "800"), (.black, "900"),
        ]
        return steps.min { abs($0.0.rawValue - weight) < abs($1.0.rawValue - weight) }?.1 ?? "400"
    }
}

private extension ReplayNodeBuilder {
    static var systemFonts: String { Constants.systemFonts }
    static var monospacedFonts: String { Constants.monospacedFonts }
}

private extension UIView.ContentMode {
    func rect(for size: CGSize, in bounds: CGRect) -> CGRect {
        guard size.width > 0, size.height > 0 else { return bounds }

        func scaled(_ scale: CGFloat) -> CGRect {
            let result = CGSize(width: size.width * scale, height: size.height * scale)
            return CGRect(x: bounds.midX - result.width / 2,
                          y: bounds.midY - result.height / 2,
                          width: result.width,
                          height: result.height)
        }

        let horizontal = bounds.width / size.width
        let vertical = bounds.height / size.height
        var rect = scaled(1)
        switch self {
        case .scaleAspectFit: return scaled(min(horizontal, vertical))
        case .scaleAspectFill: return scaled(max(horizontal, vertical))
        case .center: return rect
        case .top: rect.origin.y = 0
        case .bottom: rect.origin.y = bounds.height - rect.height
        case .left: rect.origin.x = 0
        case .right: rect.origin.x = bounds.width - rect.width
        case .topLeft: rect.origin = .zero
        case .topRight: rect.origin = CGPoint(x: bounds.width - rect.width, y: 0)
        case .bottomLeft: rect.origin = CGPoint(x: 0, y: bounds.height - rect.height)
        case .bottomRight: rect.origin = CGPoint(x: bounds.width - rect.width, y: bounds.height - rect.height)
        default: return bounds
        }
        return rect
    }
}

private extension CGPath {
    func svgData(maximumElements: Int) -> String? {
        var data = ""
        var count = 0
        func point(_ point: CGPoint) -> String {
            "\(LaunchDarklySessionReplay.css(point.x)) \(LaunchDarklySessionReplay.css(point.y))"
        }
        applyWithBlock { element in
            count += 1
            guard count <= maximumElements else { return }
            let points = element.pointee.points
            switch element.pointee.type {
            case .moveToPoint: data += "M\(point(points[0]))"
            case .addLineToPoint: data += "L\(point(points[0]))"
            case .addQuadCurveToPoint: data += "Q\(point(points[0])) \(point(points[1]))"
            case .addCurveToPoint: data += "C\(point(points[0])) \(point(points[1])) \(point(points[2]))"
            case .closeSubpath: data += "Z"
            @unknown default: break
            }
        }
        return data.isEmpty || count > maximumElements ? nil : data
    }
}
