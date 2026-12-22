import Testing
import UIKit
import OSLog
@testable import LaunchDarklySessionReplay
@testable import LaunchDarklyObservability

/// Records real views, exports them, and applies the events the way the player does.
@MainActor
@Suite(.serialized)
struct ViewHierarchyReplayTests {
    // MARK: Privacy

    @Test("Masked text is nowhere in the events", arguments: MaskedCase.all)
    func maskedTextIsNotRecorded(_ maskedCase: MaskedCase) async throws {
        let screen = ViewHierarchySampleScreen()
        screen.secretLabel.accessibilityIdentifier = "secret-label"
        screen.secretLabel.superview?.accessibilityIdentifier = "card"
        screen.settle()

        let json = try await Recording(privacy: maskedCase.privacy).capture(screen.window)

        for secret in maskedCase.hidden { #expect(!json.contains(secret), "\(secret) was recorded") }
        for visible in maskedCase.visible { #expect(json.contains(visible), "\(visible) is missing") }
    }

    @Test("A secure field never shows its text, or its length, even when unmasked")
    func secureFieldIsNeverRead() async throws {
        let screen = ViewHierarchySampleScreen()
        let recording = Recording(privacy: .init(maskTextInputs: false))

        let json = try await recording.capture(screen.window)
        #expect(json.contains("Ada Lovelace"))
        #expect(!json.contains("hunter2"))

        screen.passwordField.text = "hunter2-and-longer"
        screen.settle()
        #expect(try await recording.capture(screen.window).isEmpty, "A longer password must look the same")
    }

    @Test("Hidden and ignored views are left out")
    func hiddenViewsAreLeftOut() async throws {
        let screen = ViewHierarchySampleScreen()
        screen.secretLabel.isHidden = true
        screen.titleLabel.accessibilityIdentifier = "ignored"
        screen.settle()

        let json = try await Recording(privacy: .init(ignoreAccessibilityIdentifiers: ["ignored"])).capture(screen.window)

        #expect(!json.contains("account-4242"))
        #expect(!json.contains(">Orders<") && !json.contains("\"Orders\""))
    }

    @Test("React Native text is recorded as text, unless it is masked")
    func reactNativeText() async throws {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 300, height: 300))
        for (index, text) in ["visible text", "masked by id"].enumerated() {
            let paragraph = FakeReactParagraph(frame: CGRect(x: 10, y: CGFloat(index) * 40, width: 200, height: 20))
            paragraph.attributedText = NSAttributedString(string: text)
            paragraph.accessibilityIdentifier = text
            window.addSubview(paragraph)
        }
        window.makeKeyAndVisible()
        window.layoutIfNeeded()
        CATransaction.flush()

        let byId = try await Recording(privacy: .init(maskAccessibilityIdentifiers: ["masked by id"])).capture(window)
        #expect(byId.contains("visible text"))
        #expect(!byId.contains("masked by id"))

        // How the React Native bridge applies `maskLabels`.
        let byClass = try await Recording(privacy: .init(maskUIViews: [FakeReactParagraph.self])).capture(window)
        #expect(!byClass.contains("visible text") && !byClass.contains("masked by id"))
    }

    // MARK: Updates

    @Test("Updating the page step by step gives the same page as recording it from scratch")
    func updatesMatchFreshSnapshots() async throws {
        let screen = ViewHierarchySampleScreen()
        let recording = Recording()
        try await recording.capture(screen.window)

        for step in screen.steps {
            step.change()
            screen.settle()
            try await recording.capture(screen.window)

            let fresh = Recording()
            try await fresh.capture(screen.window)
            let page = AppliedPage(events: recording.events)
            #expect(page.problems == [], "\(step.name)")
            #expect(page.html == AppliedPage(events: fresh.events).html, "\(step.name)")
        }
        #expect(recording.events.count { $0["type"] as? Int == EventType.FullSnapshot.rawValue } == 1)
    }

    @Test("A short scroll changes one attribute of one node")
    func scrollIsOneChange() async throws {
        let screen = ViewHierarchySampleScreen()
        let recording = Recording()
        try await recording.capture(screen.window)

        screen.list.contentOffset.y = 10
        screen.settle()
        try await recording.capture(screen.window)

        let mutation = try #require(recording.events.last?["data"] as? [String: Any])
        #expect((mutation["attributes"] as? [Any])?.count == 1)
        // Rows entering or leaving the screen are the only other change a scroll may make.
        #expect((mutation["removes"] as? [Any])?.isEmpty == true)
    }

