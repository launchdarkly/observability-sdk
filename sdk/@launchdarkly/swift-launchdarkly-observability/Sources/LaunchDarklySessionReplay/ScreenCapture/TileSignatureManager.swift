import UIKit
import SessionReplayC

public final class TileSignatureManager {
    public struct UniqueCounts {
        public var uniqueImages: Int
        public var uniqueTiles: Int
    }

    private var cBuffer: UnsafeMutablePointer<TileHashResult>?
    private var cBufferCapacity = 0

    deinit {
        cBuffer?.deallocate()
    }

    public init() {}

    public func computeUniqueCounts(images: [UIImage]) -> UniqueCounts {
        var imageSet = Set<ImageSignature>()
        var tileSet = Set<TileSignature>()
        for image in images {
            if let sig = compute(image: image) {
                imageSet.insert(sig)
                tileSet.formUnion(sig.tileSignatures)
            }
        }
        return UniqueCounts(uniqueImages: imageSet.count, uniqueTiles: tileSet.count)
    }

    func compute(frame: RawFrame) -> ImageSignature? {
        guard let frameBuffer = frame.frameBuffer else {
            return compute(image: frame.image)
        }
        return compute(pixels: frameBuffer.baseAddress,
                       width: frameBuffer.width,
                       height: frameBuffer.height,
                       bytesPerRow: frameBuffer.bytesPerRow)
    }

    func compute(image: UIImage) -> ImageSignature? {
        guard let cgImage = image.cgImage else { return nil }
        return compute(cgImage: cgImage)
    }

    func compute(cgImage: CGImage) -> ImageSignature? {
        guard cgImage.width > 0, cgImage.height > 0 else { return nil }

        // `CGDataProvider.data` returns a copy of the pixels.
        guard let data = cgImage.dataProvider?.data,
              let ptr = CFDataGetBytePtr(data) else { return nil }

        return withExtendedLifetime(data) {
            compute(pixels: UnsafeRawPointer(ptr),
                    width: cgImage.width,
                    height: cgImage.height,
                    bytesPerRow: cgImage.bytesPerRow)
        }
    }

    private func compute(pixels: UnsafeRawPointer, width: Int, height: Int, bytesPerRow: Int) -> ImageSignature? {
        guard width > 0, height > 0 else { return nil }

        let layout = tile_compute_layout(Int32(width), Int32(height))
        let rows = Int(layout.rows)
        let columns = Int(layout.columns)
        let totalTiles = rows * columns

        if totalTiles > cBufferCapacity {
            cBuffer?.deallocate()
            cBuffer = .allocate(capacity: totalTiles)
            cBufferCapacity = totalTiles
        }
        let buf = cBuffer!

        tile_compute_all(pixels,
                         Int32(width), Int32(height),
                         Int32(bytesPerRow),
                         layout,
                         buf)

        var tileAccHash = 0
        let tileSignatures = [TileSignature](unsafeUninitializedCapacity: totalTiles) { buffer, count in
            for i in 0..<totalTiles {
                let r = buf[i]
                let sig = TileSignature(hashLo: r.hashLo, hashHi: r.hashHi)
                buffer[i] = sig
                tileAccHash = ImageSignature._accumulateTile(tileAccHash, sig)
            }
            count = totalTiles
        }

        return ImageSignature(rows: rows, columns: columns,
                              tileWidth: Int(layout.tileWidth), tileHeight: Int(layout.tileHeight),
                              tileSignatures: tileSignatures, tileAccHash: tileAccHash)
    }
}
