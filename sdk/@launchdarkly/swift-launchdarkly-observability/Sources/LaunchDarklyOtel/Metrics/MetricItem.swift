import Foundation
import OpenTelemetrySdk

struct MetricItem: EventQueueItemPayload {
    var exporterClass: AnyClass {
        OtlpMetricEventExporter.self
    }
    
    let metricData: OpenTelemetrySdk.MetricData
    var timestamp: TimeInterval
    
    func cost() -> Int {
        300 + metricData.data.points.count * 100
    }
}

extension MetricItem: PersistableEventPayload {
    private struct Stored: Codable {
        let metricData: OpenTelemetrySdk.MetricData
        let timestamp: TimeInterval
    }

    static let persistedKind: UInt16 = 3

    func persistedData() throws -> Data {
        try PersistedCoding.encode(Stored(metricData: metricData, timestamp: timestamp))
    }

    init(persistedData: Data) throws {
        let stored = try PersistedCoding.decode(Stored.self, from: persistedData)
        self.init(metricData: stored.metricData, timestamp: stored.timestamp)
    }
}
