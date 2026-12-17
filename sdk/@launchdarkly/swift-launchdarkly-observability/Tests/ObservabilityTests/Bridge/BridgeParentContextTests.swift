import Foundation
import Testing
import OpenTelemetryApi
@testable import LaunchDarklyOtel

struct BridgeParentContextTests {
    private let traceId = "4bf92f3577b34da6a3ce929d0e0e4736"
    private let spanId = "00f067aa0ba902b7"

    @Test("builds a sampled remote parent from hex IDs")
    func buildsRemoteParent() throws {
        let parent = try #require(bridgeParentContext(traceId: traceId, parentSpanId: spanId))

        #expect(parent.traceId.hexString == traceId)
        #expect(parent.spanId.hexString == spanId)
        #expect(parent.isRemote)
        #expect(parent.traceFlags.sampled)
    }

    @Test("returns nil when an ID is missing or invalid")
    func rejectsMissingOrInvalidIds() {
        #expect(bridgeParentContext(traceId: nil, parentSpanId: spanId) == nil)
        #expect(bridgeParentContext(traceId: traceId, parentSpanId: nil) == nil)
        #expect(bridgeParentContext(traceId: "", parentSpanId: spanId) == nil)
        #expect(bridgeParentContext(traceId: traceId, parentSpanId: "0000000000000000") == nil)
        #expect(bridgeParentContext(traceId: "00000000000000000000000000000000", parentSpanId: spanId) == nil)
    }

    @Test("upload interval defaults to the batch worker interval")
    func uploadIntervalDefault() {
        #expect(ObservabilityOptions().uploadInterval == BatchWorker.defaultInterval)
        #expect(ObservabilityOptions(uploadInterval: 10).uploadInterval == 10)
    }
}
