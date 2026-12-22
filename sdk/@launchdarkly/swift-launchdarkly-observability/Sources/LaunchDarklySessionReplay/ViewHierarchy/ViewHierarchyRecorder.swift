import UIKit
import QuartzCore
#if canImport(WebKit)
import WebKit
#endif

/// Copies the visible layer tree into `ViewSnapshot`s.
///
/// It walks the same tree as `MaskCollector`, with the same `MaskingPolicy` and SwiftUI markers, and settles whether a
/// layer is masked before reading anything out of it. A masked view becomes a plain shape and nothing below it is visited,
/// so masked content is never in the snapshot to begin with.
@MainActor
final class ViewHierarchyRecorder {
    private enum Constants {
        /// Past this many layers the rest of the screen is left out, which bounds the time spent on the main thread.
        static let maximumNodes = 4_000
        /// Unreadable content thinner than this is a hairline or a shadow, and a placeholder would only be noise.
        static let minimumPlaceholderSide: CGFloat = 4
        static let maximumTextLength = 10_000
        /// Shown for an unmasked secure field. Fixed, so it does not give away the length of the password.
        static let securePlaceholder = "••••••••"

        /// Layers whose content is composited outside the app's own drawing.
        static let externalContentLayers: Set<String> = [
            "AVPlayerLayer", "AVCaptureVideoPreviewLayer", "AVSampleBufferDisplayLayer",
            "CAMetalLayer", "CAEAGLLayer", "CALayerHost", "CATextLayer", "CATiledLayer",
        ]
    }

    private let policy: MaskingPolicy
    private let maskCollector: MaskCollector
    private let markerScanner = MarkerScanner()
    /// React Native's `<Text>`, in apps that have it.
    private let reactParagraphClass: AnyClass? = NSClassFromString("RCTParagraphComponentView")
    private var remainingNodes = 0

    init(privacySettings: PrivacySettings) {
        policy = MaskingPolicy(privacySettings: privacySettings)
        maskCollector = MaskCollector(privacySettings: privacySettings)
    }

    /// - Parameter windows: bottom to top.
    func record(windows: [UIWindow]) -> [ViewSnapshot] {
        remainingNodes = Constants.maximumNodes
        var snapshots = [ViewSnapshot]()
        for window in windows {
            guard let result = record(window: window) else { continue }
            if result.coversViewport { snapshots.removeAll() }
            snapshots.append(result.snapshot)
        }
        return snapshots
    }

    private func record(window: UIWindow) -> Visit? {
        // See `MaskCollector`: presentation layers carry running animations, but building one traps on CameraUI layers.
        let usesPresentation = !maskCollector.containsUnsafeLayer(window.layer)
        let root = usesPresentation ? (window.layer.presentation() ?? window.layer) : window.layer

        var markers = [MarkerScanner.MarkerArea]()
        var overlayBranchViews = Set<ObjectIdentifier>()
        if SessionReplayViewRepresentable.MaskView.hasLiveMarkers {
            (markers, overlayBranchViews) = markerScanner.scan(in: window,
                                                               rPresentation: root,
                                                               usePresentationGeometry: usesPresentation)
        }

        let pass = Pass(root: root,
                        viewport: root.bounds,
                        usesPresentation: usesPresentation,
                        markers: markers,
                        overlayBranchViews: overlayBranchViews)
        return visit(window.layer,
                     className: NSStringFromClass(type(of: window.layer)),
                     inherited: Inherited(mask: nil, isOpaque: true, clip: root.bounds),
                     pass: pass)
    }

    // MARK: - Walk

    /// What stays the same while one window is walked.
    private struct Pass {
        let root: CALayer
        let viewport: CGRect
        let usesPresentation: Bool
        let markers: [MarkerScanner.MarkerArea]
        let overlayBranchViews: Set<ObjectIdentifier>

        func geometry(of layer: CALayer) -> CALayer {
            usesPresentation ? (layer.presentation() ?? layer) : layer
        }
    }

