#if canImport(UIKit)

import UIKit

/// Hands out bitmap contexts whose pixel memory is reused from one capture to the next, instead of
/// every capture allocating a fresh screen-sized bitmap.
///
/// Memory goes back to the pool once its `FrameBuffer` and every image made from it are released.
final class FrameBufferPool: @unchecked Sendable {
    private let lock = NSLock()
    private var available = [PixelStorage]()
    private let maxPooled: Int

    init(maxPooled: Int = 2) {
        self.maxPooled = maxPooled
    }

    func acquire(size: CGSize, scale: CGFloat) -> FrameBuffer? {
        let width = Int((size.width * scale).rounded(.up))
        let height = Int((size.height * scale).rounded(.up))
        guard width > 0, height > 0 else { return nil }
        let bytesPerRow = width * FrameBuffer.bytesPerPixel
        let byteCount = bytesPerRow * height

        guard let storage = takeStorage(minimumByteCount: byteCount) ?? PixelStorage(byteCount: byteCount) else {
            return nil
        }
        if storage.needsClear {
            memset(storage.data, 0, byteCount)
            storage.needsClear = false
        }
        // The context owns the lease, so the memory can't be freed or reused while anything still
        // holds the context.
        let lease = StorageLease(storage: storage, pool: self)
        let leaseInfo = Unmanaged.passRetained(lease)
        guard let context = CGContext(data: storage.data,
                                      width: width,
                                      height: height,
                                      bitsPerComponent: 8,
                                      bytesPerRow: bytesPerRow,
                                      space: FrameBuffer.colorSpace,
                                      bitmapInfo: FrameBuffer.bitmapInfo.rawValue,
                                      releaseCallback: { info, _ in
                                          guard let info else { return }
                                          let lease = Unmanaged<StorageLease>.fromOpaque(info).takeRetainedValue()
                                          lease.end()
                                      },
                                      releaseInfo: leaseInfo.toOpaque()) else {
            // It's undocumented whether a failed init runs the callback; only clean up if it didn't.
            if !lease.hasEnded {
                lease.end()
                leaseInfo.release()
            }
            return nil
        }
        return FrameBuffer(data: storage.data,
                           context: context,
                           width: width,
                           height: height,
                           bytesPerRow: bytesPerRow,
                           scale: scale)
    }

    /// Frees the memory kept for reuse. Buffers still in use come back to the pool when released.
    func drain() {
        lock.lock()
        available.removeAll()
        lock.unlock()
    }

    fileprivate func recycle(_ storage: PixelStorage) {
        lock.lock()
        defer { lock.unlock() }
        guard available.count < maxPooled else { return }
        storage.needsClear = true
        available.append(storage)
    }

    private func takeStorage(minimumByteCount: Int) -> PixelStorage? {
        lock.lock()
        defer { lock.unlock() }
        var best: Int?
        for (index, storage) in available.enumerated() where storage.byteCount >= minimumByteCount {
            if best.map({ storage.byteCount < available[$0].byteCount }) ?? true {
                best = index
            }
        }
        return best.map { available.remove(at: $0) }
    }
}

/// A premultiplied sRGB BGRA bitmap context, set up like `UIGraphicsImageRenderer`'s: origin at the
/// top left and one unit per point.
final class FrameBuffer {
    static let bytesPerPixel = 4
    static let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
    static let bitmapInfo = CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue
                                         | CGBitmapInfo.byteOrder32Little.rawValue)

    let width: Int
    let height: Int
    let bytesPerRow: Int
    let scale: CGFloat
    private let context: CGContext
    /// Valid for as long as `context` is alive, which returns the memory to the pool when destroyed.
    private let data: UnsafeMutableRawPointer

    var baseAddress: UnsafeRawPointer { UnsafeRawPointer(data) }

    fileprivate init(data: UnsafeMutableRawPointer,
                     context: CGContext,
                     width: Int,
                     height: Int,
                     bytesPerRow: Int,
                     scale: CGFloat) {
        self.data = data
        self.context = context
        self.width = width
        self.height = height
        self.bytesPerRow = bytesPerRow
        self.scale = scale
        context.translateBy(x: 0, y: CGFloat(height))
        context.scaleBy(x: scale, y: -scale)
    }

    /// Runs `body` with the buffer's context also pushed as the current UIKit context, which is where
    /// UIKit drawing such as `drawHierarchy(in:afterScreenUpdates:)` and `UIColor.setFill()` goes.
    func draw(_ body: (CGContext) -> Void) {
        context.saveGState()
        UIGraphicsPushContext(context)
        body(context)
        UIGraphicsPopContext()
        context.restoreGState()
    }

    /// An image that shares the buffer's memory rather than copying it, so nothing may draw into the
    /// buffer while the image or any image cropped from it is alive.
    func makeImage() -> UIImage? {
        // The provider keeps this buffer alive until CoreGraphics drops the last image using it.
        let info = Unmanaged.passRetained(self).toOpaque()
        guard let provider = CGDataProvider(dataInfo: info,
                                            data: data,
                                            size: bytesPerRow * height,
                                            releaseData: { info, _, _ in
                                                guard let info else { return }
                                                Unmanaged<FrameBuffer>.fromOpaque(info).release()
                                            }),
              let cgImage = CGImage(width: width,
                                    height: height,
                                    bitsPerComponent: 8,
                                    bitsPerPixel: 8 * Self.bytesPerPixel,
                                    bytesPerRow: bytesPerRow,
                                    space: Self.colorSpace,
                                    bitmapInfo: Self.bitmapInfo,
                                    provider: provider,
                                    decode: nil,
                                    shouldInterpolate: false,
                                    intent: .defaultIntent) else {
            return nil
        }
        return UIImage(cgImage: cgImage, scale: scale, orientation: .up)
    }
}

/// A context's hold on pooled memory, ended when CoreGraphics destroys that context.
private final class StorageLease {
    private let storage: PixelStorage
    private let pool: FrameBufferPool
    private(set) var hasEnded = false

    init(storage: PixelStorage, pool: FrameBufferPool) {
        self.storage = storage
        self.pool = pool
    }

    func end() {
        hasEnded = true
        pool.recycle(storage)
    }
}

private final class PixelStorage {
    let data: UnsafeMutableRawPointer
    let byteCount: Int
    var needsClear = false

    init?(byteCount: Int) {
        guard let data = calloc(byteCount, 1) else { return nil }
        self.data = data
        self.byteCount = byteCount
    }

    deinit {
        free(data)
    }
}

#endif
