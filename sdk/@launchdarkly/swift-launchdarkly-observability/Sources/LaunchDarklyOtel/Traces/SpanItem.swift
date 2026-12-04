import Foundation
import OpenTelemetrySdk

struct SpanItem: EventQueueItemPayload {
    var exporterClass: AnyClass {
        OtlpTraceEventExporter.self
    }
    
    let spanData: SpanData
    var timestamp: TimeInterval
    
    init(spanData: SpanData) {
        self.spanData = spanData
        self.timestamp = spanData.endTime.timeIntervalSince1970
    }
    
    func cost() -> Int {
        300 + spanData.events.count * 100 + spanData.attributes.count * 100
    }
}

extension SpanItem: PersistableEventPayload {
    static let persistedKind: UInt16 = 2

    func persistedData() throws -> Data {
        try PersistedCoding.encode(spanData)
    }

    init(persistedData: Data) throws {
        self.init(spanData: try PersistedCoding.decode(SpanData.self, from: persistedData))
    }
}