    private struct Inherited {
        var mask: Bool?
        var isOpaque: Bool
        /// What the ancestors leave visible, in root coordinates.
        var clip: CGRect
    }

    private struct Visit {
        var snapshot: ViewSnapshot
        /// The layer hides everything drawn before it.
        var coversViewport: Bool
    }

    /// How a view's own content was described, and what is left to walk below it.
    private struct Description {
        enum Children { case all, subviews, only(UIView), none }

        var content: ViewSnapshot.Content = .none
        var children: Children = .all
        var backgroundColor: CGColor?
    }

    private func visit(_ layer: CALayer, className: String, inherited: Inherited, pass: Pass) -> Visit? {
        // Before any other access: reading properties of these layers can trap.
        if policy.shouldSkipLayer(className: className) { return nil }
        guard remainingNodes > 0 else { return nil }

        let geometry = pass.geometry(of: layer)
        guard !geometry.isHidden, geometry.opacity >= policy.minimumAlpha else { return nil }

        let frameInRoot = layer === pass.root.model()
            ? pass.root.bounds
            : pass.root.convert(geometry.frame, from: geometry.superlayer)
        let marker = pass.markers.override(forFrameInRoot: frameInRoot)
        if marker?.ignore == true { return nil }

        let view = layer.delegate as? UIView
        let resolvedMask: Bool?
        let isMasked: Bool
        if let view {
            guard view is UIWindow || view.window != nil, !view.isHidden,
                  !pass.overlayBranchViews.contains(ObjectIdentifier(view)) else { return nil }

            let viewType: AnyClass = type(of: view)
            let viewClassName = NSStringFromClass(viewType)
            if policy.shouldIgnore(view, viewType: viewType, className: viewClassName) { return nil }

            resolvedMask = policy.resolveExplicitMaskWithMarker(view: view,
                                                                viewType: viewType,
                                                                inheritedExplicitMask: inherited.mask,
                                                                markerMask: marker?.mask)
            isMasked = policy.shouldMask(view,
                                         viewType: viewType,
                                         className: viewClassName,
                                         resolvedExplicitMask: resolvedMask)
        } else {
            resolvedMask = inherited.mask == true || marker?.mask == true ? true : inherited.mask ?? marker?.mask
            isMasked = resolvedMask ?? policy.shouldMaskLayer(className: className)
        }

        let clips = geometry.masksToBounds
        let isVisible = frameInRoot.intersects(inherited.clip)
        if !isVisible, clips || isMasked || layer.sublayers?.isEmpty != false { return nil }

        remainingNodes -= 1
        var snapshot = makeSnapshot(of: layer, geometry: geometry)

        if isMasked {
            snapshot.content = .masked
            snapshot.backgroundColor = nil
            snapshot.border = nil
            snapshot.shadow = nil
            return Visit(snapshot: snapshot, coversViewport: false)
        }

        let description = describe(view: view, layer: layer, className: className, size: geometry.bounds.size)
        snapshot.content = description.content
        if let backgroundColor = description.backgroundColor {
            snapshot.backgroundColor = backgroundColor
        }

        let isOpaque = inherited.isOpaque && geometry.opacity >= policy.maximumAlpha && layer.mask == nil
        var coversViewport = isOpaque
            && isSolid(snapshot)
            && frameInRoot.contains(pass.viewport)
            && inherited.clip.contains(pass.viewport)

        let childContext = Inherited(mask: resolvedMask,
                                     isOpaque: isOpaque,
                                     clip: clips ? inherited.clip.intersection(frameInRoot) : inherited.clip)
        for child in sublayers(of: layer, view: view, children: description.children) {
            guard let result = visit(child.layer, className: child.className, inherited: childContext, pass: pass)
            else { continue }
            if result.coversViewport {
                snapshot.children.removeAll()
                coversViewport = true
            }
            snapshot.children.append(result.snapshot)
        }
        return Visit(snapshot: snapshot, coversViewport: coversViewport)
    }

