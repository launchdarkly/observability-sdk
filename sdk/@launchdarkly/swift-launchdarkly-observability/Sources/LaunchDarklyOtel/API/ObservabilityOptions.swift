import Foundation
import OSLog
@_exported import OpenTelemetryApi

/// Configuration options for the LaunchDarkly Observability plugin.
///
/// Pass an instance to the plugin at initialisation to control the OTLP exporter
/// endpoint, telemetry levels, automatic instrumentation, and crash reporting.
public struct ObservabilityOptions {
    public enum Defaults {
        public static let otlpEndpoint = "https://otel.observability.app.launchdarkly.com:4318"
        public static let backendUrl = "https://pub.observability.app.launchdarkly.com"
    }

    public enum LogLevel: Int, Comparable, CustomStringConvertible, CaseIterable {
        case
        trace = 1,
        trace2,
        trace3,
        trace4,
        debug,
        debug2,
        debug3,
        debug4,
        info,
        info2,
        info3,
        info4,
        warn,
        warn2,
        warn3,
        warn4,
        error,
        error2,
        error3,
        error4,
        fatal,
        fatal2,
        fatal3,
        fatal4,
        `none`
        
        public var description: String {
            switch self {
            case .trace:
                return "TRACE"
            case .trace2:
                return "TRACE2"
            case .trace3:
                return "TRACE3"
            case .trace4:
                return "TRACE4"
            case .debug:
                return "DEBUG"
            case .debug2:
                return "DEBUG2"
            case .debug3:
                return "DEBUG3"
            case .debug4:
                return "DEBUG4"
            case .info:
                return "INFO"
            case .info2:
                return "INFO2"
            case .info3:
                return "INFO3"
            case .info4:
                return "INFO4"
            case .warn:
                return "WARN"
            case .warn2:
                return "WARN2"
            case .warn3:
                return "WARN3"
            case .warn4:
                return "WARN4"
            case .error:
                return "ERROR"
            case .error2:
                return "ERROR2"
            case .error3:
                return "ERROR3"
            case .error4:
                return "ERROR4"
            case .fatal:
                return "FATAL"
            case .fatal2:
                return "FATAL2"
            case .fatal3:
                return "FATAL3"
            case .fatal4:
                return "FATAL4"
            case .none:
                return "NONE"
            }
        }
        
        public static func < (lhs: Self, rhs: Self) -> Bool {
            lhs.rawValue < rhs.rawValue
        }
    }
    public struct AppTracing {
        public static var enabled: Self {
            .init()
        }
        
        public static var disabled: Self {
            .init(includeErrors: false, includeSpans: false)
        }
        
        public init(includeErrors: Bool = true, includeSpans: Bool = true) {
            self.includeErrors = includeErrors
            self.includeSpans = includeSpans
        }
        var includeErrors = true
        var includeSpans = true
    }
    public enum AppMetrics {
        case enabled, disabled
    }
    public enum CrashReportingSource {
        /// Apple's MetricKit crash diagnostics. Needs no extra dependency.
        case metricKit
        /// A crash reporter from another product, such as KSCrash from
        /// `LaunchDarklyKSCrash`.
        case provider(CrashReportingProvider)
        case none
    }
    public struct CrashReporting {
        public let source: CrashReportingSource
        public static var disabled: Self {
            .init(source: .none)
        }
        public static var metricKit: Self {
            .init(source: .metricKit)
        }

        @available(*, unavailable, message: "KSCrash moved to the LaunchDarklyKSCrash product. Add it and use `.ksCrash`.")
        public static var enabled: Self {
            .init(source: .none)
        }

        public init(source: CrashReportingSource) {
            self.source = source
        }
    }
    /// Whether logs, traces and metrics not yet delivered are kept on disk, so that a later launch delivers them
    /// after the app is terminated, crashes, or runs out of network.
    public struct Persistence {
        public static var enabled: Self {
            .init()
        }

        public static var disabled: Self {
            .init(isEnabled: false)
        }

        public let isEnabled: Bool
        /// The most the stored events may take on disk, in bytes. Events past it are still delivered, from memory
        /// only. Zero or less means the default, 5 MB.
        public let maxBytes: Int

        public init(isEnabled: Bool = true, maxBytes: Int = 5_000_000) {
            self.isEnabled = isEnabled
            self.maxBytes = maxBytes
        }
    }
    public enum FeatureFlag {
        case enabled
        case disabled
        
