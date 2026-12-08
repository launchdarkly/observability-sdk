import Foundation
import OpenTelemetrySdk

public struct LogItem: EventQueueItemPayload {
    public var exporterClass: AnyClass {
        OtlpLogExporter.self
    }
    
    public let log: ReadableLogRecord

    public init(log: ReadableLogRecord) {
        self.log = log
    }

    
    public func cost() -> Int {
        300 + log.attributes.count * 100
    }
    
    public var timestamp: TimeInterval  {
        log.timestamp.timeIntervalSince1970
    }
}

extension LogItem: PersistableEventPayload {
    static let persistedKind: UInt16 = 1

    var persistedResource: Resource? {
        log.resource
    }

    func persistedData() throws -> Data {
        try PersistedCoding.encode(log.withResource(PersistedCoding.omittedResource))
    }

    init(persistedData: Data, resource: Resource?) throws {
        let log = try PersistedCoding.decode(ReadableLogRecord.self, from: persistedData)
        self.init(log: resource.map { log.withResource($0) } ?? log)
    }
}

private extension ReadableLogRecord {
    func withResource(_ resource: Resource) -> ReadableLogRecord {
        ReadableLogRecord(resource: resource,
                          instrumentationScopeInfo: instrumentationScopeInfo,
                          timestamp: timestamp,
                          observedTimestamp: observedTimestamp,
                          spanContext: spanContext,
                          severity: severity,
                          body: body,
                          attributes: attributes,
                          eventName: eventName)
    }
}