    private func isSolid(_ snapshot: ViewSnapshot) -> Bool {
        guard let color = snapshot.backgroundColor, snapshot.corners == nil, snapshot.transform.isIdentity
        else { return false }
        return color.pattern == nil && color.alpha >= CGFloat(policy.maximumAlpha)
    }

    /// Children in drawing order. Model sublayers, because asking a presentation layer for its own traps on CameraUI.
    private func sublayers(of layer: CALayer,
                           view: UIView?,
                           children: Description.Children) -> [(layer: CALayer, className: String)] {
        let sublayers: [CALayer]
        switch children {
        case .none:
            return []
        case .only(let child):
            sublayers = [child.layer]
        case .subviews:
            sublayers = view?.subviews.map(\.layer) ?? []
        case .all:
            sublayers = layer.sublayers ?? []
        }

        let named = sublayers.map { (layer: $0, className: NSStringFromClass(type(of: $0))) }
            .filter { !policy.shouldSkipLayer(className: $0.className) }
        guard named.contains(where: { $0.layer.zPosition != 0 }) else { return named }
        return named.enumerated()
            .sorted { ($0.element.layer.zPosition, $0.offset) < ($1.element.layer.zPosition, $1.offset) }
            .map(\.element)
    }

    // MARK: - Appearance

    private func makeSnapshot(of layer: CALayer, geometry: CALayer) -> ViewSnapshot {
        let size = geometry.bounds.size
        let isAffine = CATransform3DIsAffine(geometry.transform)
        var snapshot = ViewSnapshot(id: ObjectIdentifier(layer), frame: geometry.frame)
        if isAffine {
            snapshot.frame = CGRect(x: geometry.position.x - geometry.anchorPoint.x * size.width,
                                    y: geometry.position.y - geometry.anchorPoint.y * size.height,
                                    width: size.width,
                                    height: size.height)
            snapshot.transform = CATransform3DGetAffineTransform(geometry.transform)
            snapshot.anchorPoint = geometry.anchorPoint
        }
        if layer.delegate is UIScrollView || geometry.bounds.origin != .zero {
            snapshot.scrollOffset = geometry.bounds.origin
        }
        snapshot.opacity = CGFloat(geometry.opacity)
        snapshot.clipsToBounds = geometry.masksToBounds
        snapshot.backgroundColor = geometry.backgroundColor
        if geometry.borderWidth > 0, let color = geometry.borderColor, color.alpha > 0 {
            snapshot.border = .init(width: geometry.borderWidth, color: color)
        }
        if geometry.cornerRadius > 0 {
            snapshot.corners = .init(radius: geometry.cornerRadius, mask: geometry.maskedCorners)
        }
        if geometry.shadowOpacity > 0, geometry.backgroundColor != nil, let color = geometry.shadowColor {
            snapshot.shadow = .init(color: color,
                                    opacity: CGFloat(geometry.shadowOpacity),
                                    offset: geometry.shadowOffset,
                                    radius: geometry.shadowRadius)
        }
        return snapshot
    }

    private func describe(view: UIView?, layer: CALayer, className: String, size: CGSize) -> Description {
        if let view, let description = describeKnownView(view, size: size) {
            return description
        }
        if Constants.externalContentLayers.contains(className) {
            return Description(content: placeholder(for: size), children: .none)
        }
        if let gradient = layer as? CAGradientLayer, let colors = gradient.colors as? [CGColor], colors.count > 1 {
            return Description(content: .gradient(.init(colors: colors,
                                                        locations: gradient.locations?.map { CGFloat($0.doubleValue) },
                                                        start: gradient.startPoint,
                                                        end: gradient.endPoint,
                                                        isRadial: gradient.type != .axial)))
        }
        if let shape = layer as? CAShapeLayer, let path = shape.path?.copy() {
            return Description(content: .path(.init(path: path,
                                                    fill: shape.fillColor,
                                                    stroke: shape.strokeColor,
                                                    lineWidth: shape.lineWidth,
                                                    isEvenOdd: shape.fillRule == .evenOdd)))
        }
        // Anything left with contents was drawn by hand or by SwiftUI, and only its pixels exist.
        return Description(content: layer.contents == nil ? .none : placeholder(for: size))
    }

