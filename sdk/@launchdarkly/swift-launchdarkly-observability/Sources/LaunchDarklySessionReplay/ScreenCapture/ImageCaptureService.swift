#if canImport(UIKit)

import UIKit
import Darwin
import Foundation

public struct RawFrame {
    public let image: UIImage
    public let timestamp: TimeInterval
    public let orientation: Int
    public let areas: [OffsettedArea]
    /// The buffer `image` shares its pixels with, when it came from a `FrameBufferPool`.
    let frameBuffer: FrameBuffer?

    public init(image: UIImage, timestamp: TimeInterval, orientation: Int, areas: [OffsettedArea]) {
        self.init(image: image, timestamp: timestamp, orientation: orientation, areas: areas, frameBuffer: nil)
    }

    init(image: UIImage, timestamp: TimeInterval, orientation: Int, areas: [OffsettedArea], frameBuffer: FrameBuffer?) {
        self.image = image
        self.timestamp = timestamp
        self.orientation = orientation
        self.areas = areas
        self.frameBuffer = frameBuffer
    }
}

public protocol ImageCaptureServicing: AnyObject {
    @MainActor
    func captureRawFrame(yield: @escaping (RawFrame?) async -> Void)

    @MainActor
    func interuptCapture()
}

public final class ImageCaptureService: ImageCaptureServicing {
    private let maskingService = MaskApplier()
    private let maskCollector: MaskCollector
    private let maskStabilizer = MaskStabilizer()
    private let windowCaptureManager = WindowCaptureManager()
    private let frameBufferPool = FrameBufferPool()
    private let renderStrategy: SessionReplayOptions.RenderStrategy
    @MainActor
    private var shouldCapture = false
    
    private let scale: CGFloat
    
    public init(options: SessionReplayOptions) {
        maskCollector = MaskCollector(privacySettings: options.privacy)
        renderStrategy = options.renderStrategy
        scale = options.scale
    }
    
    // MARK: - Capture
    
    @MainActor
    public func captureUIImage(yield: @escaping (UIImage?) async -> Void) {
        captureRawFrame { frame in
            await yield(frame?.image)
        }
    }
    
    /// Capture as masked frame (must be on main thread).
    @MainActor
    public func captureRawFrame(yield: @escaping (RawFrame?) async -> Void) {
#if os(iOS)
        let orientation = UIDevice.current.orientation.isLandscape ? 1 : 0
#else
        let orientation = 0
#endif
        let timestamp = Date().timeIntervalSince1970
        let windows = windowCaptureManager.allWindowsInZOrder()
        let enclosingBounds = windowCaptureManager.minimalBoundsEnclosingWindows(windows)
        guard let frameBuffer = frameBufferPool.acquire(size: enclosingBounds.size, scale: scale) else {
            Task { await yield(nil) }
            return
        }
        
        let maskOperationsBefore = windows.map { maskCollector.collectViewMasks(in: $0, window: $0)  }
        frameBuffer.draw { context in
            windowCaptureManager.drawWindows(windows, into: context, bounds: enclosingBounds, afterScreenUpdates: false, renderStrategy: renderStrategy)
        }
      
        shouldCapture = true // can be set to false from external class to stop capturing work early
        DispatchQueue.main.async { [weak self, weak maskCollector] in
            // Move collecting masks after to the next tick. This second pass is
            // also the safety net for content that appears during capture (e.g.
            // an instantly-shown dialog): it is absent from `before` but present
            // in `after`, so the counts differ and the frame is dropped instead
            // of leaking unmasked. So we must NOT skip it when `before` is empty.
            guard let self, let maskCollector, shouldCapture else { return }

            let hasMasks = maskOperationsBefore.contains(where: { !$0.maskOperations.isEmpty })
            if (hasMasks) {
                CATransaction.flush()
            }

            let maskOperationsAfter = windows.map { maskCollector.collectViewMasks(in: $0, window: $0)  }
            
            Task {
                guard maskOperationsBefore.count == maskOperationsAfter.count else {
                    await yield(nil)
                    return
                }
                
                var applyOperations = [[(MaskOperation, MaskOperation?)]]()
                var areas = [OffsettedArea]()
                for (before, after) in zip(maskOperationsBefore, maskOperationsAfter) {
                    if let newOperations = self.maskStabilizer.duplicateUnsimilar(before: before.maskOperations, after: after.maskOperations) {
                        areas.append(contentsOf: before.offsetRects)
                        applyOperations.append(newOperations)
                    } else {
                        // drop the frame, movement was bigger than mask itself
                        await yield(nil)
                        return
                    }
                }
                
                frameBuffer.draw { context in
                    self.maskingService.applyViewMasks(context: context, operations: applyOperations.flatMap { $0 })
                }
                guard let image = frameBuffer.makeImage() else {
                    await yield(nil)
                    return
                }

                await yield(RawFrame(image: image, timestamp: timestamp, orientation: orientation, areas: areas, frameBuffer: frameBuffer))
            }
        }
    }

    @MainActor
    public func interuptCapture() {
        shouldCapture = false
        frameBufferPool.drain()
    }
}

#if DEBUG
// MARK: - Thread CPU Time
private extension ImageCaptureService {
    /// Measure CPU and wall-clock time for work executed on the current thread.
    /// Returns the closure result alongside CPU and wall elapsed seconds.
    func measureCurrentThreadCPUTime<T>(_ work: () -> T) -> (result: T, cpu: TimeInterval, wall: TimeInterval) {
        let cpuStart = currentThreadCPUTimeSeconds()
        let wallStart = CFAbsoluteTimeGetCurrent()
        let result = work()
        let wallEnd = CFAbsoluteTimeGetCurrent()
        let cpuEnd = currentThreadCPUTimeSeconds()
        return (result, cpuEnd - cpuStart, wallEnd - wallStart)
    }
    
    func currentThreadCPUTimeSeconds() -> TimeInterval {
        let thread: thread_act_t = mach_thread_self()
        defer { mach_port_deallocate(mach_task_self_, thread) }
        
        var info = thread_basic_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<thread_basic_info_data_t>.size / MemoryLayout<integer_t>.size)
        
        let result: kern_return_t = withUnsafeMutablePointer(to: &info) { infoPtr in
            infoPtr.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { intPtr in
                thread_info(thread, thread_flavor_t(THREAD_BASIC_INFO), intPtr, &count)
            }
        }
        
        guard result == KERN_SUCCESS else { return 0 }
        
        let user = info.user_time
        let sys = info.system_time
        let seconds = Double(user.seconds + sys.seconds)
        let microseconds = Double(user.microseconds + sys.microseconds)
        return seconds + (microseconds / 1_000_000)
    }
}
#endif

#endif
