import Testing
@testable import LaunchDarklySessionReplay

struct SessionReplayOptionsTests {
    @Test("frameRate defaults to one frame per second")
    func frameRateDefaultsToOne() {
        #expect(SessionReplayOptions().frameRate == 1.0)
    }

    @Test("renderStrategy defaults to drawHierarchy")
    func renderStrategyDefaultsToDrawHierarchy() {
        #expect(SessionReplayOptions().renderStrategy == .drawHierarchy)
    }

    @Test("frameRate and renderStrategy can be configured")
    func frameRateAndRenderStrategyAreConfigurable() {
        let options = SessionReplayOptions(frameRate: 2.0, renderStrategy: .drawLayers)
        #expect(options.frameRate == 2.0)
        #expect(options.renderStrategy == .drawLayers)
    }

    @Test("imageQuality defaults to thirty percent")
    func imageQualityDefaultsToThirtyPercent() {
        #expect(SessionReplayOptions().imageQuality == 0.3)
    }

    @Test("imageQuality can be configured")
    func imageQualityIsConfigurable() {
        #expect(SessionReplayOptions(imageQuality: 0.75).imageQuality == 0.75)
    }

    @Test("captureMode defaults to screenshots")
    func captureModeDefaultsToImage() {
        guard case .image = SessionReplayOptions().captureMode else {
            Issue.record("Recording the view hierarchy has to be opted into")
            return
        }
    }
}