    private func placeholder(for size: CGSize) -> ViewSnapshot.Content {
        min(size.width, size.height) < Constants.minimumPlaceholderSide ? .none : .placeholder
    }

    // MARK: - Known views

    private func describeKnownView(_ view: UIView, size: CGSize) -> Description? {
        switch view {
        case let label as UILabel:
            return describe(label)
        case let field as UITextField:
            return describe(field)
        case let textView as UITextView:
            return describe(textView)
        case let imageView as UIImageView:
            return describe(imageView)
        case let progress as UIProgressView:
            return describe(progress)
        case let indicator as UIActivityIndicatorView:
            return describe(indicator)
        case let effectView as UIVisualEffectView:
            return describe(effectView)
        default:
            break
        }
#if os(iOS)
        if let control = view as? UISwitch { return describe(control) }
        if let slider = view as? UISlider { return describe(slider) }
#endif
#if canImport(WebKit)
        if view is WKWebView { return Description(content: placeholder(for: size), children: .none) }
#endif
        return describeReactText(view)
    }

    /// React Native draws `<Text>` itself, in a view inside its paragraph view, which exposes the text for inspection.
    /// Only the drawing view is described, so views nested in the text are still walked.
    ///
    /// The text's padding is not exposed, so it is centered vertically and starts at the left edge.
    private func describeReactText(_ view: UIView) -> Description? {
        let textKey = "attributedText"
        guard let reactParagraphClass, let paragraph = view.superview, paragraph.isKind(of: reactParagraphClass),
              NSStringFromClass(type(of: view)) == "RCTParagraphTextView",
              paragraph.responds(to: NSSelectorFromString(textKey)),
              let string = paragraph.value(forKey: textKey) as? NSAttributedString, string.length > 0
        else { return nil }

        let style = string.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle
        return Description(content: .text(.init(
            string: string.limited(to: Constants.maximumTextLength),
            area: view.bounds,
            lineBreakMode: .byTruncatingTail,
            alignment: (style?.alignment ?? .natural).resolved(for: view),
            verticalAlignment: .center,
            traits: view.traitCollection)), children: .none)
    }

    private func describe(_ label: UILabel) -> Description {
        guard let string = label.attributedText, string.length > 0 else { return Description(children: .none) }

        let text = NSMutableAttributedString(attributedString: string.limited(to: Constants.maximumTextLength))
        if label.isHighlighted, let color = label.highlightedTextColor {
            text.addAttribute(.foregroundColor, value: color, range: NSRange(location: 0, length: text.length))
        }
        return Description(content: .text(.init(
            string: text,
            area: label.bounds,
            maximumLines: label.numberOfLines,
            lineBreakMode: label.lineBreakMode,
            alignment: label.textAlignment.resolved(for: label),
            verticalAlignment: .center,
            minimumScale: label.adjustsFontSizeToFitWidth ? label.minimumScaleFactor : 1,
            traits: label.traitCollection)), children: .none)
    }

