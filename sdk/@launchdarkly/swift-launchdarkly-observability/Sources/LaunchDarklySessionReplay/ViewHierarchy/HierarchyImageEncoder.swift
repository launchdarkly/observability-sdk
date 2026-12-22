import UIKit

/// An image as it goes on the wire. Shared by every snapshot that shows it.
final class EncodedImage: Equatable {
    let mimeType: String
    let data: Data

    init(mimeType: String, data: Data) {
        self.mimeType = mimeType
        self.data = data
    }

    static func == (lhs: EncodedImage, rhs: EncodedImage) -> Bool {
        lhs === rhs || (lhs.mimeType == rhs.mimeType && lhs.data == rhs.data)
    }
}

/// Encodes the images of a snapshot, remembering recent ones so that a screen that stays put costs nothing.
struct HierarchyImageEncoder {
    private enum Constants {
        static let maximumEntries = 128
        /// A larger image is left out. It would take most of the export queue by itself.
        static let maximumByteCount = 500_000
        static let maximumSide: CGFloat = 1_024
    }

    private struct Key: Hashable {
        var image: ObjectIdentifier
        var tint: CGColor?
        var width: Int
        var height: Int
    }

    private struct Entry {
        /// Kept alive so that its address, which the key is made of, cannot pass to another image.
        var source: UIImage
        var encoded: EncodedImage?
        var lastUse: Int
    }

    let scale: CGFloat
    let quality: CGFloat
    private var entries = [Key: Entry]()
    private var uses = 0

    init(scale: CGFloat, quality: CGFloat) {
        self.scale = scale
        self.quality = max(0, min(1, quality))
    }

    /// - Parameter size: the size the image is shown at, in points.
    mutating func encode(_ image: UIImage, tint: CGColor?, size: CGSize) -> EncodedImage? {
        guard size.width >= 1, size.height >= 1 else { return nil }

        uses += 1
        let shrink = min(1, Constants.maximumSide / max(size.width, size.height))
        let target = CGSize(width: (size.width * shrink).rounded(.up), height: (size.height * shrink).rounded(.up))
        let key = Key(image: ObjectIdentifier(image), tint: tint, width: Int(target.width), height: Int(target.height))
        if var entry = entries[key] {
            entry.lastUse = uses
            entries[key] = entry
            return entry.encoded
        }

        let encoded = render(image, tint: tint, size: target)
        entries[key] = Entry(source: image, encoded: encoded, lastUse: uses)
        if entries.count > Constants.maximumEntries, let oldest = entries.min(by: { $0.value.lastUse < $1.value.lastUse }) {
            entries[oldest.key] = nil
        }
        return encoded
    }

    private func render(_ image: UIImage, tint: CGColor?, size: CGSize) -> EncodedImage? {
        let isOpaque = tint == nil && !image.isSymbolImage && image.cgImage?.isOpaque == true
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = isOpaque
        format.preferredRange = .standard

        let source = tint.map { image.withTintColor(UIColor(cgColor: $0), renderingMode: .alwaysOriginal) } ?? image
        let renderer = UIGraphicsImageRenderer(size: size, format: format)
        let draw: (UIGraphicsImageRendererContext) -> Void = { _ in source.draw(in: CGRect(origin: .zero, size: size)) }
        let encoded = isOpaque
            ? EncodedImage(mimeType: "image/jpeg", data: renderer.jpegData(withCompressionQuality: quality, actions: draw))
            : EncodedImage(mimeType: "image/png", data: renderer.pngData(actions: draw))
        return encoded.data.count <= Constants.maximumByteCount ? encoded : nil
    }
}

private extension CGImage {
    var isOpaque: Bool {
        switch alphaInfo {
        case .none, .noneSkipFirst, .noneSkipLast: return true
        default: return false
        }
    }
}
