import Testing
@testable import LaunchDarklySessionReplay
import CoreGraphics
#if canImport(UIKit)
import UIKit

struct FrameBufferPoolTests {
    private let size = CGSize(width: 120, height: 88)

    @Test("Pooled frame has the same pixels as a UIGraphicsImageRenderer frame")
    func matchesRendererOutput() throws {
        let scale: CGFloat = 2
        let pool = FrameBufferPool()
        let buffer = try #require(pool.acquire(size: size, scale: scale))
        buffer.draw { drawSample(into: $0) }
        let pooledImage = try #require(buffer.makeImage())

        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = false
        format.preferredRange = .standard
        let rendererImage = UIGraphicsImageRenderer(size: size, format: format).image { drawSample(into: $0.cgContext) }

        #expect(pooledImage.size == rendererImage.size)
        #expect(pooledImage.cgImage?.width == rendererImage.cgImage?.width)
        #expect(pooledImage.cgImage?.height == rendererImage.cgImage?.height)

        let signatures = TileSignatureManager()
        let frame = RawFrame(image: pooledImage, timestamp: 0, orientation: 0, areas: [], frameBuffer: buffer)
        let fromBuffer = try #require(signatures.compute(frame: frame))
        #expect(fromBuffer == signatures.compute(image: rendererImage))
        #expect(fromBuffer == signatures.compute(image: pooledImage))
    }

    @Test("Memory is reused and cleared once the buffer and its image are released")
    func reusesReleasedMemory() throws {
        let pool = FrameBufferPool()
        var firstAddress: UnsafeRawPointer?
        try autoreleasepool {
            let buffer = try #require(pool.acquire(size: size, scale: 1))
            firstAddress = buffer.baseAddress
            buffer.draw { _ in
                UIColor.red.setFill()
                UIRectFill(CGRect(origin: .zero, size: size))
            }
            _ = buffer.makeImage()
        }

        let reused = try #require(pool.acquire(size: size, scale: 1))
        #expect(reused.baseAddress == firstAddress)
        let bytes = UnsafeRawBufferPointer(start: reused.baseAddress, count: reused.bytesPerRow * reused.height)
        #expect(bytes.allSatisfy { $0 == 0 })
    }

    @Test("Memory is not handed out again while an image made from it is alive")
    func keepsMemoryWhileImageIsAlive() throws {
        let pool = FrameBufferPool()
        var image: UIImage?
        var firstAddress: UnsafeRawPointer?
        try autoreleasepool {
            let buffer = try #require(pool.acquire(size: size, scale: 1))
            firstAddress = buffer.baseAddress
            image = buffer.makeImage()
        }

        let other = try #require(pool.acquire(size: size, scale: 1))
        #expect(image != nil)
        #expect(other.baseAddress != firstAddress)
    }

    @Test("Memory is not handed out again while its context is alive")
    func keepsMemoryWhileContextIsAlive() throws {
        let pool = FrameBufferPool()
        var context: CGContext?
        var firstAddress: UnsafeRawPointer?
        try autoreleasepool {
            let buffer = try #require(pool.acquire(size: size, scale: 1))
            firstAddress = buffer.baseAddress
            buffer.draw { context = $0 }
        }

        let other = try #require(pool.acquire(size: size, scale: 1))
        #expect(other.baseAddress != firstAddress)

        withExtendedLifetime(context) {}
        autoreleasepool { context = nil }

        let reused = try #require(pool.acquire(size: size, scale: 1))
        #expect(reused.baseAddress == firstAddress)
    }

    private func drawSample(into context: CGContext) {
        UIColor.blue.setFill()
        UIRectFill(CGRect(x: 0, y: 0, width: size.width, height: 20))
        context.setFillColor(UIColor.green.cgColor)
        context.fill(CGRect(x: 10, y: 50, width: 30, height: 30))
        UIBezierPath(roundedRect: CGRect(x: 60, y: 30, width: 40, height: 20), cornerRadius: 4).fill()
    }
}

#endif