    @Test("An unchanged screen sends nothing")
    func unchangedScreenSendsNothing() async throws {
        let screen = ViewHierarchySampleScreen()
        let recording = Recording()
        try await recording.capture(screen.window)

        #expect(try await recording.capture(screen.window).isEmpty)
    }

    @Test("A new window size starts a new full snapshot")
    func resizingStartsOver() async throws {
        let screen = ViewHierarchySampleScreen()
        let recording = Recording()
        try await recording.capture(screen.window)

        screen.window.frame.size = CGSize(width: 700, height: 390)
        screen.settle()
        try await recording.capture(screen.window)

        #expect(recording.events.count { $0["type"] as? Int == EventType.FullSnapshot.rawValue } == 2)
        #expect(AppliedPage(events: recording.events).problems == [])
    }

    // MARK: Encoder

    @Test("An unchanged frame is skipped, then queued again after a while in case the first was lost")
    func encoderSkipsUnchangedFrames() async throws {
        let screen = ViewHierarchySampleScreen()
        let recorder = ViewHierarchyRecorder(privacySettings: .init())
        let encoder = HierarchyFrameEncoder(scale: 1, imageQuality: 0.3)
        func capture(at timestamp: TimeInterval) -> HierarchyCapture {
            HierarchyCapture(windows: recorder.record(windows: [screen.window]),
                             bounds: screen.window.bounds,
                             timestamp: timestamp,
                             orientation: 0)
        }

        let first = await encoder.encode(capture(at: 1), sessionId: "a")
        #expect(try #require(first).cost() > 0)
        #expect(await encoder.encode(capture(at: 2), sessionId: "a") == nil)
        #expect(await encoder.encode(capture(at: 3), sessionId: "b") != nil, "A new session needs the screen")
        #expect(await encoder.encode(capture(at: 2.5), sessionId: "b") == nil, "Frames may not go back in time")
        #expect(await encoder.encode(capture(at: 12), sessionId: "b") == nil)
        let repeated = await encoder.encode(capture(at: 14), sessionId: "b")
        #expect(try #require(repeated).cost() < first?.cost() ?? 0, "Images already held are not counted again")
    }

    // MARK: Text

    @Test("Wrapped text keeps every word and stays inside its label")
    func wrappedTextFits() {
        let label = UILabel()
        label.font = .systemFont(ofSize: 15)
        let words = "one two three four five six seven eight nine ten"
        let area = CGRect(x: 0, y: 0, width: 90, height: 200)
        let runs = TextLayout.runs(for: .init(string: NSAttributedString(string: words, attributes: [.font: label.font as Any]),
                                              area: area,
                                              traits: label.traitCollection))

        #expect(runs.count > 1)
        #expect(runs.map { $0.text.trimmingCharacters(in: .whitespaces) }.joined(separator: " ") == words)
        #expect(runs.allSatisfy { $0.x >= 0 && $0.x + $0.width <= area.width + 1 })
        #expect(zip(runs, runs.dropFirst()).allSatisfy { $0.baseline < $1.baseline })
    }

    @Test("Text that does not fit ends in an ellipsis")
    func longTextIsTruncated() {
        let font = UIFont.systemFont(ofSize: 15)
        let runs = TextLayout.runs(for: .init(string: NSAttributedString(string: "far too long for this", attributes: [.font: font]),
                                              area: CGRect(x: 0, y: 0, width: 60, height: 20),
                                              maximumLines: 1,
                                              lineBreakMode: .byTruncatingTail,
                                              traits: UITraitCollection()))

        #expect(runs.map(\.text).joined().hasSuffix("…"))
        #expect(runs.reduce(0) { $0 + $1.width } <= 61)
    }

    // MARK: Player fixtures