        public var isEnabled: Bool {
            switch self {
            case .enabled: return true
            case .disabled: return false
            }
        }
    }
    public enum TracingOriginsOption {
        case enabled([String])
        case enabledRegex([String])
        case disabled
    }
    public struct Instrumentation {
        public let urlSession: FeatureFlag
        /// Whether to run the user-tap detection machinery (issuing tap events from the
        /// captured touch stream). Publishing those taps as OpenTelemetry `click` spans is
        /// governed separately by ``Analytics/taps``; Session Replay capture is unaffected
        /// by either flag.
        public let userTaps: FeatureFlag
        public let memory: FeatureFlag
        public let memoryWarnings: FeatureFlag
        public let cpu: FeatureFlag
        /// Whether to emit launch-time performance telemetry. On Android this also gates the legacy
        /// TTID/TTFD histograms. On both platforms it gates the `app.start` span event on `app_launch`
        /// (cold/warm via `start.type`, with `start.duration_ms`): when this flag is disabled the
        /// `app.start` event is omitted and the `app_launch` span is anchored at the launch-detection
        /// time (rather than back-dated to process start) so it carries no startup duration. The
        /// `app_launch` span itself (with `event.launch_type` and version fields) is still emitted when
        /// ``Analytics/appLaunch`` is enabled. Defaults to `.disabled`.
        public let launchTimes: FeatureFlag
        /// Whether to automatically detect screen changes by swizzling
        /// `UIViewController`. This drives both the `screen_view` span (gated
        /// separately by ``Analytics/screenViews``) and Session Replay `Navigate`
        /// events. Defaults to `.enabled`.
        public let screens: FeatureFlag
        
        /// Every automatic instrumentation feature enabled.
        public static var enabled: Self {
            .init(urlSession: .enabled, userTaps: .enabled, memory: .enabled, memoryWarnings: .enabled, cpu: .enabled, launchTimes: .enabled, screens: .enabled)
        }
        
        /// Every automatic instrumentation feature disabled. Note this also turns off user-tap
        /// detection (so no `click` spans are emitted regardless of ``Analytics/taps``) and
        /// automatic screen detection (so no `screen_view`/Session Replay `Navigate` events).
        public static var disabled: Self {
            .init(urlSession: .disabled, userTaps: .disabled, memory: .disabled, memoryWarnings: .disabled, cpu: .disabled, launchTimes: .disabled, screens: .disabled)
        }
        
        public init(
            urlSession: FeatureFlag = .disabled,
            userTaps: FeatureFlag = .enabled,
            memory: FeatureFlag = .disabled,
            memoryWarnings: FeatureFlag = .disabled,
            cpu: FeatureFlag = .disabled,
            launchTimes: FeatureFlag = .enabled,
            screens: FeatureFlag = .enabled
        ) {
            self.urlSession = urlSession
            self.userTaps = userTaps
            self.memory = memory
            self.memoryWarnings = memoryWarnings
            self.cpu = cpu
            self.launchTimes = launchTimes
            self.screens = screens
        }
    }
    /// Configuration for product analytics telemetry.
    ///
    /// Controls which user-behaviour signals are emitted as OpenTelemetry spans.
    public struct Analytics {
        /// Whether to publish a `click` span for each detected tap. Tap detection itself
        /// is governed by ``Instrumentation/userTaps``; if that is disabled no taps are
        /// issued and this flag has no effect. Capture for Session Replay is unaffected
        /// by either flag.
        public let taps: FeatureFlag
        /// Whether to emit a `track` span when a custom event is tracked
        /// (via the LD `afterTrack` hook or ``LDObserve/track(key:properties:metricValue:)``).
        public let trackEvents: FeatureFlag
        /// Whether to emit a `screen_view` span when a screen is shown
        /// (automatically via the `UIViewController` swizzle or manually via
        /// ``LDObserve/trackScreenView(name:screenClass:screenId:category:)``).
        ///
        /// This only gates the span. Automatic screen *detection* (and therefore
        /// Session Replay `Navigate` events) is controlled by
        /// ``Instrumentation/screens``.
        public let screenViews: FeatureFlag
        /// Whether to emit app-lifecycle spans (`app_foreground`, `app_background`)
        /// as the app moves between foreground and background states. Maps to the
        /// analytics taxonomy app-lifecycle events.
        public let appLifecycle: FeatureFlag
        /// Whether to emit an `app_launch` span (with `event.launch_type` and version
        /// fields) once per process launch. Maps to the analytics taxonomy `app_launch`
        /// event. The cold/warm startup dimension (`app.start` span event with
        /// `start.type`/`start.duration_ms`) is attached only when
        /// ``Instrumentation/launchTimes`` is also enabled.
        public let appLaunch: FeatureFlag
        
