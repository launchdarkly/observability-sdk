import Foundation
#if canImport(UIKit)
import UIKit
#endif
import LaunchDarklyObservability
import OSLog
import Common

enum RRWebPlayerConstants {
    // padding requiered by used html dom structure
    static let padding = CGSize(width: 11, height: 11)
    // size limit of accumulated continues canvas operations on the RRWeb player
    static let canvasBufferLimit = 9_000_000 // ~9mb (10mb - 1mb for keyframe logic)
    
    static let canvasDrawEntourage = 300 // bytes
}

actor RRWebEventGenerator {
    enum Dom {
        static let html = "html"
        static let head = "head"
        static let body = "body"
        static let lang = "lang"
        static let en = "en"
        static let style = "style"
        static let bodyStyle = "position:relative;"
        /// Without the margin browsers give a page, so that elements are where touches are recorded.
        static let hierarchyBodyStyle = "position:relative;margin:0;"
    }

    private var title: String
    private let padding = RRWebPlayerConstants.padding
    private var sid = 0
    private var nextSid: Int {
        sid += 1
        return sid
    }
    
    private var id = 16
    private var nextId: Int {
        id += 1
        return id
    }
    private var pushedCanvasSize: Int = 0
    private var generatingCanvasSize: Int = 0
    
    private var imageId: Int?
    private var bodyId: Int?
    private var knownKeyFrameId: Int?
    private var lastImageSize: CGSize?
    private var stats: SessionReplayStats?
    private let isDebug = false
    private var nodeIds: [ImageSignature: Int] = [:]
    /// Set while the page the player shows is behind the captured one, until a keyframe can redraw all of it.
    private var isAwaitingKeyframe = false
    /// The recorded views as the player has them. Only used in view hierarchy mode.
    private var hierarchyPage: ReplayPage?
    
    init(log: OSLog, title: String, method _: SessionReplayOptions.CompressionMethod) {
        if isDebug {
            self.stats = SessionReplayStats(log: log)
        }
        self.title = title
    }
    
    func generateEvents(items: [EventQueueItem]) -> [Event] {
        var events = [Event]()
        self.generatingCanvasSize = pushedCanvasSize
        for item in items {
            appendEvents(item: item, events: &events)
        }
        
        return events
    }
    
    /// Called when images were lost for good. Later frames build on them, so nothing is drawn until the next keyframe,
    /// which goes out as a full snapshot.
    func restartFromNextKeyframe() {
        isAwaitingKeyframe = true
        bodyId = nil
        imageId = nil
        knownKeyFrameId = nil
        nodeIds.removeAll()
        hierarchyPage = nil
    }

    func generateWakeUpEvents(items: [EventQueueItem], appLaunchSignal: AppLaunchSignal? = nil, appLifecycleSignal: AppLifecycleSignal? = nil) -> [Event] {
        var events = [Event]()
        if let imageId, let firstItem = items.first {
            events.append(reloadEvent(timestamp: firstItem.timestamp))
            if let signal = appLaunchSignal {
                let payload = AppLaunchItemPayload(signal: signal, sessionId: "")
                if let launchEvent = appLaunchEvent(itemPayload: payload) {
                    events.append(launchEvent)
                }
            }
            // The initial `Foreground` fires at cold launch, before replay subscribes, so it is
            // emitted here from the cached signal (mirroring `Launch`).
            if let signal = appLifecycleSignal {
                let payload = AppLifecycleItemPayload(signal: signal, sessionId: "")
                if let lifecycleEvent = appLifecycleEvent(itemPayload: payload) {
                    events.append(lifecycleEvent)
                }
            }
            wakeUpPlayerEvents(&events, imageId, firstItem.timestamp)
        }
        return events
    }

    /// Emits the cached initial `Foreground` breadcrumb on its own. Used when the cold-launch
    /// foreground signal is handled *after* the one-time wake-up payload has already been sent,
    /// so it can't ride along with that batch. Requires the player to be initialized (a snapshot
    /// has set the image node id), mirroring the wake-up gate, so the breadcrumb lands on a live
    /// timeline rather than before the first full snapshot.
    func generateInitialForegroundEvents(appLifecycleSignal: AppLifecycleSignal) -> [Event] {
        guard imageId != nil else { return [] }
        let payload = AppLifecycleItemPayload(signal: appLifecycleSignal, sessionId: "")
        guard let lifecycleEvent = appLifecycleEvent(itemPayload: payload) else { return [] }
        return [lifecycleEvent]
    }
    
    fileprivate func wakeUpPlayerEvents(_ events: inout [Event], _ imageId: Int, _ timestamp: TimeInterval) {
        // artificial mouse movement to wake up session replay player
        events.append(Event(type: .IncrementalSnapshot,
                            data: AnyEventData(MouseInteractionData(source: .mouseInteraction,
                                                                    type: .mouseDown,
                                                                    id: imageId,
                                                                    x: padding.width,
                                                                    y: padding.height)),
                            timestamp: timestamp,
                            _sid: nextSid))
        events.append(Event(type: .IncrementalSnapshot,
                            data: AnyEventData(MouseInteractionData(source: .mouseInteraction,
                                                                    type: .mouseUp,
                                                                    id: imageId,
                                                                    x: padding.width,
                                                                    y: padding.height)),
                            timestamp: timestamp,
                            _sid: nextSid))
    }
    
    func appendEvents(item: EventQueueItem, events: inout [Event]) {
        switch item.payload {
        case let payload as ImageItemPayload:
            let exportFrame = payload.exportFrame
            guard exportFrame.isKeyframe || !isAwaitingKeyframe else { return }
            isAwaitingKeyframe = false
            defer {
                lastImageSize = exportFrame.originalSize
            }
            
            stats?.addExportFrame(exportFrame)
            
            let timestamp = item.timestamp
            
            if exportFrame.isKeyframe {
                knownKeyFrameId = exportFrame.keyFrameId
            }
            
            if let bodyId,
               lastImageSize == exportFrame.originalSize,
               (generatingCanvasSize < RRWebPlayerConstants.canvasBufferLimit || !exportFrame.isKeyframe) {
                events.append(contentsOf: addCommandNodes(exportFrame: exportFrame, timestamp: timestamp, bodyId: bodyId))
            } else {
                // if screen changed size we send fullSnapshot as canvas resizing might take to many hours on the server
                appendFullSnapshotEvents(exportFrame, timestamp, &events)
            }
            
        case let payload as HierarchyItemPayload:
            appendHierarchyEvents(payload.frame, events: &events)
            
        case let interaction as TouchInteraction:
            appendTouchInteraction(interaction: interaction, events: &events)
            
        case let identifyItemPayload as IdentifyItemPayload:
            if let event = identifyEvent(itemPayload: identifyItemPayload) {
                events.append(event)
            }
            
        case let pressItem as PressInteractionPayload:
            appendPressInteraction(payload: pressItem, events: &events)
            
        case let trackItem as TrackItemPayload:
            if let event = trackEvent(itemPayload: trackItem) {
                events.append(event)
            }
            
        case let navigateItem as NavigateItemPayload:
            events.append(navigateEvent(itemPayload: navigateItem))

        case let clickItem as ClickItemPayload:
            events.append(clickEvent(itemPayload: clickItem))
            
        case let lifecycleItem as AppLifecycleItemPayload:
            if let event = appLifecycleEvent(itemPayload: lifecycleItem) {
                events.append(event)
            }

        case let launchItem as AppLaunchItemPayload:
            if let event = appLaunchEvent(itemPayload: launchItem) {
                events.append(event)
            }
            
        default:
            break // Item wasn't needed for SessionReplay
        }
    }
    
    func paddedSize(_ size: CGSize) -> CGSize {
        CGSize(width: size.width + padding.width * 2, height: size.height + padding.height * 2)
    }
    
    fileprivate func appendTouchInteraction(interaction: TouchInteraction, events: inout [Event]) {
        if let touchEventData: EventDataProtocol = switch interaction.kind {
        case .touchDown(let point):
            MouseInteractionData(source: .mouseInteraction,
                                 type: .touchStart,
                                 id: imageId,
                                 x: point.x + padding.width,
                                 y: point.y + padding.height)
            
        case .touchUp(let point):
            MouseInteractionData(source: .mouseInteraction,
                                 type: .touchEnd,
                                 id: imageId,
                                 x: point.x + padding.width,
                                 y: point.y + padding.height)
            
        case .touchPath(let points):
            MouseMoveEventData(
                source: .touchMove,
                positions: points.map { p in MouseMoveEventData.Position(
                    x: p.position.x + padding.width,
                    y: p.position.y + padding.height,
                    id: imageId,
                    timeOffset: p.timestamp - interaction.timestamp) })
            
        default:
            Optional<MouseInteractionData>.none
        } {
            let event = Event(type: .IncrementalSnapshot,
                              data: AnyEventData(touchEventData),
                              timestamp: interaction.timestamp,
                              _sid: nextSid)
            events.append(event)
        }
        
        // No `Click` event here: this stream carries only where the pointer went, and cannot see
        // clicks an embedder resolved in its own UI tree. Clicks arrive from the observability click
        // funnel instead — see `clickEvent(itemPayload:)`.
    }
    
    private func appendPressInteraction(payload: PressInteractionPayload, events: inout [Event]) {
        let press = payload.pressInteraction
        let source: String
        var pressType: String? = nil
        var pressTypeSystemRaw: Int? = nil

        switch press.kind {
        case .keyboard:
            source = "physical-keyboard"
        case .untrackedWindowTouch:
            source = "software-keyboard"
        default:
            source = "remote"
            pressType = press.kind.sessionReplayWirePressType
            pressTypeSystemRaw = press.kind.sessionReplayUIPressTypeRawIfOther
        }

        let target = press.target?.className
        let pressPayload = PressPayload(source: source, pressType: pressType, pressTypeSystemRaw: pressTypeSystemRaw, target: target)
        let eventData = CustomEventData(tag: .press, payload: pressPayload)
        let event = Event(type: .Custom,
                          data: AnyEventData(eventData),
                          timestamp: press.timestamp,
                          _sid: nextSid)
        events.append(event)
    }
    
    /// Builds a `Click` custom event from the observability click funnel, which covers automatically
    /// detected taps as well as clicks reported through `LDObserve.trackClick` (the path embedders
    /// such as Flutter use, since a native hit-test only ever finds their render surface).
    func clickEvent(itemPayload: ClickItemPayload) -> Event {
        // Mirror the web `Click` payload (`highlight-run` ClickListener):
        // - clickTarget: element identifier (web: full CSS selector path; iOS analog: class name)
        // - clickTextContent: the element's visible text (web: `target.textContent`)
        // - clickSelector: simple selector (web: `#id` else tag; iOS analog: ldId else a11y id else class name)
        let click = itemPayload.click
        // `screenId`/`screenName` are resolved by the funnel from the same `ScreenStack` the OTel
        // `click` span reads, so replay clicks correlate to the same stable screen and never lag an
        // export-time Navigate.
        let eventData = CustomEventData(tag: .click, payload: ClickPayload(
            clickTarget: click.tag ?? click.classname ?? "",
            clickTextContent: click.text ?? "",
            clickSelector: click.id ?? click.tag ?? click.classname ?? "view",
            screenId: click.screenId,
            screenName: click.screenName))
        let event = Event(type: .Custom,
                          data: AnyEventData(eventData),
                          timestamp: itemPayload.timestamp,
                          _sid: nextSid)
        return event
    }
    
    func windowEvent(href: String, originalSize: CGSize, timestamp: TimeInterval) -> Event {
        let eventData = WindowData(href: href, size: paddedSize(originalSize))
        let event = Event(type: .Meta,
                          data: AnyEventData(eventData),
                          timestamp: timestamp,
                          _sid: nextSid)
        return event
    }
    
    func reloadEvent(timestamp: TimeInterval) -> Event {
        let eventData = CustomEventData(tag: .reload, payload: title)
        let event = Event(type: .Custom,
                          data: AnyEventData(eventData),
                          timestamp: timestamp,
                          _sid: nextSid)
        return event
    }
    
    func identifyEvent(itemPayload: IdentifyItemPayload) -> Event? {
        // Encode attributes as a JSON string for the `user` field.
        guard let data = try? JSONEncoder().encode(itemPayload.attributes),
              let userJSONString = String(data: data, encoding: .utf8) else {
            return nil
        }
        
        let eventData = CustomEventData(tag: .identify, payload: userJSONString)
        let event = Event(type: .Custom,
                          data: AnyEventData(eventData),
                          timestamp: itemPayload.timestamp,
                          _sid: nextSid)
        return event
    }
    
    func trackEvent(itemPayload: TrackItemPayload) -> Event? {
        // Match the web `Track` custom event: a stringified JSON `{ data, value, event }`.
        let payload = TrackPayload(event: itemPayload.name,
                                   value: itemPayload.metricValue,
                                   data: itemPayload.attributes)
        guard let data = try? JSONEncoder().encode(payload),
              let payloadJSONString = String(data: data, encoding: .utf8) else {
            return nil
        }

        let eventData = CustomEventData(tag: .track, payload: payloadJSONString)
        let event = Event(type: .Custom,
                          data: AnyEventData(eventData),
                          timestamp: itemPayload.timestamp,
                          _sid: nextSid)
        return event
    }
    
    func navigateEvent(itemPayload: NavigateItemPayload) -> Event {
        // Match the web `Navigate` custom event: a plain string payload (the route/screen name).
        let eventData = CustomEventData(tag: .navigate, payload: itemPayload.name)
        let event = Event(type: .Custom,
                          data: AnyEventData(eventData),
                          timestamp: itemPayload.timestamp,
                          _sid: nextSid)
        return event
    }
    
    func appLifecycleEvent(itemPayload: AppLifecycleItemPayload) -> Event? {
        // Carry the taxonomy `event.*` fields as a stringified JSON payload, mirroring `Track`.
        guard let data = try? JSONEncoder().encode(itemPayload.payload),
              let payloadJSONString = String(data: data, encoding: .utf8) else {
            return nil
        }

        let eventData = CustomEventData(tag: itemPayload.tag, payload: payloadJSONString)
        let event = Event(type: .Custom,
                          data: AnyEventData(eventData),
                          timestamp: itemPayload.timestamp,
                          _sid: nextSid)
        return event
    }

    func appLaunchEvent(itemPayload: AppLaunchItemPayload) -> Event? {
        guard let data = try? JSONEncoder().encode(itemPayload.payload),
              let payloadJSONString = String(data: data, encoding: .utf8) else {
            return nil
        }

        let eventData = CustomEventData(tag: itemPayload.tag, payload: payloadJSONString)
        let event = Event(type: .Custom,
                          data: AnyEventData(eventData),
                          timestamp: itemPayload.timestamp,
                          _sid: nextSid)
        return event
    }

    func viewPortEvent(size: CGSize, orientation: Int, timestamp: TimeInterval) -> Event {
        let payload = ViewportPayload(width: Int(size.width),
                                      height: Int(size.height),
                                      availWidth: Int(size.width),
                                      availHeight: Int(size.height),
                                      colorDepth: 30,
                                      pixelDepth: 30,
                                      orientation: orientation)
        let eventData = CustomEventData(tag: .viewport, payload: payload)
        let event = Event(type: .Custom,
                          data: AnyEventData(eventData),
                          timestamp: timestamp,
                          _sid: nextSid)
        return event
    }
    
    private func tileNode(exportFrame: ExportFrame, image: ExportFrame.AddImage) -> (node: EventNode, canvasSize: Int) {
        let tileCanvasId = nextId
        if let imageSignature = image.imageSignature {
            nodeIds[imageSignature] = tileCanvasId
        }
        return (image.tileEventNode(id: tileCanvasId, mimeType: exportFrame.mimeType),
                image.dataURLByteCount(mimeType: exportFrame.mimeType))
    }
    
    private func addCommandNodes(exportFrame: ExportFrame, timestamp: TimeInterval, bodyId: Int) -> [Event] {
        var totalCanvasSize = 0
        let removes: [RemovedNode] = exportFrame.removeImages?.compactMap { removal in
            guard let nodeId = nodeIds[removal.imageSignature] else {
                return nil
            }
            
            return RemovedNode(parentId: bodyId, id: nodeId)
        } ?? []
        
        if exportFrame.isKeyframe {
            nodeIds.removeAll()
        } else if exportFrame.keyFrameId != knownKeyFrameId {
            // drop frame, we can reconstruct whole image only from known key frame
            return []
        }
        
        let adds: [AddedNode] = exportFrame.addImages.map { image in
            let (node, canvasSize) = tileNode(exportFrame: exportFrame, image: image)
            totalCanvasSize += canvasSize
            return AddedNode(parentId: bodyId, nextId: nil, node: node)
        }
        
        if exportFrame.isKeyframe, let firstId = adds.first?.node.id, firstId != imageId {
            // Keyframe replacement can remove the previously tracked node.
            imageId = firstId
        }
    
        let mutationData = MutationData(adds: adds, removes: removes, canvasSize: totalCanvasSize)
        let mutationEvent = Event(type: .IncrementalSnapshot,
                                  data: AnyEventData(mutationData),
                                  timestamp: timestamp,
                                  _sid: nextSid)
        
        generatingCanvasSize += mutationData.canvasSize + RRWebPlayerConstants.canvasDrawEntourage
        return [mutationEvent]
    }
    
    func mouseEvent(timestamp: TimeInterval, x: CGFloat, y: CGFloat, timeOffset: TimeInterval) -> Event? {
        guard let imageId else { return nil }
        
        let eventData = MouseMoveEventData(source: .mouseMove, positions: [.init(x: x, y: y, id: imageId, timeOffset: timeOffset)])
        let event = Event(type: .IncrementalSnapshot,
                          data: AnyEventData(eventData),
                          timestamp: timestamp,
                          _sid: nextSid)
        return event
    }
    
    func fullSnapshotEvent(exportFrame: ExportFrame, timestamp: TimeInterval) -> Event {
        id = 0
        let eventData = fullSnapshotData(exportFrame: exportFrame)
        let event = Event(type: .FullSnapshot, data: AnyEventData(eventData), timestamp: timestamp, _sid: nextSid)
        // start again counting canvasSize
        generatingCanvasSize = eventData.canvasSize + RRWebPlayerConstants.canvasDrawEntourage
        return event
    }
    
    func fullSnapshotData(exportFrame: ExportFrame) -> DomData {
        nodeIds.removeAll()
        var rootNode = EventNode(id: nextId, type: .Document)
        var totalCanvasSize = 0
        let headNode = EventNode(id: nextId, type: .Element, tagName: Dom.head, attributes: [:])
        let currentBodyId = nextId
        let tileNodes = exportFrame.addImages.map { image in
            let (node, canvasSize) = tileNode(exportFrame: exportFrame, image: image)
            totalCanvasSize += canvasSize
            return node
        }
        let bodyNode = EventNode(id: currentBodyId, type: .Element, tagName: Dom.body,
                                 attributes: [Dom.style: .text(Dom.bodyStyle)],
                                 childNodes: tileNodes)
        let htmlNode = EventNode(id: nextId, type: .Element, tagName: Dom.html,
                                 attributes: [Dom.lang: .text(Dom.en)],
                                 childNodes: [headNode, bodyNode])
        imageId = tileNodes.first?.id
        bodyId = currentBodyId
        rootNode.childNodes.append(htmlNode)
        
        return DomData(node: rootNode, canvasSize: totalCanvasSize)
    }
    
    private func appendFullSnapshotEvents(_ exportFrame: ExportFrame, _ timestamp: TimeInterval, _ events: inout [Event]) {
        events.append(windowEvent(href: "", originalSize: exportFrame.originalSize, timestamp: timestamp))
        events.append(fullSnapshotEvent(exportFrame: exportFrame, timestamp: timestamp))
        events.append(viewPortEvent(size: exportFrame.originalSize,
                                    orientation: exportFrame.orientation,
                                    timestamp: timestamp))
    }

    // MARK: - View hierarchy

    private func appendHierarchyEvents(_ frame: HierarchyFrame, events: inout [Event]) {
        // Every frame is complete in itself, so any of them can redraw the whole screen.
        isAwaitingKeyframe = false

        // The same limit image mode has on how much the player accumulates between full snapshots.
        if lastImageSize == frame.size, generatingCanvasSize < RRWebPlayerConstants.canvasBufferLimit,
           let changes = hierarchyPage?.update(to: frame.root, nextId: { nextId }) {
            guard !changes.isEmpty else { return }

            let mutation = MutationData(adds: changes.adds,
                                        removes: changes.removes,
                                        texts: changes.texts,
                                        attributes: changes.attributes,
                                        canvasSize: changes.estimatedByteCount)
            generatingCanvasSize += changes.estimatedByteCount
            events.append(Event(type: .IncrementalSnapshot,
                                data: AnyEventData(mutation),
                                timestamp: frame.timestamp,
                                _sid: nextSid))
            return
        }

        lastImageSize = frame.size
        events.append(windowEvent(href: "", originalSize: frame.size, timestamp: frame.timestamp))
        events.append(hierarchySnapshotEvent(frame))
        events.append(viewPortEvent(size: frame.size, orientation: frame.orientation, timestamp: frame.timestamp))
    }

    private func hierarchySnapshotEvent(_ frame: HierarchyFrame) -> Event {
        id = 0
        let documentId = nextId
        let headNode = EventNode(id: nextId, type: .Element, tagName: Dom.head, attributes: [:])
        let currentBodyId = nextId
        let (page, screenNode, byteCount) = ReplayPage.make(frame.root) { nextId }
        let bodyNode = EventNode(id: currentBodyId, type: .Element, tagName: Dom.body,
                                 attributes: [Dom.style: .text(Dom.hierarchyBodyStyle)],
                                 childNodes: [screenNode])
        let htmlNode = EventNode(id: nextId, type: .Element, tagName: Dom.html,
                                 attributes: [Dom.lang: .text(Dom.en)],
                                 childNodes: [headNode, bodyNode])
        hierarchyPage = page
        imageId = page.rootId
        bodyId = currentBodyId
        generatingCanvasSize = byteCount
        return Event(type: .FullSnapshot,
                     data: AnyEventData(DomData(node: EventNode(id: documentId, type: .Document, childNodes: [htmlNode]),
                                                canvasSize: byteCount)),
                     timestamp: frame.timestamp,
                     _sid: nextSid)
    }
    
    func updatePushedCanvasSize() {
        pushedCanvasSize = generatingCanvasSize
    }
}