    /// Writes what a real player needs to check the output, when `HIERARCHY_FIXTURES` names a directory.
    @Test("Writes player fixtures", .enabled(if: ProcessInfo.processInfo.environment["HIERARCHY_FIXTURES"] != nil))
    func writeFixtures() async throws {
        let directory = URL(fileURLWithPath: try #require(ProcessInfo.processInfo.environment["HIERARCHY_FIXTURES"]))
        let screen = ViewHierarchySampleScreen()
        let recording = Recording()
        var checkpoints = [[String: Any]]()

        func checkpoint(_ name: String) async throws {
            try await recording.capture(screen.window)
            let fresh = Recording()
            try await fresh.capture(screen.window)
            checkpoints.append(["name": name,
                                "eventCount": recording.events.count,
                                "fresh": fresh.events])
            let image = UIGraphicsImageRenderer(size: screen.window.bounds.size).image { context in
                screen.window.layer.render(in: context.cgContext)
            }
            try #require(image.pngData()).write(to: directory.appendingPathComponent("\(name)-device.png"))
        }

        try await checkpoint("initial")
        for step in screen.steps {
            step.change()
            screen.settle()
            try await checkpoint(step.name)
        }
        let fixture: [String: Any] = ["events": recording.events, "checkpoints": checkpoints]
        try JSONSerialization.data(withJSONObject: fixture).write(to: directory.appendingPathComponent("fixture.json"))
    }
}

/// Stand-ins with the names and shape of React Native's own views, which this package does not link.
@objc(RCTParagraphComponentView)
private final class FakeReactParagraph: UIView {
    @objc dynamic var attributedText: NSAttributedString?

    override init(frame: CGRect) {
        super.init(frame: frame)
        addSubview(FakeReactTextView(frame: bounds))
    }

    required init?(coder: NSCoder) { nil }
}

@objc(RCTParagraphTextView)
private final class FakeReactTextView: UIView {}

struct MaskedCase: CustomTestStringConvertible {
    var testDescription: String
    var privacy: SessionReplayOptions.PrivacyOptions
    var hidden: [String]
    var visible: [String]

    static let all = [
        MaskedCase(testDescription: "defaults mask text inputs",
                   privacy: .init(), hidden: ["Ada Lovelace", "hunter2"], visible: ["account-4242", "Orders"]),
        MaskedCase(testDescription: "maskLabels",
                   privacy: .init(maskLabels: true), hidden: ["account-4242", "Orders", "Order number", "$3.00"], visible: []),
        MaskedCase(testDescription: "one label by identifier",
                   privacy: .init(maskAccessibilityIdentifiers: ["secret-label"]), hidden: ["account-4242"], visible: ["Orders"]),
        MaskedCase(testDescription: "a container by identifier",
                   privacy: .init(maskAccessibilityIdentifiers: ["card"]),
                   hidden: ["account-4242", "Menlo", "data:image"], visible: ["Orders"]),
        MaskedCase(testDescription: "maskImages",
                   privacy: .init(maskImages: true), hidden: ["data:image"], visible: ["account-4242"]),
    ]
}

/// One session: a recorder, node builder and event generator that carry over between captures.
@MainActor
private final class Recording {
    private let recorder: ViewHierarchyRecorder
    private var builder = ReplayNodeBuilder(images: HierarchyImageEncoder(scale: 2, quality: 0.8))
    private let generator = RRWebEventGenerator(log: .disabled, title: "Test", method: .overlayTiles())
    private var timestamp: TimeInterval = 1_000
    private(set) var events: [[String: Any]] = []

    init(privacy: SessionReplayOptions.PrivacyOptions = .init()) {
        recorder = ViewHierarchyRecorder(privacySettings: privacy)
    }

    /// Returns the JSON of the new events, or an empty string if there are none.
    @discardableResult
    func capture(_ window: UIWindow) async throws -> String {
        timestamp += 1
        let root = builder.makePage(recorder.record(windows: [window]), bounds: window.bounds)
        let frame = HierarchyFrame(root: root, size: window.bounds.size, timestamp: timestamp, orientation: 0)
        let item = EventQueueItem(payload: HierarchyItemPayload(frame: frame, sessionId: "test"))
        let new = await generator.generateEvents(items: [item])

        var json = ""
        for event in new {
            let writer = JSONWriter()
            event.writeJSON(to: writer)
            let written = try #require(try JSONSerialization.jsonObject(with: writer.data) as? [String: Any])
            let encoded = try JSONSerialization.jsonObject(with: JSONEncoder().encode(event)) as? NSDictionary
            #expect(NSDictionary(dictionary: written) == encoded, "The streamed event differs from JSONEncoder's")
            events.append(written)
            json += String(decoding: writer.data, as: UTF8.self).replacingOccurrences(of: "\\/", with: "/")
        }
        return json
    }
}

/// Applies events by the rules of the player: removes before adds, no nested children in an add, and every node a change
/// refers to has to exist already.
private struct AppliedPage {
    private final class Node {
        var tag: String
        var attributes: [String: String]
        var text: String?
        var children: [Int] = []
        var parent: Int?

