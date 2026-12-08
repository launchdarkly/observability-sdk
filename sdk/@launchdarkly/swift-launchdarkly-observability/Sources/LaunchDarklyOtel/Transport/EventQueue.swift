import Foundation
import Combine
#if !LD_COCOAPODS
    import Common
#endif

public struct EventQueueItem {
    public var payload: EventQueueItemPayload
    public var cost: Int
    public var exporterTypeId: ObjectIdentifier
    /// Names the item to the event store; zero where the store does not hold it.
    var storeId: UInt64 = 0
    
    public init(payload: EventQueueItemPayload) {
        let type = payload.exporterClass
        self.init(payload: payload, exporterTypeId: ObjectIdentifier(type))
    }
    
    public init(payload: EventQueueItemPayload, exporterTypeId: ObjectIdentifier) {
        self.payload = payload
        self.cost = payload.cost()
        self.exporterTypeId = exporterTypeId
    }
    
    public var timestamp: TimeInterval {
        payload.timestamp
    }
}

public enum EventStatus {
    case oveflowed
    case available
}

public struct EventNotifyStatus {
    public var id: ObjectIdentifier
    public var status: EventStatus
}

struct EventExporterState {
    var size = 0
    var status = EventStatus.available
}

public protocol EventQueuing: Actor {
    func send(_ payload: EventQueueItemPayload) async
}

