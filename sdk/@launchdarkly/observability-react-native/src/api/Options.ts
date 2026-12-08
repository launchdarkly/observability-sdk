import { Attributes } from '@opentelemetry/api'
import type { ObservabilityOptions } from './ObservabilityOptions'

export type NetworkRecordingOptions = {
	/**
	 * This enables recording XMLHttpRequest and Fetch headers and bodies.
	 * @default false
	 */
	recordHeadersAndBody?: boolean
	/**
	 * Request and response headers where the value is not recorded.
	 * The header value is replaced with '[REDACTED]'.
	 * These headers are case-insensitive.
	 * `recordHeadersAndBody` needs to be enabled.
	 * This option will be ignored if `headerKeysToRecord` is set.
	 * @example
	 * networkHeadersToRedact: ['Secret-Header', 'Plain-Text-Password']
	 */
	networkHeadersToRedact?: string[]
	/**
	 * Specifies the keys for request/response JSON body that should not be recorded.
	 * The body value is replaced with '[REDACTED]'.
	 * These keys are case-insensitive.
	 * `recordHeadersAndBody` needs to be `true`. Otherwise this option will be ignored.
	 * @example bodyKeysToRedact: ['secret-token', 'plain-text-password']
	 */
	networkBodyKeysToRedact?: string[]
	/**
	 * Specifies the keys for request/response headers to record.
	 * This option will override `networkHeadersToRedact` if specified.
	 * `recordHeadersAndBody` needs to be `true`. Otherwise this option will be ignored.
	 * @example headerKeysToRecord: ['id', 'pageNumber']
	 */
	headerKeysToRecord?: string[]
	/**
	 * Specifies the keys for request/response JSON body to record.
	 * This option will override `networkBodyKeysToRedact` if specified.
	 * `recordHeadersAndBody` needs to be `true`. Otherwise this option will be ignored.
	 * @example bodyKeysToRecord: ['id', 'pageNumber']
	 */
	bodyKeysToRecord?: string[]
}

/**
 * Options for the React Native observability plugin: the {@link ObservabilityOptions} shared with
 * the Flutter SDK, plus React Native specific settings.
 */
export interface ReactNativeOptions extends ObservabilityOptions {
	/**
	 * Additional resource attributes to include in telemetry data.
	 * @deprecated Use {@link ObservabilityOptions.attributes}.
	 */
	resourceAttributes?: Attributes

	/**
	 * Specifies where the backend of the app lives. If specified, the SDK will attach tracing headers to outgoing requests whose destination URLs match a substring or regexp from this list, so that backend errors can be linked back to the session.
	 * If 'true' is specified, all requests to the current domain will be matched.
	 * @example tracingOrigins: ['localhost', /^\//, 'backend.myapp.com']
	 */
	tracingOrigins?: boolean | (string | RegExp)[]

	/**
	 * URLs to not record headers and bodies for, and to not propagate trace
	 * headers (e.g. `traceparent`) to. Each entry is matched as a
	 * case-insensitive substring of the full request URL; a match suppresses
	 * both recording and trace-header propagation for that request.
	 * @example urlBlocklist: ['localhost', 'backend.myapp.com']
	 */
	urlBlocklist?: string[]

	/**
	 * Maximum inactivity, in milliseconds, before a JS reload starts a new session.
	 * @deprecated Use {@link ObservabilityOptions.sessionBackgroundTimeout}. On iOS and
	 * Android the native SDK owns the session; this value only applies to the JavaScript
	 * fallback used when the native module is unavailable (for example in Expo Go).
	 */
	sessionTimeout?: number

	/**
	 * Debug mode - enables additional logging.
	 * @default false
	 */
	debug?: boolean

	/**
	 * Whether errors tracking is disabled.
	 * @deprecated Use `traces: { includeErrors: false }`.
	 */
	disableErrorTracking?: boolean

	/**
	 * Whether logs are disabled.
	 * @deprecated Use `logsApiLevel: ObservabilityLogLevel.none`.
	 */
	disableLogs?: boolean

	/**
	 * Disables public custom tracing APIs (`startSpan`, `startActiveSpan`,
	 * `withSpan`, `getTracer()`, `track`, `runWithHeaders`, `startWithHeaders`).
	 * SDK auto-instrumentation (network requests, internal telemetry) is unaffected.
	 * @deprecated Use `traces: { includeSpans: false }`.
	 */
	disableTraces?: boolean

	/**
	 * Whether metrics are disabled.
	 * @deprecated Use `metricsEnabled: false`.
	 */
	disableMetrics?: boolean

	/**
	 * Options for recording network request and response headers and bodies,
	 * with controls for redacting sensitive data.
	 */
	networkRecording?: NetworkRecordingOptions

	/**
	 * The time window, in milliseconds, during which repeated feature flag
	 * evaluations that resolve to the same result are deduplicated, so that only
	 * a single `feature_flag` exposure span is emitted per unique
	 * (flag key, value, variation, reason, context) within the window.
	 *
	 * This is useful for reducing exposure volume caused by frequent
	 * re-evaluations (for example, React re-renders).
	 *
	 * Set to `0` (the default) to disable deduplication and emit an exposure
	 * for every evaluation. Set a positive value to enable it.
	 *
	 * @default 0 (disabled)
	 */
	flagExposureDedupeWindowMillis?: number

	/**
	 * The maximum number of unique feature flag exposure keys tracked for
	 * deduplication at once. When exceeded, the least recently recorded keys are
	 * evicted to bound memory usage.
	 *
	 * @default 2000
	 */
	flagExposureDedupeMaxSize?: number

	/**
	 * The maximum number of spans and log records held in the in-memory export
	 * buffer before the oldest are dropped.
	 *
	 * On iOS and Android this bounds the queue of spans waiting to be handed to
	 * the native SDK, which then buffers and delivers them. In the JavaScript
	 * fallback (no native module) it bounds the OTLP upload buffer, which is
	 * memory only.
	 *
	 * @default 2048
	 */
	maxBufferSize?: number

	/**
	 * The delay, in milliseconds, between scheduled uploads of buffered spans
	 * and log records. Only applies to the JavaScript fallback used when the
	 * native module is unavailable; on iOS and Android the native SDK schedules
	 * delivery.
	 *
	 * @default 5000
	 */
	uploadIntervalMillis?: number
}