        public static var enabled: Self {
            .init(taps: .enabled, trackEvents: .enabled, screenViews: .enabled, appLifecycle: .enabled, appLaunch: .enabled)
        }
        
        public static var disabled: Self {
            .init(taps: .disabled, trackEvents: .disabled, screenViews: .disabled, appLifecycle: .disabled, appLaunch: .disabled)
        }
        
        public init(taps: FeatureFlag = .enabled,
                    trackEvents: FeatureFlag = .enabled,
                    screenViews: FeatureFlag = .enabled,
                    appLifecycle: FeatureFlag = .enabled,
                    appLaunch: FeatureFlag = .enabled) {
            self.taps = taps
            self.trackEvents = trackEvents
            self.screenViews = screenViews
            self.appLifecycle = appLifecycle
            self.appLaunch = appLaunch
        }
    }
    public var isEnabled: Bool
    public var serviceName: String
    public var serviceVersion: String
    public var otlpEndpoint: String
    public var backendUrl: String
    public var contextFriendlyName: String?
    public var resourceAttributes: [String: AttributeValue]
    public var customHeaders: [String: String]
    public var tracingOrigins: TracingOriginsOption
    public var urlBlocklist: [String]
    public var sessionBackgroundTimeout: TimeInterval
    public var flagExposureDedupeWindow: TimeInterval
    public var isDebug: Bool
    public var logsApiLevel: LogLevel
    public var metricsApi: AppMetrics
    public var tracesApi: AppTracing
    public var log: OSLog
    public var crashReporting: CrashReporting
    public var instrumentation: Instrumentation
    public var analytics: Analytics
    public var persistence: Persistence
    /// How often queued logs, traces, metrics and session replay data are sent, in seconds. Zero or less means the
    /// default, 1.5 seconds.
    public var uploadInterval: TimeInterval
    
