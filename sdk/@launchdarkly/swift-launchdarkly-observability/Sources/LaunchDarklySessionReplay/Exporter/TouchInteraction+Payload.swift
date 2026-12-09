import Foundation
import LaunchDarklyObservability
import Common

extension TouchInteraction: EventQueueItemPayload {
    public var exporterClass: AnyClass {
        SessionReplayExporter.self
    }
    
    public func cost() -> Int {
        300
    }
}
