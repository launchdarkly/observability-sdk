import Foundation
import Darwin

/// An open segment file, on a descriptor rather than Foundation's file handles.
///
/// `FileHandle` is deliberately not used: it raises an Objective-C exception when a write fails, which a Swift caller
/// cannot catch, so a full disk would take the host application down with it.
struct EventLogFile {
    let descriptor: Int32

    /// Opens a file, creating it readable and writable by its owner alone. Nil where it could not, with `errno` saying
    /// why.
    static func open(at url: URL, flags: Int32) -> EventLogFile? {
        let opened = url.withUnsafeFileSystemRepresentation { path -> Int32 in
            guard let path
            else { return -1 }
            return Darwin.open(path, flags, 0o600)
        }
        return opened >= 0 ? EventLogFile(descriptor: opened) : nil
    }

    static func excludeFromBackup(_ directory: URL) {
        var url = directory
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
    }

    /// Writes every byte, returning the errno it stopped on or nil where they all landed. Never synced: once the
    /// kernel has the bytes, the process dying cannot take them back.
    func writeAll(_ bytes: Data) -> Int32? {
        bytes.withUnsafeBytes { raw -> Int32? in
            guard let base = raw.baseAddress
            else { return nil }
            var offset = 0
            while offset < raw.count {
                let written = Darwin.write(descriptor, base.advanced(by: offset), raw.count - offset)
                if written > 0 {
                    offset += written
                    continue
                }
                // A signal interrupting the write is not a failure; anything else is.
                if errno == EINTR {
                    continue
                }
                return errno
            }
            return nil
        }
    }

    /// Cuts the file back to `length`. False where it could not.
    func truncate(to length: Int) -> Bool {
        Darwin.ftruncate(descriptor, off_t(length)) == 0
    }

    func close() {
        _ = Darwin.close(descriptor)
    }
}
