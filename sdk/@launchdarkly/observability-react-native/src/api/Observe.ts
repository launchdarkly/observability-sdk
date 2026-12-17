import {
	Attributes,
	AttributeValue,
	Context,
	Span as OtelSpan,
	SpanOptions,
} from '@opentelemetry/api'
import { Metric } from './Metric'
import { RequestContext } from './RequestContext'
import { SessionInfo } from '../client/SessionManager'
import { LDTracer } from './LDTracer'
import { SpanScope, WithSpanOptions } from './SpanScope'
import { TrackProperties } from './TrackProperties'
import type { ClickEvent, ScreenViewOptions } from './Interactions'
import type { LogSeverity } from './ObservabilityOptions'
import type { ReactNativeOptions } from './Options'
import type { SessionReplayOptions } from './SessionReplayOptions'

export interface RecordLogOptions {
	/** Defaults to {@link LogSeverity.info}. */
	severity?: LogSeverity
	/** Recorded as `exception.stacktrace`. */
	stackTrace?: string
	properties?: TrackProperties
}

export interface StandaloneOptions {
	observability?: ReactNativeOptions
	/** Session replay requires the native module (iOS/Android) or the web build. */
	replay?: SessionReplayOptions
}

export interface RecordExceptionOptions {
	/** Overrides the error's own `stack`. */
	stackTrace?: string
	properties?: TrackProperties
}

export interface Observe {
	/**
	 * Record an error with optional context.
	 * @param error The error to record
	 * @param attributes Optional additionalattributes
	 * @param options Optional span options
	 */
	recordError(
		error: Error,
		attributes?: Attributes,
		options?: { span: OtelSpan },
	): void

	/**
	 * Record a metric value.
	 * @param metric The metric to record
	 */
	recordMetric(metric: Metric): void

	/**
	 * Record a count metric.
	 * @param metric The count metric to record
	 */
	recordCount(metric: Metric): void

	/**
	 * Record an increment metric.
	 * @param metric The increment metric to record
	 */
	recordIncr(metric: Metric): void

	/**
	 * Record a histogram metric.
	 * @param metric The histogram metric to record
	 */
	recordHistogram(metric: Metric): void

	/**
	 * Record an up/down counter metric.
	 * @param metric The up/down counter metric to record
	 */
	recordUpDownCounter(metric: Metric): void

	/**
	 * Export pending telemetry now instead of at the next export interval.
	 *
	 * When telemetry is exported from JavaScript (on web, and when the native
	 * module is unavailable), the promise resolves once the export requests
	 * finish, whether or not they succeed. On iOS and Android the telemetry is
	 * handed to the native SDK, which is asked to send it right away; the promise
	 * resolves without waiting for that upload. On iOS the native SDK can only send
	 * early when session replay is enabled; otherwise it sends on its own schedule.
	 *
	 * Called while the SDK is starting, it waits for the start to finish and then
	 * flushes. It resolves immediately when nothing is registered or the SDK is
	 * stopped.
	 */
	flush(): Promise<void>

	/**
	 * Record a log message.
	 * @param message The log message
	 * @param level The log level name (`'info'`, `'warn'`, ...) or a {@link LogSeverity}
	 * @param attributes Optional additional attributes
	 */
	recordLog(
		message: any,
		level: string | LogSeverity,
		attributes?: Attributes,
	): void

	/**
	 * Record a log message; mirrors Flutter's `LDObserve.recordLog`.
	 * @param message The log message
	 * @param options Severity (default {@link LogSeverity.info}), an optional stack trace, and
	 * properties; nested properties are flattened.
	 */
	recordLog(message: string, options?: RecordLogOptions): void

	/**
	 * Record an exception as an error span; mirrors Flutter's `LDObserve.recordException`.
	 * Non-`Error` values are converted with `String(value)`.
	 * @param exception The thrown value
	 * @param options An optional stack trace (defaults to the error's own) and properties
	 */
	recordException(exception: unknown, options?: RecordExceptionOptions): void

