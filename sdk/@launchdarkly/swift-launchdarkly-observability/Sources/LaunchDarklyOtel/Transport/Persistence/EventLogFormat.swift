import Foundation

/// The on-disk shape of a segment of stored events.
///
/// A segment opens with a magic and a format version, and holds a sequence of frames:
///
///     +- 4 bytes -+- 2 bytes -+     +- 2 bytes -+- 4 bytes -+- n bytes -+- 4 bytes -+
///     |   LDOB    |  version  | ... |   type    |  size (n) |  payload  |   CRC-32  |
///     +-----------+-----------+     +-----------+-----------+-----------+-----------+
///
/// The size prefix is what lets a reader tell a frame the writer finished from one it did not, without parsing the
/// payload. The checksum, over the type, the size and the payload, tells a finished frame from one the storage has
/// since damaged; a reader stops at either and keeps everything before it.
///
/// A frame is either an item, whose type is the payload kind (`PersistableEventPayload.persistedKind`), or a release.
/// Items are numbered by their position among the item frames of their segment, starting at zero; a release lists the
/// numbers of items delivered or dropped since they were written, so that a later launch does not send them again.
enum EventLogFormat {
    /// Bump this whenever the framing or the meaning of a frame changes.
    static let version: UInt16 = 1
    static let magic = Data("LDOB".utf8)
    static let fileHeaderSize = 6
    /// The type and the size, before a frame's payload.
    static let frameHeaderSize = 6
    /// The checksum, after a frame's payload.
    static let frameTrailerSize = 4
    static let frameOverhead = frameHeaderSize + frameTrailerSize
    /// The payload is the item numbers it releases, each a big-endian `UInt32`.
    static let releaseFrame: UInt16 = 0

    static var fileHeader: Data {
        var header = magic
        append(version, to: &header)
        return header
    }

    static func frame(type: UInt16, payload: Data) -> Data {
        frame(type: type, payloadParts: [payload])
    }

    /// A frame whose payload is `payloadParts` one after another, put straight into it rather than joined first.
    static func frame(type: UInt16, payloadParts: [Data]) -> Data {
        let size = payloadParts.reduce(0) { $0 + $1.count }
        var frame = Data(capacity: frameOverhead + size)
        append(type, to: &frame)
        append(UInt32(size), to: &frame)
        for part in payloadParts {
            frame.append(part)
        }
        let checksum = frame.withUnsafeBytes { Crc32.checksum($0) }
        append(checksum, to: &frame)
        return frame
    }

    /// A stored payload's resource part: its size, then the resource. A size of zero stands for none.
    static func resourcePrefix(_ resource: Data?) -> Data {
        var prefix = Data(capacity: 4)
        append(UInt32(resource?.count ?? 0), to: &prefix)
        return prefix
    }

    /// Splits a stored payload into its resource, nil where it has none, and the payload's own data.
    static func splitResource(_ payload: Data) -> (resource: Data?, data: Data)? {
        guard payload.count >= 4
        else { return nil }
        let size = Int(readUInt32(payload, at: 0))
        guard size <= payload.count - 4
        else { return nil }
        let start = payload.startIndex + 4
        let resource = size == 0 ? nil : payload.subdata(in: start..<start + size)
        return (resource, payload.subdata(in: start + size..<payload.endIndex))
    }

    static func releaseFrame(itemNumbers: [UInt32]) -> Data {
        var payload = Data(capacity: itemNumbers.count * 4)
        for number in itemNumbers {
            append(number, to: &payload)
        }
        return frame(type: releaseFrame, payload: payload)
    }

    static func itemNumbers(inRelease payload: Data) -> [UInt32] {
        stride(from: 0, to: payload.count - payload.count % 4, by: 4).map { readUInt32(payload, at: $0) }
    }

    struct Frame {
        let type: UInt16
        /// Where the payload is, as offsets into the segment.
        let payload: Range<Int>
    }

    struct Walk {
        let frames: [Frame]
        /// How much of the segment is whole frames. Shorter than the segment where the walk stopped at a frame that is
        /// torn or fails its checksum; anything appended later has to go here, not behind that frame.
        let intactLength: Int
    }

    /// Walks the frames of a segment, stopping at the first one that is not wholly there or fails its checksum. Nil
    /// where the segment is not one this version reads.
    static func walk(_ segment: Data) -> Walk? {
        guard segment.count >= fileHeaderSize,
              segment.prefix(magic.count) == magic,
              readUInt16(segment, at: magic.count) == version
        else { return nil }

        return segment.withUnsafeBytes { bytes -> Walk in
            var frames = [Frame]()
            var cursor = fileHeaderSize
            while cursor + frameOverhead <= bytes.count {
                let type = UInt16(bytes[cursor]) << 8 | UInt16(bytes[cursor + 1])
                let size = Int(readUInt32(bytes, at: cursor + 2))
                guard size <= bytes.count - cursor - frameOverhead
                else { break }
                let start = cursor + frameHeaderSize
                let end = start + size
                let checksum = Crc32.checksum(UnsafeRawBufferPointer(rebasing: bytes[cursor..<end]))
                guard checksum == readUInt32(bytes, at: end)
                else { break }

                frames.append(Frame(type: type, payload: start..<end))
                cursor = end + frameTrailerSize
            }
            return Walk(frames: frames, intactLength: cursor)
        }
    }

    private static func append(_ value: UInt16, to data: inout Data) {
        withUnsafeBytes(of: value.bigEndian) { data.append(contentsOf: $0) }
    }

    private static func append(_ value: UInt32, to data: inout Data) {
        withUnsafeBytes(of: value.bigEndian) { data.append(contentsOf: $0) }
    }

    private static func readUInt16(_ data: Data, at offset: Int) -> UInt16 {
        let start = data.startIndex + offset
        return UInt16(data[start]) << 8 | UInt16(data[start + 1])
    }

    private static func readUInt32(_ data: Data, at offset: Int) -> UInt32 {
        data.withUnsafeBytes { readUInt32($0, at: offset) }
    }

    private static func readUInt32(_ bytes: UnsafeRawBufferPointer, at offset: Int) -> UInt32 {
        UInt32(bytes[offset]) << 24 | UInt32(bytes[offset + 1]) << 16 | UInt32(bytes[offset + 2]) << 8 | UInt32(bytes[offset + 3])
    }
}

/// CRC-32 (IEEE 802.3), the one zlib's `crc32` computes.
enum Crc32 {
    private static let table: [UInt32] = (0..<256).map { index in
        var value = UInt32(index)
        for _ in 0..<8 {
            value = value & 1 == 1 ? 0xEDB8_8320 ^ (value >> 1) : value >> 1
        }
        return value
    }

    static func checksum(_ bytes: UnsafeRawBufferPointer) -> UInt32 {
        table.withUnsafeBufferPointer { table in
            var crc: UInt32 = 0xFFFF_FFFF
            for byte in bytes {
                crc = table[Int((crc ^ UInt32(byte)) & 0xFF)] ^ (crc >> 8)
            }
            return crc ^ 0xFFFF_FFFF
        }
    }
}
