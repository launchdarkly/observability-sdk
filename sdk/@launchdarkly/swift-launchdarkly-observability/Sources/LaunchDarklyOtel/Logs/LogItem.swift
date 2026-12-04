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

    func persistedData() throws -> Data {
        try PersistedCoding.encode(log)
    }

    init(persistedData: Data) throws {
        self.init(log: try PersistedCoding.decode(ReadableLogRecord.self, from: persistedData))
    }
}