	/**
	 * Record a screen view as a `screen_view` span; mirrors Flutter's `LDObserve.trackScreenView`.
	 * Call it from your navigation container's state-change listener.
	 * @param name Screen name, recorded as `event.name`
	 * @param options Screen class, id, category and extra properties
	 */
	trackScreenView(name: string, options?: ScreenViewOptions): void

	/**
	 * Record a click or tap as a `click` span; mirrors Flutter's `LDObserve.trackClick`.
	 * Coordinates are in React Native points; on Android they are converted to physical pixels
	 * to match native taps.
	 */
	trackClick(click: ClickEvent): void

	/**
	 * Flush and stop observability, including native session replay. Terminal: observability
	 * cannot be restarted in this process. Mirrors Flutter's `LDObserve.shutdown`.
	 */
	shutdown(): Promise<void>

	/**
	 * The native observability SDK version reported at startup, or an empty string before
	 * initialization, on web, or when the native module is unavailable.
	 */
	readonly nativeVersion: string

	/**
	 * Start observability (and optionally session replay) without a LaunchDarkly client; mirrors
	 * Flutter's `LDObserve.initStandalone`. Use the `Observability` plugin instead when the app
	 * has a LaunchDarkly client. Resolves `true` once started, `false` if observability was
	 * already initialized or failed to start.
	 */
	initStandalone(
		mobileKey: string,
		options?: StandaloneOptions,
	): Promise<boolean>

	/**
	 * Add attributes to every span, log, error and metric recorded from now on,
	 * including auto-instrumented network spans and flag evaluation spans.
	 *
	 * Values are kept in memory for the current app process only; they are
	 * never persisted, so call this again after the app restarts. Calling it
	 * again merges with (and overwrites) earlier keys. A `null` or `undefined`
	 * value removes that key. Attributes passed to an individual call (for
	 * example `recordLog(message, level, attributes)`) take precedence. Keys
	 * in the SDK's own namespaces (`highlight.*`, `context.contextKeys.*`,
	 * `launchdarkly.*`, `session.*`) are ignored.
	 *
	 * Every attribute is also added to metrics, so each distinct value creates
	 * a new metric series; avoid high-cardinality values such as user ids.
	 *
	 * @param attributes The attributes to add
	 */
	setAttributes(
		attributes: Record<string, AttributeValue | null | undefined>,
	): void

	/**
	 * Stop adding attributes previously set with {@link setAttributes}.
	 * @param keys The attribute keys to remove
	 */
	removeAttributes(keys: string[]): void

	/**
	 * Record a custom track event as a `track` span.
	 *
	 * Mirrors the iOS and Android `LDObserve.track(...)` API (and `LDClient.track`):
	 * emits a span named `track` carrying the event `key`, an optional numeric
	 * `value` for LaunchDarkly numeric custom metrics, and any `properties` as
	 * additional span attributes.
	 *
	 * `properties` is a plain dictionary (like the native `[String: Any]` /
	 * `Map<String, Any?>` surfaces): nested objects are flattened with
	 * dot-separated keys (e.g. `user.id`), arrays of objects with indexed dotted
	 * keys (e.g. `products.0.price`), and homogeneous scalar arrays become array
	 * attributes. `null` / `undefined` values are skipped.
	 *
	 * @param key The key for the event.
	 * @param properties Optional data associated with the event; flattened and attached as span attributes.
	 * @param metricValue Optional numeric value used by LaunchDarkly experimentation for numeric custom metrics.
	 */
	track(key: string, properties?: TrackProperties, metricValue?: number): void

	/**
	 * Parse headers to extract request context.
	 * @param headers The headers to parse
	 */
	parseHeaders(headers: Record<string, string>): RequestContext

