import Foundation
import Testing
@testable import LaunchDarklyOtel

struct EventLogFormatTests {
    private func segment(_ payloads: [Data], type: UInt16 = 1) -> Data {
        var segment = EventLogFormat.fileHeader
        for payload in payloads {
            segment.append(EventLogFormat.frame(type: type, payload: payload))
        }
        return segment
    }

    private func payloads(in segment: Data) -> [Data]? {
        EventLogFormat.walk(segment)?.frames.map { segment.subdata(in: $0.payload) }
    }

    @Test("CRC-32 is the IEEE one zlib computes")
    func crcMatchesTheCheckValue() {
        let checksum = Data("123456789".utf8).withUnsafeBytes { Crc32.checksum($0) }
        #expect(checksum == 0xCBF4_3926)
    }

    @Test("A frame is its type, size, payload and the checksum of all three, big-endian")
    func frameLayout() {
        let frame = EventLogFormat.frame(type: 1, payload: Data("{}".utf8))
        #expect(Array(frame.prefix(8)) == [0x00, 0x01, 0x00, 0x00, 0x00, 0x02, 0x7B, 0x7D])
        let checksum = frame.prefix(8).withUnsafeBytes { Crc32.checksum($0) }
        #expect(Array(frame.suffix(4)) == [UInt8(checksum >> 24), UInt8(checksum >> 16 & 0xFF), UInt8(checksum >> 8 & 0xFF), UInt8(checksum & 0xFF)])
    }

    @Test("Frames read back in the order they were written")
    func roundTrip() {
        let written = [Data("a".utf8), Data("bb".utf8), Data("ccc".utf8)]
        let file = segment(written)
        #expect(payloads(in: file) == written)
        #expect(EventLogFormat.walk(file)?.intactLength == file.count)
    }

    @Test("A torn last frame leaves every earlier one")
    func tornTail() throws {
        let file = segment([Data("first".utf8), Data("second".utf8)]).dropLast(3)
        let walk = try #require(EventLogFormat.walk(Data(file)))
        #expect(payloads(in: Data(file)) == [Data("first".utf8)])
        #expect(walk.intactLength == EventLogFormat.fileHeaderSize + EventLogFormat.frameOverhead + 5)
    }

    @Test("A frame failing its checksum ends the walk")
    func flippedBit() {
        var file = segment([Data("first".utf8), Data("second".utf8)])
        file[file.count - 6] ^= 0x01
        #expect(payloads(in: file) == [Data("first".utf8)])
    }

    @Test("A segment of another format or version is not read")
    func unreadable() {
        var file = segment([Data("a".utf8)])
        file[0] = UInt8(ascii: "X")
        #expect(EventLogFormat.walk(file) == nil)

        var version = segment([Data("a".utf8)])
        version[5] = 2
        #expect(EventLogFormat.walk(version) == nil)
        #expect(EventLogFormat.walk(Data()) == nil)
    }

    @Test("A release frame carries the item numbers it releases")
    func releaseFrame() throws {
        var file = EventLogFormat.fileHeader
        file.append(EventLogFormat.releaseFrame(itemNumbers: [0, 7, 70_000]))
        let frame = try #require(EventLogFormat.walk(file)?.frames.first)
        #expect(frame.type == EventLogFormat.releaseFrame)
        #expect(EventLogFormat.itemNumbers(inRelease: file.subdata(in: frame.payload)) == [0, 7, 70_000])
    }

    @Test("A payload's resource is stored before it, and read back apart from it")
    func resourceBeside() throws {
        let resource = Data("{\"r\":1}".utf8)
        let data = Data("{\"d\":2}".utf8)
        let stored = try #require(EventLogFormat.splitResource(EventLogFormat.resourcePrefix(resource) + resource + data))
        #expect(stored.resource == resource)
        #expect(stored.data == data)

        let without = try #require(EventLogFormat.splitResource(EventLogFormat.resourcePrefix(nil) + data))
        #expect(without.resource == nil)
        #expect(without.data == data)

        #expect(EventLogFormat.splitResource(Data([1, 0])) == nil)
        #expect(EventLogFormat.splitResource(EventLogFormat.resourcePrefix(resource) + Data("{".utf8)) == nil)
    }
}