        init(_ json: [String: Any]) {
            tag = json["tagName"] as? String ?? ""
            attributes = json["attributes"] as? [String: String] ?? [:]
            text = json["textContent"] as? String
        }
    }

    private(set) var problems: [String] = []
    private var nodes: [Int: Node] = [:]
    private var rootId = 0

    init(events: [[String: Any]]) {
        for event in events {
            guard let data = event["data"] as? [String: Any] else { continue }
            if event["type"] as? Int == EventType.FullSnapshot.rawValue, let node = data["node"] as? [String: Any] {
                nodes = [:]
                rootId = node["id"] as? Int ?? 0
                insertTree(node, parent: nil)
            } else if event["type"] as? Int == EventType.IncrementalSnapshot.rawValue {
                apply(data)
            }
        }
    }

    var html: String { html(of: rootId) }

    private func html(of id: Int) -> String {
        guard let node = nodes[id] else { return "?" }
        if let text = node.text { return text }
        let attributes = node.attributes.sorted { $0.key < $1.key }.map { " \($0.key)=\"\($0.value)\"" }.joined()
        return "<\(node.tag)\(attributes)>\n" + node.children.map(html(of:)).joined(separator: "\n") + "</\(node.tag)>"
    }

    private mutating func insertTree(_ json: [String: Any], parent: Int?) {
        guard let id = json["id"] as? Int else { return problems.append("node without an id") }
        if nodes[id] != nil { problems.append("id \(id) is used twice") }
        let node = Node(json)
        node.parent = parent
        nodes[id] = node
        for child in json["childNodes"] as? [[String: Any]] ?? [] {
            insertTree(child, parent: id)
            if let childId = child["id"] as? Int { node.children.append(childId) }
        }
    }

    private mutating func apply(_ mutation: [String: Any]) {
        for remove in mutation["removes"] as? [[String: Any]] ?? [] {
            guard let id = remove["id"] as? Int, let parent = nodes[remove["parentId"] as? Int ?? -1],
                  let index = parent.children.firstIndex(of: id) else {
                problems.append("cannot remove \(remove)")
                continue
            }
            parent.children.remove(at: index)
            removeTree(id)
        }
        for add in mutation["adds"] as? [[String: Any]] ?? [] {
            guard let parentId = add["parentId"] as? Int, let parent = nodes[parentId],
                  let json = add["node"] as? [String: Any], let id = json["id"] as? Int else {
                problems.append("cannot add to \(add["parentId"] ?? "nil")")
                continue
            }
            if (json["childNodes"] as? [Any])?.isEmpty == false { problems.append("the player ignores children of \(id)") }
            insertTree(json, parent: parentId)
            if let nextId = add["nextId"] as? Int {
                guard let index = parent.children.firstIndex(of: nextId) else {
                    problems.append("\(id) goes before \(nextId), which is not there")
                    continue
                }
                parent.children.insert(id, at: index)
            } else {
                parent.children.append(id)
            }
        }
        for text in mutation["texts"] as? [[String: Any]] ?? [] {
            guard let node = nodes[text["id"] as? Int ?? -1], node.text != nil else {
                problems.append("cannot set text \(text)")
                continue
            }
            node.text = text["value"] as? String
        }
        for change in mutation["attributes"] as? [[String: Any]] ?? [] {
            guard let node = nodes[change["id"] as? Int ?? -1] else {
                problems.append("cannot change \(change)")
                continue
            }
            for (name, value) in change["attributes"] as? [String: Any] ?? [:] { node.attributes[name] = value as? String }
        }
    }

    private mutating func removeTree(_ id: Int) {
        guard let node = nodes.removeValue(forKey: id) else { return }
        node.children.forEach { removeTree($0) }
    }
}
