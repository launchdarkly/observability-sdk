import UIKit
import LaunchDarkly
import LaunchDarklyObservability
import LaunchDarklySessionReplay
import LaunchDarklyKSCrash

/// Test-app settings that the SDK reads once at start, so a change takes effect at the next launch.
enum TestAppSettings {
    /// Whether undelivered logs, traces and metrics are kept on disk for the next launch. On unless switched off,
    /// as in the SDK.
    static let eventPersistenceKey = "testApp.eventPersistence"

    static var isEventPersistenceEnabled: Bool {
        UserDefaults.standard.object(forKey: eventPersistenceKey) as? Bool ?? true
    }

    /// Whether Session Replay records the view hierarchy instead of screenshots. On unless switched off, unlike in the
    /// SDK, where screenshots are the default.
    static let viewHierarchyReplayKey = "testApp.viewHierarchyReplay"

    static var isViewHierarchyReplayEnabled: Bool {
        UserDefaults.standard.object(forKey: viewHierarchyReplayKey) as? Bool ?? true
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey : Any]? = nil
    ) -> Bool {        
        guard let secrets = Bundle.main.infoDictionary,
              let mobileKey = secrets["mobileKey"] as? String, !mobileKey.isEmpty else {
            fatalError("Missing mobileKey in Info.plist. See Secrets.xcconfig.example.")
        }
        let otlpEndpoint = secrets["otlpEndpoint"] as? String
        let backendUrl = secrets["backendUrl"] as? String
        let config = { () -> LDConfig in
            var config = LDConfig(
                    mobileKey: mobileKey,
                    autoEnvAttributes: .enabled
                )
            config.plugins = [
                Observability(options: .init(
                    isEnabled: true,
                    serviceName: "observability-ios-test-app",
                    otlpEndpoint: otlpEndpoint,
                    backendUrl: backendUrl,
                    resourceAttributes: ["test-options-attribute": .string("ios-test-app")],
                    sessionBackgroundTimeout: 3,
                    crashReporting: .ksCrash,
                    persistence: TestAppSettings.isEventPersistenceEnabled ? .enabled : .disabled
                   )),
                SessionReplay(options: .init(
                    isEnabled: true,
                    privacy: .init(
                        maskTextInputs: true,
                        maskWebViews: true,
                        maskLabels: false,
                        maskImages: false,
                        maskAccessibilityIdentifiers: ["email-field", "password-field", "card-brand-chip", "10"],
                    ),
                    captureMode: TestAppSettings.isViewHierarchyReplayEnabled ? .viewHierarchy() : .image
                ))
            ]
            
            return config
        }()
        GlobalAttributesRepro.applyGlobalAttributes()
//        
//        let config = { () -> LDConfig in
//            var config = LDConfig(
//                    mobileKey: mobileKey,
//                    autoEnvAttributes: .enabled
//                )
//            config.plugins = [
//                Observability(options: .init(
//                    isEnabled: true,
//                    serviceName: "observability-ios-test-app",
//                    instrumentation: .disabled,
//                   )),
//            ]
//            return config
//        }()
        
        let context = { () -> LDContext in
            var contextBuilder = LDContextBuilder(
                key: "12345"
            )
            contextBuilder.kind("user")
            do {
                return try contextBuilder.build().get()
            } catch {
                abort()
            }
        }()
        

        let completion = { (timedOut: Bool) -> Void in
            if timedOut {
                // Client may not have the most recent flags for the configured context
            } else {
                // Client has received flags for the configured context
            }
        }
        LDClient.start(
            config: config,
            context: context,
            startWaitSeconds: 5.0,
            completion: completion
        )
        
        flagEvaluation()

        return true
    }
    
  
    lazy var client = LDClient.get()!
    let flagKey = "feature1"
    lazy var flagObserverOwner = flagKey as LDObserverOwner
  
    func flagEvaluation() {
        let key = flagKey
        let value = client.boolVariation(forKey: key, defaultValue: false)
        print("sync \(key) value=", value)
        client.observe(keys: [key], owner: flagObserverOwner, handler: { changedFlags in
            if let value = changedFlags[key] {
                print("observe \(key) value=", value)
            }
        })
    }
}
