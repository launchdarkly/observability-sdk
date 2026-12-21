import Foundation
import OSLog

public struct SessionReplayOptions {
    
    public struct PrivacyOptions {
        public var maskTextInputs: Bool
        public var maskWebViews: Bool
        public var maskLabels: Bool
        public var maskImages: Bool
        
        public var maskUIViews: [AnyClass]
        public var unmaskUIViews: [AnyClass]
        public var ignoreUIViews: [AnyClass]
        
        public var maskAccessibilityIdentifiers: [String]
        public var unmaskAccessibilityIdentifiers: [String]
        public var ignoreAccessibilityIdentifiers: [String]
        
        public var minimumAlpha: CGFloat
        
        public init(maskTextInputs: Bool = true,
                    maskWebViews: Bool = false,
                    maskLabels: Bool = false,
                    maskImages: Bool = false,
                    maskUIViews: [AnyClass] = [],
                    unmaskUIViews: [AnyClass] = [],
                    ignoreUIViews: [AnyClass] = [],
                    maskAccessibilityIdentifiers: [String] = [],
                    unmaskAccessibilityIdentifiers: [String] = [],
                    ignoreAccessibilityIdentifiers: [String] = [],
                    minimumAlpha: CGFloat = 0.02) {
            self.maskTextInputs = maskTextInputs
            self.maskWebViews = maskWebViews
            self.maskLabels = maskLabels
            self.maskImages = maskImages
            self.maskUIViews = maskUIViews
            self.unmaskUIViews = unmaskUIViews
            self.ignoreUIViews = ignoreUIViews
            self.maskAccessibilityIdentifiers = maskAccessibilityIdentifiers
            self.unmaskAccessibilityIdentifiers = unmaskAccessibilityIdentifiers
            self.ignoreAccessibilityIdentifiers = ignoreAccessibilityIdentifiers
            self.minimumAlpha = minimumAlpha
        }
    }
    
    /// How the screen is recorded.
    public enum CaptureMode {
        /// Screenshots, with masks drawn over them.
        case image
        /// The views themselves: their shapes, text and images, sent once and then updated as they change. Text the
        /// privacy settings leave visible is stored as readable text rather than as pixels.
        ///
        /// Content that only exists as pixels, such as SwiftUI text, custom drawing, video and web pages, shows as a
        /// placeholder.
        case viewHierarchy(ViewHierarchyOptions = .init())
    }

    /// Settings for ``CaptureMode/viewHierarchy(_:)``.
    public struct ViewHierarchyOptions {
        public init() {}
    }
    
    public enum CompressionMethod {
        case screenImage
        case overlayTiles(layers: Int = 10, backtracking: Bool = true)
    }
    
    public enum RenderStrategy {
        case drawHierarchy
        case drawLayers
    }
    
    public var isEnabled: Bool
    /// Probability from `0.0` to `1.0` that Session Replay starts when enabled.
    /// Values less than or equal to zero never start; values greater than or equal to one always start.
    public var sampleRate: Double
    /// How the screen is recorded. Defaults to ``CaptureMode/image``.
    public var captureMode: CaptureMode
    /// How screenshots are sent. Only used by ``CaptureMode/image``.
    public var compression: CompressionMethod = .overlayTiles()
    /// Target capture rate in frames per second.
    public var frameRate: Double
    /// Render scale applied when capturing frames. Usually from 1-4, where
    /// `1` = 160 DPI. Higher values capture at greater resolution. Defaults to `1.0`.
    public var scale: CGFloat
    /// JPEG encoding quality from `0.0` (lowest quality, smallest payload) to `1.0`
    /// (highest quality, largest payload). Values outside this range are clamped.
    /// Defaults to `0.3`.
    public var imageQuality: CGFloat
    public var renderStrategy: RenderStrategy
    public var serviceName: String
    public var privacy = PrivacyOptions()
    public var log: OSLog
    
    public init(isEnabled: Bool = true,
                sampleRate: Double = 1.0,
                serviceName: String = "sessionreplay-swift",
                privacy: PrivacyOptions = PrivacyOptions(),
                compression: CompressionMethod = .overlayTiles(),
                frameRate: Double = 1.0,
                scale: CGFloat = 1.0,
                imageQuality: CGFloat = 0.3,
                renderStrategy: RenderStrategy = .drawHierarchy,
                captureMode: CaptureMode = .image,
                log: OSLog = OSLog(subsystem: "com.launchdarkly", category: "LaunchDarklySessionReplayPlugin")) {
        self.isEnabled = isEnabled
        self.sampleRate = sampleRate
        self.serviceName = serviceName
        self.privacy = privacy
        self.compression = compression
        self.frameRate = frameRate
        self.scale = scale
        self.imageQuality = imageQuality
        self.renderStrategy = renderStrategy
        self.captureMode = captureMode
        self.log = log
    }
}