public actor EventQueue: EventQueuing {
    public struct EarliestItemsResult {
        let id: ObjectIdentifier
        let items: [EventQueueItem]
        let cost: Int
    }

    private enum SendResult {
        case success
        case overflowedPartial(ObjectIdentifier)
        case overflowedTotal
    }
    
    private var storage = [ObjectIdentifier: [EventQueueItem]]()
    private var lastEventTime: TimeInterval = 0
    private let limitSize: Int
    private var exporterLimitSize: Int
    private var currentSize = 0    
    private var currentSizes = [ObjectIdentifier: EventExporterState]()
    private let subject = PassthroughSubject<EventNotifyStatus, Never>()
    private let store: EventStore?
    private var lastStoreId: UInt64 = 0
    
    public init(limitSize: Int = 5_000_000 /* 5 mb */, exporterLimitSize: Int = 2_500_000) {
        self.init(limitSize: limitSize, exporterLimitSize: exporterLimitSize, store: nil)
    }

    init(limitSize: Int = 5_000_000, exporterLimitSize: Int = 2_500_000, store: EventStore?) {
        self.limitSize = limitSize
        self.exporterLimitSize = exporterLimitSize
        self.store = store
    }
    
    public func isFull() -> Bool {
        currentSize >= limitSize
    }
    
    public func send(_ payload: EventQueueItemPayload) async {
        send(EventQueueItem(payload: payload))
    }
    
    public func send(_ payloads: [EventQueueItemPayload]) async {
        var overflowedExporters: Set<ObjectIdentifier> = []
        for payload in payloads {
            let item = EventQueueItem(payload: payload)
            guard overflowedExporters.contains(item.exporterTypeId) == false else {
                continue
            }
            
            let result = send(item)
            switch result {
            case .success:
                continue
            case .overflowedPartial(let exporterId):
                overflowedExporters.insert(exporterId)
            case .overflowedTotal:
                return
            }
        }
    }
    
    private func send(_ item: EventQueueItem) -> SendResult {
        guard let store, let payload = item.payload as? PersistableEventPayload
        else { return admit(item) }

        var item = item
        lastStoreId += 1
        item.storeId = lastStoreId
        let result = admit(item)
        if case .success = result {
            store.stage(id: item.storeId, payload: payload)
        }
        return result
    }

    /// Puts back what earlier launches left undelivered, behind what is already queued: the items at the front may be
    /// in flight, and are removed by count once delivered. What no longer fits is dropped.
    func restore(_ items: [EventQueueItem]) {
        var dropped = [UInt64]()
        for item in items {
            if case .success = admit(item) {
                continue
            }
            dropped.append(item.storeId)
        }
        store?.release(dropped)
    }

    private func admit(_ item: EventQueueItem) -> SendResult {
        guard currentSize == 0 || currentSize + item.cost <= limitSize else {
            var exporterState = currentSizes[item.exporterTypeId, default: EventExporterState()]
            notifyOverflowIfNeeded(typeId: item.exporterTypeId, exporterState)
            return .overflowedTotal
        }
        
        var exporterState = currentSizes[item.exporterTypeId, default: EventExporterState()]
        guard exporterState.size + item.cost <= exporterLimitSize else {
            notifyOverflowIfNeeded(typeId: item.exporterTypeId, exporterState)
            return .overflowedPartial(item.exporterTypeId)
        }
        
        storage[item.exporterTypeId, default: []].append(item)
        lastEventTime = item.timestamp
        currentSize += item.cost
        exporterState.size += item.cost
        currentSizes[item.exporterTypeId] = exporterState
        return .success
    }

    private func notify(typeId: ObjectIdentifier, _ status: EventStatus) {
        Task {
            let notifyStatus = EventNotifyStatus(id: typeId, status: status)
            subject.send(notifyStatus)
        }
    }
    
    func earliest(cost: Int, limit: Int, except: Set<ObjectIdentifier>) -> EarliestItemsResult? {
        var earlistEvent: (id: ObjectIdentifier, items: [EventQueueItem], firstTimestamp: TimeInterval)?
        for (id, items) in storage where except.contains(id) == false {
            guard let firstItem = items.first else {
                continue
            }
            if let earlistEventUnwrapped = earlistEvent, firstItem.timestamp >= earlistEventUnwrapped.firstTimestamp {
                continue
            }
            
            earlistEvent = (id, items, firstItem.timestamp)
        }
        
        guard let earlistEvent else { return nil }
        
        guard let (items, cost) = first(cost: cost, limit: limit, items: earlistEvent.items) else {
            return nil
        }
        
        return EarliestItemsResult(id: earlistEvent.id, items: items, cost: cost)
    }
    
    private func first(cost: Int, limit: Int, items: [EventQueueItem]) -> (items: [EventQueueItem], cost: Int)? {
         var sumCost = 0
         var resultItems = [EventQueueItem]()
         for (i, item) in items.enumerated() {
             resultItems.append(item)
             sumCost += item.cost
             
             if i > limit || sumCost > cost {
                 break
             }
         }
         
         return (items: resultItems, sumCost)
    }
    
    func removeFirst(id: ObjectIdentifier, count: Int) {
        guard var items = storage[id], count > 0 else {
            return
        }
        
        let removeCount = min(count, items.count)
        var removedCost = 0
        var removedStoreIds: [UInt64]? = store == nil ? nil : []
        for i in 0..<removeCount {
            removedCost += items[i].cost
            if items[i].storeId != 0 {
                removedStoreIds?.append(items[i].storeId)
            }
        }
        if let removedStoreIds {
            store?.release(removedStoreIds)
        }
        currentSize -= removedCost
        var exporterState = currentSizes[id, default: EventExporterState()]
        exporterState.size -= removedCost
        
        items.removeFirst(removeCount)
        storage[id] = items.isEmpty ? nil : items
        
        notifyAvailableIfNeeded(typeId: id, exporterState)
    }
    
    public func publisher() -> AnyPublisher<EventNotifyStatus, Never> {
        subject.eraseToAnyPublisher()
    }

    private func notifyOverflowIfNeeded(typeId: ObjectIdentifier, _ exporterState: EventExporterState) {
        guard exporterState.status == .available else { return }
        
        var exporterState = exporterState
        exporterState.status = .oveflowed
        currentSizes[typeId] = exporterState
        notify(typeId: typeId, exporterState.status)
    }
    
    private func notifyAvailableIfNeeded(typeId: ObjectIdentifier, _ exporterState: EventExporterState) {
        var newExporterState = exporterState
        newExporterState.status = .available
        currentSizes[typeId] = newExporterState
        
        if exporterState.status == .oveflowed {
            notify(typeId: typeId, newExporterState.status)
        }
    }
}
