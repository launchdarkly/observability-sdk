import Foundation

/// A queue payload the event store can keep on disk, so that a later launch delivers it if this one does not.
///
/// A payload that does not conform is delivered from memory only, as before.
protocol PersistableEventPayload: EventQueueItemPayload {
    /// Names the payload's kind on disk, as its frame type. Never 0, which is a release, and never reused for a
    /// different shape: a later launch decodes a stored payload by this alone.
    static var persistedKind: UInt16 { get }

    func persistedData() throws -> Data
    init(persistedData: Data) throws
}

enum PersistedCoding {
    static func encode<T: Encodable>(_ value: T) throws -> Data {
        try JSONEncoder().encode(value)
    }

    static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        try JSONDecoder().decode(type, from: data)
    }
}