    /// Creates a configuration for the Observability plugin.
    ///
    /// - Parameters:
    ///   - isEnabled: Whether the plugin emits telemetry. When `false` the plugin is installed
    ///     but no logs, traces, or metrics are exported. Defaults to `true`.
    ///   - serviceName: The OpenTelemetry `service.name` attribute reported with every signal.
    ///     Defaults to `"observability-swift"`.
    ///   - serviceVersion: The OpenTelemetry `service.version` attribute reported with every
    ///     signal. Defaults to `"0.1.0"`.
    ///   - otlpEndpoint: The OTLP/HTTP exporter endpoint. `nil` or an empty string falls back
    ///     to ``Defaults/otlpEndpoint``.
    ///   - backendUrl: The backend URL used for non-OTLP operations (e.g. session metadata).
    ///     `nil` or an empty string falls back to ``Defaults/backendUrl``.
    ///   - contextFriendlyName: An optional human-readable name attached to the LaunchDarkly
    ///     context for this session. Defaults to `nil`.
    ///   - resourceAttributes: Additional OpenTelemetry resource attributes merged into every
    ///     signal. Defaults to an empty dictionary.
    ///   - customHeaders: Extra HTTP headers added to OTLP exports (e.g. for proxies or auth).
    ///     Defaults to an empty dictionary.
    ///   - tracingOrigins: Which outgoing request origins should propagate distributed tracing
    ///     headers. Defaults to ``TracingOriginsOption/disabled``.
    ///   - urlBlocklist: URL patterns to exclude from automatic URLSession instrumentation.
    ///     Defaults to an empty array.
    ///   - sessionBackgroundTimeout: How long the app may stay in the background before the
    ///     current session is ended. Defaults to 15 minutes.
    ///   - flagExposureDedupeWindow: How long, in seconds, an identical flag evaluation — the same
    ///     flag key, value, variation, reason, and context — is suppressed before it is recorded
    ///     again. The window resets when the evaluation context changes after an identify. Zero or
    ///     less records every evaluation. Defaults to 10 minutes.
    ///   - isDebug: Enables verbose internal logging and other debug behaviour. Defaults to
    ///     `false`.
    ///   - logsApiLevel: Minimum severity of logs forwarded to the OpenTelemetry logs pipeline.
    ///     Use ``LogLevel/none`` to disable logs entirely. Defaults to ``LogLevel/info``.
    ///   - tracesApi: Controls automatic trace generation (errors and spans). Use
    ///     ``AppTracing/disabled`` to turn tracing off. Defaults to ``AppTracing/enabled``.
    ///   - metricsApi: Controls metric export. Use ``AppMetrics/disabled`` to turn metrics
    ///     off. Defaults to ``AppMetrics/enabled``.
    ///   - log: The `OSLog` used for the plugin's own diagnostic output. Defaults to a logger
    ///     under subsystem `"com.launchdarkly"` and category `"LaunchDarklyObservabilityPlugin"`.
    ///   - crashReporting: Crash-reporting configuration, including which provider to use.
    ///     Defaults to ``CrashReporting/disabled``, since crash reporters install process-wide
    ///     handlers that another crash reporter in the app would contend with. Pass
    ///     ``CrashReporting/metricKit`` for MetricKit, or `.ksCrash` after adding the
    ///     `LaunchDarklyKSCrash` product for KSCrash.
    ///   - instrumentation: Per-feature toggles for automatic instrumentation (URLSession,
    ///     user taps, memory, CPU, launch times, …). Defaults to all features disabled
    ///     except user-tap detection, which is enabled.
    ///     Automatic screen detection (`screens`), which is enabled.
    ///   - analytics: Toggles for analytics telemetry (taps, track events).
    ///     Defaults to taps enabled and track events enabled.
    ///   - persistence: Whether logs, traces and metrics not yet delivered are kept on disk for a
    ///     later launch to deliver. Defaults to ``Persistence/disabled``.
    ///   - uploadInterval: How often queued logs, traces, metrics and session replay data are sent, in
    ///     seconds. Defaults to 1.5 seconds.
    public init(
        isEnabled: Bool = true,
        serviceName: String = "observability-swift",
        serviceVersion: String = "0.1.0",
        otlpEndpoint: String? = nil,
        backendUrl: String? = nil,
        contextFriendlyName: String? = nil,
        resourceAttributes: [String: AttributeValue] = [:],
        customHeaders: [String: String] = [:],
        tracingOrigins: TracingOriginsOption = .disabled,
        urlBlocklist: [String] = [],
        sessionBackgroundTimeout: TimeInterval = 15 * 60,
        flagExposureDedupeWindow: TimeInterval = 10 * 60,
        isDebug: Bool = false,
        logsApiLevel: LogLevel = .info,
        tracesApi: AppTracing = .enabled,
        metricsApi: AppMetrics = .enabled,
        log: OSLog = OSLog(subsystem: "com.launchdarkly", category: "LaunchDarklyObservabilityPlugin"),
        crashReporting: CrashReporting = .disabled,
        instrumentation: Instrumentation = .init(),
        analytics: Analytics = .init(),
        persistence: Persistence = .disabled,
        uploadInterval: TimeInterval = BatchWorker.defaultInterval
    ) {
        self.serviceName = serviceName
        self.serviceVersion = serviceVersion
        self.otlpEndpoint = otlpEndpoint.flatMap { $0.isEmpty ? nil : $0 } ?? Defaults.otlpEndpoint
        self.backendUrl = backendUrl.flatMap { $0.isEmpty ? nil : $0 } ?? Defaults.backendUrl
        self.contextFriendlyName = contextFriendlyName
        self.resourceAttributes = resourceAttributes
        self.customHeaders = customHeaders
        self.tracingOrigins = tracingOrigins
        self.urlBlocklist = urlBlocklist
        self.sessionBackgroundTimeout = sessionBackgroundTimeout
        self.flagExposureDedupeWindow = flagExposureDedupeWindow
        self.isDebug = isDebug
        self.logsApiLevel = logsApiLevel
        self.tracesApi = tracesApi
        self.metricsApi = metricsApi
        self.log = log
        self.crashReporting = crashReporting
        self.instrumentation = instrumentation
        self.analytics = analytics
        self.persistence = persistence
        self.uploadInterval = uploadInterval
        self.isEnabled = isEnabled
    }
}

