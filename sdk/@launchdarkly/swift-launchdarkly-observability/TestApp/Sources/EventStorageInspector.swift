import Foundation

/// What the SDK has left in this app's event directory: the segments holding logs, spans and metrics that were not yet
/// delivered when they were written.
///
/// Read from the file names and sizes alone, and never opened, so looking cannot change what it looks at.
@MainActor
final class EventStorageInspector: ObservableObject {
    struct Entry: Identifiable, Equatable {
        let name: String
        let bytes: Int
        /// When the segment was opened, which its name says.
        let opened: Date?
        let modified: Date?

        var id: String { name }
        var isSegment: Bool { opened != nil }
        /// A segment whose items were all delivered is cut back to its header, or removed.
        var isEmpty: Bool { isSegment && bytes <= EventStorageInspector.segmentHeaderSize }
    }

    /// The magic and format version every segment opens with.
    nonisolated static let segmentHeaderSize = 6

    @Published private(set) var entries: [Entry] = []
    @Published private(set) var directoryExists = false

    let directory = EventStorageInspector.directory
    private var timer: Timer?

    var summary: String {
        guard directoryExists
        else { return "Nothing stored yet" }
        let segments = entries.filter(\.isSegment)
        let pending = segments.filter { !$0.isEmpty }.count
        let bytes = ByteCountFormatter.string(fromByteCount: Int64(segments.map(\.bytes).reduce(0, +)),
                                              countStyle: .file)
        return "\(segments.count) segment(s), \(pending) with pending events, \(bytes)"
    }

    func startWatching() {
        refresh()
        guard timer == nil
        else { return }
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.refresh() }
        }
    }

    func stopWatching() {
        timer?.invalidate()
        timer = nil
    }

    func refresh() {
        let keys: [URLResourceKey] = [.fileSizeKey, .contentModificationDateKey]
        guard let contents = try? FileManager.default.contentsOfDirectory(at: directory,
                                                                          includingPropertiesForKeys: keys,
                                                                          options: [.skipsHiddenFiles])
        else {
            directoryExists = false
            entries = []
            return
        }
        directoryExists = true
        entries = contents.map { url in
            let values = try? url.resourceValues(forKeys: Set(keys))
            let name = url.lastPathComponent
            return Entry(name: name, bytes: values?.fileSize ?? 0, opened: Self.opened(segmentNamed: name),
                         modified: values?.contentModificationDate)
        }
        .sorted { ($0.opened ?? .distantPast, $0.name) < ($1.opened ?? .distantPast, $1.name) }
    }

    /// A segment is named for when it was opened: milliseconds since 1970 in 13 digits, a dash and a UUID.
    private static func opened(segmentNamed name: String) -> Date? {
        guard let prefix = name.split(separator: "-", maxSplits: 1).first,
              prefix.count == 13,
              let milliseconds = Int64(prefix)
        else { return nil }
        return Date(timeIntervalSince1970: TimeInterval(milliseconds) / 1000)
    }

    /// Where the SDK keeps events: the same path `EventStore.defaultDirectory` works out, which is internal to the SDK.
    private static var directory: URL {
        #if os(tvOS)
        let searchPath = FileManager.SearchPathDirectory.cachesDirectory
        #else
        let searchPath = FileManager.SearchPathDirectory.applicationSupportDirectory
        #endif
        let root = FileManager.default.urls(for: searchPath, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        return root
            .appendingPathComponent("com.launchdarkly.observability", isDirectory: true)
            .appendingPathComponent("events", isDirectory: true)
    }
}
