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

    var persistedResource: Resource? {
        spanData.resource
    }

    func persistedData() throws -> Data {
        var data = spanData
        data.settingResource(PersistedCoding.omittedResource)
        return try PersistedCoding.encode(data)
    }

    init(persistedData: Data, resource: Resource?) throws {
        var data = try PersistedCoding.decode(SpanData.self, from: persistedData)
        if let resource {
            data.settingResource(resource)
        }
        self.init(spanData: data)
    }
}
