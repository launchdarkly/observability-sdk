import type { Attributes } from '@opentelemetry/api'
import type { LDContext } from '@launchdarkly/js-sdk-common'

/**
 * Minimum severity of logs exported through the logs API, using OpenTelemetry severity numbers.
 * Matches `ObservabilityLogLevel` in the Flutter, iOS, and Android SDKs.
 */
export enum ObservabilityLogLevel {
	trace = 1,
	debug = 5,
	info = 9,
	warn = 13,
	error = 17,
	fatal = 21,
	/** Exports no logs. */
	none = 0x7fffffff,
}

/** Severity of a recorded log, using OpenTelemetry severity numbers. Matches Flutter's `LogSeverity`. */
export enum LogSeverity {
	trace = 1,
	debug = 5,
	info = 9,
	warn = 13,
	error = 17,
	fatal = 21,
}

export interface TracesOptions {
	/**
	 * Whether errors are recorded (automatic error instrumentation and `recordError` / `recordException`).
	 * @default true
	 */
	includeErrors?: boolean
	/**
	 * Whether custom spans are recorded.
	 * @default true
	 */
	includeSpans?: boolean
}

export interface AnalyticsOptions {
	/**
	 * Whether taps on native views are detected and recorded as `click` spans and Session Replay
	 * `Click` events. On web this controls click analytics.
	 * @default true
	 */
	taps?: boolean
	/**
	 * Whether screen views reported with `LDObserve.trackScreenView` are recorded as `screen_view`
	 * spans. On web this controls page views.
	 * @default true
	 */
	views?: boolean
	/**
	 * Whether `track` events are recorded as `track` spans.
	 * @default true
	 */
	trackEvents?: boolean
	/**
	 * Whether app foreground/background transitions are recorded (iOS and Android).
	 * @default true
	 */
	appLifecycle?: boolean
	/**
	 * Whether app launches are recorded (iOS and Android).
	 * @default true
	 */
	appLaunch?: boolean
}

export interface InstrumentationOptions {
	/**
	 * Whether launch-time performance telemetry is recorded (iOS and Android).
	 * @default true
	 */
	launchTimes?: boolean
	/**
	 * Whether native crashes are reported (MetricKit on iOS, the OpenTelemetry crash reporter on
	 * Android). Off by default because React Native apps usually ship their own crash reporter;
	 * JavaScript errors are recorded regardless.
	 * @default false
	 */
	crashReporting?: boolean
}

/**
 * On-disk storage for logs, traces and metrics that haven't been delivered yet, so that a later
 * launch delivers them after the app is killed, crashes, or loses its network (iOS and Android).
 * Session replay is not stored.
 */
export interface PersistenceOptions {
	/**
	 * Whether undelivered events are stored.
	 * @default true
	 */
	isEnabled?: boolean
	/**
	 * The most the stored events may take on disk, in bytes. Events past it are still delivered,
	 * from memory only. Zero or less means the default.
	 * @default 5000000 (5 MB)
	 */
	maxBytes?: number
}

/**
 * Observability options shared with the Flutter SDK. On iOS and Android they configure the native
 * observability SDK, which delivers and buffers the telemetry; on web they configure
 * `@launchdarkly/observability`.
 */
export interface ObservabilityOptions {
	/**
	 * Whether observability is enabled.
	 * @default true
	 */
	isEnabled?: boolean

	/**
	 * The OpenTelemetry `service.name`.
	 * @default 'launchdarkly-observability-react-native'
	 */
	serviceName?: string

	/**
	 * The OpenTelemetry `service.version`. Defaults to the host app's version on iOS and Android.
	 */
	serviceVersion?: string

	/**
	 * The endpoint URL for the OTLP exporter.
	 * @default 'https://otel.observability.app.launchdarkly.com:4318'
	 */
	otlpEndpoint?: string

	/**
	 * The backend URL for the application. Session replay uploads to this backend too.
	 * @default 'https://pub.observability.app.launchdarkly.com'
	 */
	backendUrl?: string

	/**
	 * A friendly name for the session's context in the observability UI. A string is used as-is on
	 * every platform. A function is called with each identified context; return `undefined` to use
	 * the default identifier.
	 */
	contextFriendlyName?: string | ((context: LDContext) => string | undefined)

	/**
	 * Additional resource attributes included with all telemetry.
	 */
	attributes?: Attributes

	/**
	 * Custom headers to include with OTLP exports.
	 */
	customHeaders?: Record<string, string>

	/**
	 * How long, in milliseconds, the app can stay in the background before the next foreground
	 * starts a new session.
	 * @default 900000 (15 minutes)
	 */
	sessionBackgroundTimeout?: number

	/**
	 * Minimum severity of exported logs.
	 * @default ObservabilityLogLevel.trace (every log is exported)
	 */
	logsApiLevel?: ObservabilityLogLevel

	traces?: TracesOptions

	/**
	 * Whether metrics are recorded.
	 * @default true
	 */
	metricsEnabled?: boolean

	analytics?: AnalyticsOptions

	instrumentation?: InstrumentationOptions

	/**
	 * Keeps undelivered logs, traces and metrics on disk for a later launch to deliver (iOS and
	 * Android; ignored on web). Off unless set: pass `{}` to store up to 5 MB.
	 */
	persistence?: PersistenceOptions
}
