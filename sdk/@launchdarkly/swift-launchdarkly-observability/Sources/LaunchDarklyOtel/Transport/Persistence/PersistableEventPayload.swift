import Foundation
import OpenTelemetrySdk

/// A queue payload the event store can keep on disk, so that a later launch delivers it if this one does not.
///
/// A payload that does not conform is delivered from memory only, as before.
protocol PersistableEventPayload: EventQueueItemPayload {
    /// Names the payload's kind on disk, as its frame type. Never 0, which is a release, and never reused for a
    /// different shape: a later launch decodes a stored payload by this alone.
    static var persistedKind: UInt16 { get }

    /// The resource kept beside the payload's data rather than in it, so that a commit encodes each resource once and
    /// the payloads a later launch reads back share one copy of it. Nil where the data holds its own.
    var persistedResource: Resource? { get }

    /// The payload's data, without `persistedResource`.
    func persistedData() throws -> Data
    init(persistedData: Data, resource: Resource?) throws
}

/// The JSON coding of stored payloads, with one encoder and one decoder, since the store codes on one queue only.
enum PersistedCoding {
    private static let encoder = JSONEncoder()
    private static let decoder = JSONDecoder()

    static func encode<T: Encodable>(_ value: T) throws -> Data {
        try encoder.encode(value)
    }

    static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        try decoder.decode(type, from: data)
    }

    /// Stands in for a resource kept beside a payload's data.
    static let omittedResource = Resource(attributes: [:])
}