	/**
	 * Run a function with header context.
	 * @param name The span name
	 * @param headers The headers
	 * @param cb The callback function
	 * @param options Optional span options
	 */
	runWithHeaders(
		name: string,
		headers: Record<string, string>,
		cb: (span: OtelSpan) => any,
		options?: SpanOptions,
	): any

	/**
	 * Start a span with header context.
	 * @param spanName The span name
	 * @param headers The headers
	 * @param options Optional span options
	 */
	startWithHeaders(
		spanName: string,
		headers: Record<string, string>,
		options?: SpanOptions,
	): OtelSpan

	/**
	 * Start a new span without making it active.
	 * @param spanName The span name
	 * @param options Optional span options
	 */
	startSpan(spanName: string, options?: SpanOptions, ctx?: Context): OtelSpan

	/**
	 * Start a new active span and run a callback function within its context.
	 * @param spanName The span name
	 * @param fn The callback function to run with the active span
	 * @param options Optional span options
	 */
	startActiveSpan<T>(
		spanName: string,
		fn: (span: OtelSpan) => T,
		options?: SpanOptions,
		ctx?: Context,
	): T

	/**
	 * Start a span, run `fn` within it, and end the span automatically.
	 *
	 * This is an ergonomic wrapper over {@link startSpan} designed for React
	 * Native, where the active context is tracked only synchronously and is lost
	 * across each `await`. The {@link SpanScope} passed to `fn` exposes a
	 * {@link SpanScope.child} method that parents child spans off the captured
	 * context, so the hierarchy is preserved across `await`s and even under
	 * concurrent (`Promise.all`) work — without manually threading context.
	 *
	 * The span's status is set to `OK` on success, or `ERROR` (with the error
	 * recorded) if `fn` throws or returns a rejecting promise. If `fn` returns a
	 * promise, the span ends when it settles and the promise is returned.
	 *
	 * @param spanName The span name
	 * @param fn The callback to run within the span's scope
	 * @param options Optional span options, including an explicit `parent`
	 */
	withSpan<T>(
		spanName: string,
		fn: (scope: SpanScope) => T,
		options?: WithSpanOptions,
	): T

	/**
	 * Get the OpenTelemetry {@link LDTracer} backing this SDK.
	 *
	 * Returns a standard OpenTelemetry {@link Tracer} (`startSpan`,
	 * `startActiveSpan`) plus {@link LDTracer.withSpan} for async-safe nested
	 * spans in React Native. Use this to follow the official OpenTelemetry JS
	 * documentation or integrate a third-party library that expects a `Tracer`.
	 * The tracer is wired to the same exporter/sampler as the rest of the SDK.
	 *
	 * Before the SDK finishes initializing (or when `disableTraces` is set) this
	 * returns a no-op tracer, so it is always safe to call. `disableTraces` affects
	 * only public custom tracing APIs; SDK auto-instrumentation is unaffected.
	 */
	getTracer(): LDTracer

	/**
	 * Get the context from a span.
	 * @param span The span to get the context from
	 */
	getContextFromSpan(span: OtelSpan): Context

	/**
	 * Get the current session information.
	 */
	getSessionInfo(): SessionInfo

	/**
	 * Resolve the session id once initialization has settled the session,
	 * including any asynchronous *resume* of a persisted session.
	 *
	 * Integration hook for the session replay plugin's cold-start path: unlike
	 * {@link getSessionInfo}, which returns the provisional id synchronously,
	 * this waits so native is seeded with the same id the JS SDK ultimately uses
	 * instead of a provisional id that a persisted resume would later replace.
	 * Bounded by `timeoutMs`; falls back to the provisional id (or `undefined`)
	 * so a slow or failed init never blocks the caller.
	 */
	getSessionIdWhenReady(timeoutMs?: number): Promise<string | undefined>

	/**
	 * Stop the observability client.
	 */
	stop(): Promise<void>

	/**
	 * Check if the observability client is initialized.
	 */
	isInitialized(): boolean
}
