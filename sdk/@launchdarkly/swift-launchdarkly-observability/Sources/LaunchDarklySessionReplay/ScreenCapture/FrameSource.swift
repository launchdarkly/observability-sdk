import UIKit
import LaunchDarklyObservability

/// Turns a captured frame into what gets queued, or into nothing when there is nothing new to send.
typealias FrameEncoding = (_ sessionId: String) async -> (any EventQueueItemPayload)?

/// Captures the screen in one of the ways `SessionReplayOptions.CaptureMode` offers. `CaptureManager` decides when.
protocol FrameSource: AnyObject {
    /// - Parameter completion: called once the screen has been read, which is when the next capture may start. Encoding is
    ///   left to the closure it receives, or `nil` if the frame was dropped.
    @MainActor
    func captureFrame(completion: @escaping (FrameEncoding?) async -> Void)

    @MainActor
    func interruptCapture()
}

final class ImageFrameSource: FrameSource {
    private let captureService: ImageCaptureServicing
    private let exportDiffManager: ExportDiffManager
    private let debugFrameWriter = false
    private let rawFrameWriter: RawFrameWriter?

    init(captureService: ImageCaptureServicing,
         compression: SessionReplayOptions.CompressionMethod,
         scale: CGFloat,
         imageQuality: CGFloat) {
        self.captureService = captureService
        self.exportDiffManager = ExportDiffManager(compression: compression, scale: scale, imageQuality: imageQuality)
        self.rawFrameWriter = debugFrameWriter ? (try? RawFrameWriter()) : nil
    }

    func captureFrame(completion: @escaping (FrameEncoding?) async -> Void) {
        captureService.captureRawFrame { rawFrame in
            guard let rawFrame else {
                await completion(nil)
                return
            }
            await completion { sessionId in
                try? self.rawFrameWriter?.write(rawFrame: rawFrame)
                return self.exportDiffManager.exportFrame(from: rawFrame).map {
                    ImageItemPayload(exportFrame: $0, sessionId: sessionId)
                }
            }
        }
    }

    func interruptCapture() {
        captureService.interuptCapture()
    }
}

final class HierarchyFrameSource: FrameSource {
    private let privacySettings: PrivacySettings
    @MainActor private lazy var recorder = ViewHierarchyRecorder(privacySettings: privacySettings)
    private let encoder: HierarchyFrameEncoder
    private let windowCaptureManager = WindowCaptureManager()

    init(options: SessionReplayOptions) {
        privacySettings = options.privacy
        encoder = HierarchyFrameEncoder(scale: options.scale, imageQuality: options.imageQuality)
    }

    func captureFrame(completion: @escaping (FrameEncoding?) async -> Void) {
        let windows = windowCaptureManager.allWindowsInZOrder()
        guard !windows.isEmpty else {
            Task { await completion(nil) }
            return
        }
#if os(iOS)
        let orientation = UIDevice.current.orientation.isLandscape ? 1 : 0
#else
        let orientation = 0
#endif
        // Layout, content and masks are read in one go, so they cannot disagree the way a screenshot and its masks can.
        let capture = HierarchyCapture(windows: recorder.record(windows: windows),
                                       bounds: windowCaptureManager.minimalBoundsEnclosingWindows(windows),
                                       timestamp: Date().timeIntervalSince1970,
                                       orientation: orientation)
        Task.detached(priority: .utility) { [encoder] in
            await completion { sessionId in await encoder.encode(capture, sessionId: sessionId) }
        }
    }

    /// Nothing to interrupt: a capture is over by the time `captureFrame` returns.
    func interruptCapture() {}
}

struct HierarchyCapture {
    var windows: [ViewSnapshot]
    var bounds: CGRect
    var timestamp: TimeInterval
    var orientation: Int
}

actor HierarchyFrameEncoder {
    private enum Constants {
        /// An unchanged screen is queued again after this long. The exporter sends nothing for it, unless the player never
        /// got the previous one: the queue may have been full, or the backend may have refused it.
        static let refreshInterval: TimeInterval = 10
    }

    private var builder: ReplayNodeBuilder
    private var last: HierarchyItemPayload?

    init(scale: CGFloat, imageQuality: CGFloat) {
        builder = ReplayNodeBuilder(images: HierarchyImageEncoder(scale: scale, quality: imageQuality))
    }

    func encode(_ capture: HierarchyCapture, sessionId: String) -> HierarchyItemPayload? {
        // Captures are encoded in tasks of their own, which may overtake each other.
        if let last, capture.timestamp <= last.timestamp { return nil }

        let frame = HierarchyFrame(root: builder.makePage(capture.windows, bounds: capture.bounds),
                                   size: capture.bounds.size,
                                   timestamp: capture.timestamp,
                                   orientation: capture.orientation)
        if let last, last.sessionId == sessionId, last.frame.root == frame.root, last.frame.size == frame.size,
           capture.timestamp - last.timestamp < Constants.refreshInterval {
            return nil
        }

        let payload = HierarchyItemPayload(frame: frame, sessionId: sessionId, previous: last)
        last = payload
        return payload
    }
}
