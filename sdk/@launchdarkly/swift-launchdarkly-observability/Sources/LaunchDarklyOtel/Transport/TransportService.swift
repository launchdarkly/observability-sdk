import Foundation
import Combine

public protocol EventSource: AnyObject {
}

public protocol TransportServicing {
    var eventQueue: EventQueue { get }
    var batchWorker: BatchWorker  { get set }
    func start()
    func stop()
}

final class TransportService: TransportServicing {
    public let eventQueue: EventQueue
    private let eventStore: EventStore?
    private let sessionManager: SessionManaging
    private var isRunning: Bool = false
    public var batchWorker: BatchWorker
    private let appLifecycleManager: AppLifecycleManaging
    private var cancellables = Set<AnyCancellable>()
    
    init(eventQueue: EventQueue,
         eventStore: EventStore? = nil,
         batchWorker: BatchWorker,
         sessionManager: SessionManaging,
         appLifecycleManager: AppLifecycleManaging) {
        self.eventQueue = eventQueue
        self.eventStore = eventStore
        self.batchWorker = batchWorker
        self.sessionManager = sessionManager
        self.appLifecycleManager = appLifecycleManager
        
        // Received where the notification is posted, so that the store's write at termination lands before the
        // process ends.
        appLifecycleManager
            .publisher()
            .sink { [weak self] event in
                guard let self else { return }
                switch event {
                // A suspended app can be killed without being told, before work left on another queue has run.
                case .willTerminate, .didEnterBackground:
                    eventStore?.commitAndWait()
                case .willResignActive:
                    eventStore?.commit()
                default:
                    break
                }
                if event == .willResignActive || event == .willTerminate {
                    Task { [weak self] in
                        await self?.batchWorker.flush()
                    }
                }
            }
            .store(in: &cancellables)
    }
    
    public func start() {
        guard !isRunning else { return }
        Task {
            await batchWorker.start()
        }
    }
    
    public func stop() {
        guard isRunning else { return }
        Task {
            await batchWorker.stop()
        }
    }
}