    /// Only reached when the field is not masked. Its subviews are not walked: UIKit draws the typed text there, and for a
    /// secure field that text must not be read even when the app unmasked it.
    private func describe(_ field: UITextField) -> Description {
        let string: NSAttributedString
        let color: UIColor
        if field.hasText {
            color = field.textColor ?? .label
            string = NSAttributedString(string: field.isSecureTextEntry
                ? Constants.securePlaceholder
                : String((field.text ?? "").prefix(Constants.maximumTextLength)))
        } else {
            color = .placeholderText
            string = NSAttributedString(string: field.placeholder ?? "")
        }

        let text = NSMutableAttributedString(attributedString: string)
        text.addAttributes([.font: field.font ?? .systemFont(ofSize: 17), .foregroundColor: color],
                           range: NSRange(location: 0, length: text.length))
        return Description(content: .text(.init(
            string: text,
            area: field.hasText ? field.textRect(forBounds: field.bounds) : field.placeholderRect(forBounds: field.bounds),
            maximumLines: 1,
            lineBreakMode: .byTruncatingTail,
            alignment: field.textAlignment.resolved(for: field),
            verticalAlignment: .center,
            traits: field.traitCollection,
            field: fieldShape(field))), children: .none)
    }

    private func fieldShape(_ field: UITextField) -> ViewSnapshot.Shape? {
        guard field.borderStyle != .none else { return nil }
        let isRounded = field.borderStyle == .roundedRect
        let traits = field.traitCollection
#if os(tvOS)
        let background = UIColor.clear
        let border = UIColor.gray
#else
        let background = UIColor.systemBackground
        let border = UIColor.systemGray4
#endif
        return .init(rect: field.bounds,
                     color: isRounded ? background.resolvedColor(with: traits).cgColor : nil,
                     cornerRadius: isRounded ? 5 : 0,
                     border: .init(width: 1, color: border.resolvedColor(with: traits).cgColor))
    }

    private func describe(_ textView: UITextView) -> Description {
        guard textView.hasText else { return Description(children: .none) }

        let string: NSAttributedString
        if textView.isSecureTextEntry {
            string = NSAttributedString(string: Constants.securePlaceholder,
                                        attributes: [.font: textView.font ?? .systemFont(ofSize: 17),
                                                     .foregroundColor: textView.textColor ?? .label])
        } else {
            string = textView.attributedText.limited(to: Constants.maximumTextLength)
        }

        let insets = textView.textContainerInset
        let padding = textView.textContainer.lineFragmentPadding
        let width = textView.bounds.width - insets.left - insets.right - padding * 2
        return Description(content: .text(.init(
            string: string,
            area: CGRect(x: insets.left + padding,
                         y: insets.top,
                         width: max(0, width),
                         height: max(textView.contentSize.height, textView.bounds.height)),
            maximumLines: textView.textContainer.maximumNumberOfLines,
            alignment: textView.textAlignment.resolved(for: textView),
            traits: textView.traitCollection)), children: .none)
    }

    private func describe(_ imageView: UIImageView) -> Description? {
        let current = imageView.isHighlighted ? (imageView.highlightedImage ?? imageView.image) : imageView.image
        guard var image = current else { return nil }

        image = image.images?.first ?? image
        if image.isSymbolImage, let configuration = imageView.preferredSymbolConfiguration {
            image = image.applyingSymbolConfiguration(configuration) ?? image
        }
        let isTemplate = image.renderingMode == .alwaysTemplate
            || (image.isSymbolImage && image.renderingMode != .alwaysOriginal)
        let tint = isTemplate ? imageView.tintColor.resolvedColor(with: imageView.traitCollection).cgColor : nil
        return Description(content: .image(.init(image: image, tint: tint, contentMode: imageView.contentMode)),
                           children: .subviews)
    }

    private func describe(_ progress: UIProgressView) -> Description {
        let bounds = progress.bounds
        let traits = progress.traitCollection
        let radius = bounds.height / 2
        let filled = CGRect(x: 0, y: 0, width: bounds.width * CGFloat(progress.progress), height: bounds.height)
        return Description(content: .shapes([
            .init(rect: bounds, color: controlTrackColor(progress.trackTintColor, traits), cornerRadius: radius),
            .init(rect: filled,
                  color: (progress.progressTintColor ?? progress.tintColor).resolvedColor(with: traits).cgColor,
                  cornerRadius: radius),
        ]), children: .none)
    }

    /// Drawn standing still: following the animation would send an update on every capture.
    private func describe(_ indicator: UIActivityIndicatorView) -> Description {
        guard indicator.isAnimating || !indicator.hidesWhenStopped else { return Description(children: .none) }

        let bounds = indicator.bounds
        let side = min(bounds.width, bounds.height)
        let ring = CGRect(x: bounds.midX - side / 2, y: bounds.midY - side / 2, width: side, height: side)
        let color = indicator.color.resolvedColor(with: indicator.traitCollection).cgColor
        return Description(content: .shapes([
            .init(rect: ring, cornerRadius: side / 2, border: .init(width: max(1, side / 8), color: color)),
        ]), children: .none)
    }

    /// The blurred backdrop is composited by the system, so an average of what it looks like stands in for it.
    private func describe(_ effectView: UIVisualEffectView) -> Description {
        guard effectView.effect != nil else { return Description(children: .only(effectView.contentView)) }

        let isDark = effectView.traitCollection.userInterfaceStyle == .dark
        let color = isDark ? UIColor(white: 0.12, alpha: 0.9) : UIColor(white: 0.97, alpha: 0.9)
        return Description(children: .only(effectView.contentView), backgroundColor: color.cgColor)
    }

#if os(iOS)
    private func describe(_ control: UISwitch) -> Description {
        let bounds = control.bounds
        let traits = control.traitCollection
        let inset: CGFloat = 2
        let side = max(0, bounds.height - inset * 2)
        let knob = CGRect(x: control.isOn ? bounds.width - side - inset : inset, y: inset, width: side, height: side)
        let track = control.isOn
            ? (control.onTintColor ?? .systemGreen).resolvedColor(with: traits).cgColor
            : controlTrackColor(nil, traits)
        return Description(content: .shapes([
            .init(rect: bounds, color: track, cornerRadius: bounds.height / 2),
            .init(rect: knob, color: (control.thumbTintColor ?? .white).cgColor, cornerRadius: side / 2),
        ]), children: .none)
    }

    private func describe(_ slider: UISlider) -> Description {
        let traits = slider.traitCollection
        let track = slider.trackRect(forBounds: slider.bounds)
        let thumb = slider.thumbRect(forBounds: slider.bounds, trackRect: track, value: slider.value)
        let filled = CGRect(x: track.minX, y: track.minY, width: max(0, thumb.midX - track.minX), height: track.height)
        let radius = track.height / 2
        return Description(content: .shapes([
            .init(rect: track, color: controlTrackColor(slider.maximumTrackTintColor, traits), cornerRadius: radius),
            .init(rect: filled,
                  color: (slider.minimumTrackTintColor ?? slider.tintColor).resolvedColor(with: traits).cgColor,
                  cornerRadius: radius),
            .init(rect: thumb,
                  color: (slider.thumbTintColor ?? .white).resolvedColor(with: traits).cgColor,
                  cornerRadius: min(thumb.width, thumb.height) / 2,
                  border: .init(width: 0.5, color: UIColor(white: 0, alpha: 0.15).cgColor)),
        ]), children: .none)
    }
#endif

    private func controlTrackColor(_ color: UIColor?, _ traits: UITraitCollection) -> CGColor {
#if os(tvOS)
        let standard = UIColor.gray.withAlphaComponent(0.3)
#else
        let standard = UIColor.systemFill
#endif
        return (color ?? standard).resolvedColor(with: traits).cgColor
    }
}

private extension NSTextAlignment {
    @MainActor
    func resolved(for view: UIView) -> NSTextAlignment {
        switch self {
        case .natural, .justified:
            return view.effectiveUserInterfaceLayoutDirection == .rightToLeft ? .right : .left
        default:
            return self
        }
    }
}

private extension NSAttributedString {
    func limited(to length: Int) -> NSAttributedString {
        guard self.length > length else { return self }
        let end = (string as NSString).rangeOfComposedCharacterSequence(at: length).location
        return attributedSubstring(from: NSRange(location: 0, length: end))
    }
}
