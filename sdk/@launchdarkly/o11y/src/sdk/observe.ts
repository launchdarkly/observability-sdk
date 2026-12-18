import {
	Attributes,
	AttributeValue,
	Context,
	Counter,
	Gauge,
	Histogram,
	Span,
	SpanOptions,
	SpanStatusCode,
	UpDownCounter,
} from '@opentelemetry/api'
import {
	ATTR_EXCEPTION_ID,
	ATTR_LOG_MESSAGE,
	ATTR_LOG_SEVERITY,
	Callback,
	flush as flushOtel,
	getMeter,
	getTracer,
	LOG_SPAN_NAME,
	setupBrowserTracing,
	shutdown,
} from '../client/otel'
import type { Observe } from '../api/observe'
import { getNoopSpan } from '../client/otel/utils'
import {
	ConsoleMessage,
	ErrorMessage,
	ErrorMessageType,
} from '../client/types/shared-types'
import { parseError } from '../client/utils/errors'
import {
	type Hook,
	LaunchDarklyIntegration,
	type LDClient,
	CONTEXT_SCOPE_CONTEXT_KEYS_ATTR,
} from '../integrations/launchdarkly'
import type { IntegrationClient } from '../integrations'
import type { OTelMetric as Metric, RecordMetric } from '../client/types/types'
import {
	ALL_CONSOLE_METHODS,
	ConsoleMethods,
	MetricCategory,
	MetricName,
} from '../client/types/client'
import { metricInstrumentOptions } from '../client/utils/metricUnits'
import { ConsoleListener } from '../client/listeners/console-listener'
import stringify from 'json-stringify-safe'
import {
	ERROR_PATTERNS_TO_IGNORE,
	ERRORS_TO_IGNORE,
} from '../client/constants/errors'
import { ErrorListener } from '../client/listeners/error-listener'
import { LDPluginEnvironmentMetadata } from '../plugins/plugin'
import {
	PerformanceListener,
	PerformancePayload,
} from '../client/listeners/performance-listener/performance-listener'
import {
	JankListener,
	JankPayload,
} from '../client/listeners/jank-listener/jank-listener'
import { ExportSampler } from '../client/otel/sampling/ExportSampler'
import { CustomSampler } from '../client/otel/sampling/CustomSampler'
import { getSdk, Sdk } from '../client/graph/generated/operations'
import { GraphQLClient } from 'graphql-request'
import { getGraphQLRequestWrapper } from '../client/utils/graph'
import { internalLog } from './util'
import { getPersistentSessionSecureID } from '../client/utils/sessionStorage/highlightSession'
import { WebVitalsListener } from '../client/listeners/web-vitals-listener/web-vitals-listener'
import { getPerformanceMethods } from '../client/utils/performance/performance'
import {
	ViewportResizeListener,
	type ViewportResizeListenerArgs,
} from '../client/listeners/viewport-resize-listener'
import {
	NetworkPerformanceListener,
	NetworkPerformancePayload,
} from '../client/listeners/network-listener/performance-listener'
import { LongtaskListener } from '../client/listeners/longtask-listener'
import { ReportingObserverListener } from '../client/listeners/reporting-observer-listener'
import randomUuidV4 from '../client/utils/randomUuidV4'
import {
	applyErrorMessageSanitizer,
	formatSanitizedCause,
	getExceptionType,
	recordException,
} from '../client/otel/recordException'
import { ObserveOptions, ProductAnalyticsEvents } from '../client/types/observe'
import { isMetricSafeNumber } from '../client/utils/utils'
import * as SemanticAttributes from '@opentelemetry/semantic-conventions'
import {
	redactLaunchDarklyContext,
	sanitizeUrl,
} from '../client/listeners/network-listener/utils/network-sanitizer'
import { setSdkDebugLogging } from '../client/utils/sdkLogger'
import {
	capturedQueryParamNames,
	LANDING_REFERRER_ATTR,
	landingReferrer,
	pickQueryParams,
} from '../client/utils/queryParams'
import { PathListener } from '../client/listeners/path-listener'

// Attribute namespaces the SDK sets itself; `setAttributes` ignores them.
const RESERVED_ATTRIBUTE_PREFIXES = [
	'highlight.',
	`${CONTEXT_SCOPE_CONTEXT_KEYS_ATTR}.`,
	'launchdarkly.',
	'session.',
]

function isReservedAttributeKey(key: string): boolean {
	return RESERVED_ATTRIBUTE_PREFIXES.some((prefix) => key.startsWith(prefix))
}

function isPrimitiveAttributeValue(value: unknown): boolean {
	return (
		typeof value === 'string' ||
		typeof value === 'number' ||
		typeof value === 'boolean'
	)
}

function isAttributeValue(value: unknown): value is AttributeValue {
	if (Array.isArray(value)) {
		return value.every(
			(v) =>
				v === null || v === undefined || isPrimitiveAttributeValue(v),
		)
	}
	return isPrimitiveAttributeValue(value)
}

export class ObserveSDK implements Observe {
	/** Verbose project ID that is exposed to users. Legacy users may still be using ints. */
	organizationID!: string
	private readonly _options: ObserveOptions & {
		projectId: string
		sessionSecureId: string
	}
	private readonly _integrations: IntegrationClient[] = []
	private readonly _gauges: Map<string, Gauge> = new Map<string, Gauge>()
	private readonly _counters: Map<string, Counter> = new Map<
		string,
		Counter
	>()
	private readonly _histograms: Map<string, Histogram> = new Map<
		string,
		Histogram
	>()
	private readonly _up_down_counters: Map<string, UpDownCounter> = new Map<
		string,
		UpDownCounter
	>()
	private readonly sampler: ExportSampler = new CustomSampler()
	private _started = false
	private _ldContextKeys: Attributes | undefined
	// Set with `setAttributes`. Held in memory only, for this page load.
	private readonly _globalAttributes = new Map<string, AttributeValue>()
	// Frozen snapshot of `_globalAttributes`, rebuilt on change so the
	// per-span hot path does not allocate.
	private _globalAttributesSnapshot: Attributes = Object.freeze({})
	// Keys of `_globalAttributes` whose value came from `captureQueryParams`,
	// so last-touch capture only replaces or removes those.
	private readonly _capturedQueryParams = new Map<string, string>()
	// Unsubscribes the last-touch navigation listener; set while it runs.
	private _stopLandingListener: (() => void) | undefined
	// URL whose query parameters were last applied, kept across stop() and
	// start() so a resume applies a landing made while stopped.
	private _lastLandingUrl: string | undefined
	// ECMAScript-private (#) so the internal GraphQL SDK type — which
	// references graphql-request / graphql — does not leak into the published
	// declaration file and break consumer type-checking.
	#graphqlSDK!: Sdk
	constructor(
		options: ObserveOptions & {
			projectId: string
			sessionSecureId: string
		},
	) {
		this._options = options
		this.organizationID = options.projectId
		if (options.debug) {
			setSdkDebugLogging(true)
		}
		this._captureLanding()
	}

	/**
	 * Captures the landing referrer (`captureReferrer`) and the
	 * `captureQueryParams` parameters of the current URL, then keeps the
	 * parameters up to date on SPA navigation (last touch). Runs before
	 * buffered and later `setAttributes` calls, so those win.
	 */
	private _captureLanding() {
		if (typeof window === 'undefined' || typeof location === 'undefined') {
			return
		}
		try {
			if (this._options.captureReferrer !== false) {
				const referrer = landingReferrer(
					typeof document === 'undefined' ? '' : document.referrer,
					location.origin,
				)
				if (referrer) {
					this._setAttributes({ [LANDING_REFERRER_ATTR]: referrer })
				}
			}
			const names = capturedQueryParamNames(
				this._options.captureQueryParams,
			)
			if (!names.length) {
				return
			}
			this._lastLandingUrl = location.href
			this._applyCapturedQueryParams(
				pickQueryParams(location.search, names),
			)
			this._listenForLandings()
		} catch (error) {
			internalLog('captureQueryParams', 'warn', error)
		}
	}

	/**
	 * Follows SPA navigation for last-touch `captureQueryParams` capture.
	 * Installs at most one listener per instance; `stop()` removes it and a
	 * later `start()` installs it again.
	 */
	private _listenForLandings() {
		if (this._stopLandingListener || typeof window === 'undefined') {
			return
		}
		const names = capturedQueryParamNames(this._options.captureQueryParams)
		if (!names.length) {
			return
		}
		try {
			// PathListener calls back with the current URL right away, which
			// applies a landing made while stopped (start() after stop()).
			this._stopLandingListener = PathListener((url) => {
				if (url === this._lastLandingUrl) {
					return
				}
				this._lastLandingUrl = url
				try {
					this._applyCapturedQueryParams(
						pickQueryParams(new URL(url).search, names),
					)
				} catch (error) {
					internalLog('captureQueryParams', 'warn', error)
				}
			})
		} catch (error) {
			internalLog('captureQueryParams', 'warn', error)
		}
	}

	/**
	 * Makes the captured query parameters reflect one landing: a URL with
	 * any listed parameter replaces the previously captured values (keys it
	 * lacks are removed); one without keeps them. Keys the app set itself
	 * with `setAttributes` are never touched.
	 */
	private _applyCapturedQueryParams(picked: Record<string, string>) {
		if (!Object.keys(picked).length) {
			return
		}
		for (const key of this._capturedQueryParams.keys()) {
			if (!(key in picked)) {
				this._capturedQueryParams.delete(key)
				this._globalAttributes.delete(key)
			}
		}
		const toSet: Record<string, string> = {}
		for (const [key, value] of Object.entries(picked)) {
			const explicit =
				this._globalAttributes.has(key) &&
				!this._capturedQueryParams.has(key)
			if (explicit || isReservedAttributeKey(key)) {
				continue
			}
			this._capturedQueryParams.set(key, value)
			toSet[key] = value
		}
		this._setAttributes(toSet)
	}

	private _productAnalyticsEvents(): ProductAnalyticsEvents {
		const pa = this._options?.productAnalytics
		if (pa === false) {
			return {}
		}

		const paEvents = {
			clicks: true,
			pageViews: true,
			trackEvents: true,
		}
		if (pa === undefined || pa === true) {
			return paEvents
		}

		for (const event of Object.keys(pa)) {
			if (pa[event as keyof ProductAnalyticsEvents] === false) {
				paEvents[event as keyof ProductAnalyticsEvents] = false
			}
		}
		return paEvents
	}

	setLDContextKeyAttributes(contextKeys: Attributes): void {
		if (!contextKeys) {
			return
		}
		this._ldContextKeys = Object.fromEntries(
			Object.entries(contextKeys).map(([k, v]) => [
				`${CONTEXT_SCOPE_CONTEXT_KEYS_ATTR}.${k}`,
				v,
			]),
		)
	}

	getLDContextKeyAttributes(): Attributes | undefined {
		return this._ldContextKeys
	}

	setAttributes(
		attributes: Record<string, AttributeValue | null | undefined>,
	): void {
		if (!attributes) {
			return
		}
		// The app now owns these keys: capture no longer replaces them.
		for (const key of Object.keys(attributes)) {
			this._capturedQueryParams.delete(key)
		}
		this._setAttributes(attributes)
	}

	private _setAttributes(
		attributes: Record<string, AttributeValue | null | undefined>,
	): void {
		for (const [key, value] of Object.entries(attributes)) {
			if (isReservedAttributeKey(key)) {
				internalLog(
					'setAttributes',
					'warn',
					`Ignoring reserved attribute key "${key}".`,
				)
				continue
			}
			if (value === null || value === undefined) {
				this._globalAttributes.delete(key)
			} else if (isAttributeValue(value)) {
				this._globalAttributes.set(key, value)
			} else {
				internalLog(
					'setAttributes',
					'warn',
					`Ignoring attribute "${key}": values must be a string, number, boolean or an array of those.`,
				)
			}
		}
		this._updateGlobalAttributesSnapshot()
	}

	removeAttributes(keys: string[]): void {
		if (!keys) {
			return
		}
		for (const key of keys) {
			this._capturedQueryParams.delete(key)
			this._globalAttributes.delete(key)
		}
		this._updateGlobalAttributesSnapshot()
	}

	/** Attributes set with `setAttributes`, as a frozen snapshot. */
	getGlobalAttributes(): Attributes {
		return this._globalAttributesSnapshot
	}

	private _updateGlobalAttributesSnapshot() {
		this._globalAttributesSnapshot = Object.freeze(
			Object.fromEntries(this._globalAttributes),
		)
	}

	/**
	 * Attributes added to every metric: those set with `setAttributes`, then
	 * the LD context keys. Per-call attributes are spread after these so
	 * they win.
	 */
	private _defaultAttributes(): Attributes {
		return {
			...this._globalAttributesSnapshot,
			...(this._ldContextKeys ?? {}),
		}
	}

	public async start() {
		if (this._started) {
			return
		}
		this._started = true
		this._listenForLandings()
		setupBrowserTracing(
			{
				...{
					backendUrl:
						this._options?.backendUrl ??
						'https://pub.observability.app.launchdarkly.com',
					otlpEndpoint:
						this._options?.otel?.otlpEndpoint ??
						'https://otel.observability.app.launchdarkly.com',
					projectId: this._options.projectId,
					sessionSecureId: this._options.sessionSecureId,
					environment: this._options?.environment ?? 'production',
					networkRecordingOptions:
						typeof this._options?.networkRecording === 'object'
							? this._options.networkRecording
							: undefined,
					tracingOrigins: this._options?.tracingOrigins,
					serviceName: this._options?.serviceName ?? 'browser',
					serviceVersion: this._options?.version,
					instrumentations: this._options?.otel?.instrumentations,
					onHttpRequestSpan: this._options?.otel?.onHttpRequestSpan,
					httpSpanNameIncludesPath:
						this._options?.otel?.httpSpanNameIncludesPath,
					productAnalyticsEvents: this._productAnalyticsEvents(),
					getLDContextKeyAttributes: () =>
						this.getLDContextKeyAttributes(),
					getGlobalAttributes: () => this.getGlobalAttributes(),
				},
				getIntegrations: () => this._integrations,
			},
			this.sampler,
		)
		// reset metrics to connect them to the new meter
		this._gauges.clear()
		this._counters.clear()
		this._histograms.clear()
		this._up_down_counters.clear()
		const client = new GraphQLClient(
			this._options.backendUrl ??
				'https://pub.observability.app.launchdarkly.com',
			{
				headers: {},
			},
		)
		this.#graphqlSDK = getSdk(client, getGraphQLRequestWrapper())
		await this.configureSampling()
		this.setupListeners()
	}

	public async stop() {
		if (!this._started) {
			return
		}
		this._started = false
		this._stopLandingListener?.()
		this._stopLandingListener = undefined
		await shutdown()
	}

	public async flush() {
		if (!this._started) return
		await flushOtel()
	}

	private async configureSampling() {
		try {
			const res = await this.#graphqlSDK.GetSamplingConfig({
				organization_verbose_id: `${this.organizationID}`,
			})
			this.sampler.setConfig(res.sampling)
		} catch (e) {
			internalLog(
				'sampling',
				'warn',
				`LaunchDarkly Observability: Failed to configure sampling: ${e}`,
			)
		}
	}

	private _recordLog(
		message: any,
		level: ConsoleMethods,
		metadata?: Attributes,
		trace?: StackTrace.StackFrame[],
	) {
		this.startSpan(LOG_SPAN_NAME, (span) => {
			// Defence in depth: whatever path the message took here, a
			// LaunchDarkly SDK URL in it must not carry the evaluation context.
			const msg = redactLaunchDarklyContext(
				typeof message === 'string' ? message : stringify(message),
			)
			const sanitizeErrorMessage = this._options.sanitizeErrorMessage
			const errorForSanitizer =
				message instanceof Error
					? message
					: sanitizeErrorMessage &&
						  this._options.reportConsoleErrors &&
						  level === 'error'
						? new Error(msg)
						: undefined
			const errorMessage =
				message instanceof Error
					? redactLaunchDarklyContext(message.message)
					: msg
			const logMessage =
				sanitizeErrorMessage && String(level).toLowerCase() === 'error'
					? applyErrorMessageSanitizer(
							errorMessage,
							errorForSanitizer,
							sanitizeErrorMessage,
							errorForSanitizer
								? getExceptionType(errorForSanitizer)
								: 'Error',
						)
					: msg
			const stackTrace = trace
				? trace.map((s) => s.toString()).join('\n')
				: undefined
			span?.addEvent('log', {
				...this._globalAttributesSnapshot,
				[ATTR_LOG_SEVERITY]: level,
				[ATTR_LOG_MESSAGE]: logMessage,
				'code.stacktrace': stackTrace,
				...(this._ldContextKeys ?? {}),
				...metadata,
			})
			if (
				this._options.reportConsoleErrors &&
				this._options.enableErrorRecording !== false &&
				level === 'error'
			) {
				const err =
					sanitizeErrorMessage && message instanceof Error
						? message
						: new Error(msg)
				recordException(
					span,
					err,
					{},
					sanitizeErrorMessage
						? {
								sanitizeErrorMessage,
								stackTrace: trace ?? parseError(err),
							}
						: undefined,
				)
				span?.setStatus({
					code: SpanStatusCode.ERROR,
					message: sanitizeErrorMessage ? logMessage : msg,
				})
				if (trace) {
					// Pass the pre-parsed trace through directly. The prior
					// code stuffed a JSON-stringified array into err.stack and
					// let recordError → parseError re-parse it, which triggers
					// catastrophic backtracking in error-stack-parser's
					// parseFFOrSafari regex.
					this._recordErrorMessage({
						error: err,
						event: err.message,
						type: 'custom',
						url: window.location.href,
						source: 'frontend',
						lineNumber: trace[0]?.lineNumber ?? 0,
						columnNumber: trace[0]?.columnNumber ?? 0,
						stackTrace: trace,
						timestamp: new Date().toISOString(),
						id: randomUuidV4(),
					})
				} else {
					this.recordError(err)
				}
			}
		})
	}

	private _recordErrorMessage(
		errorMsg: ErrorMessage,
		payload?: { [key: string]: string },
	) {
		try {
			if (errorMsg.payload) {
				payload = {
					...JSON.parse(errorMsg.payload),
					...(payload ? payload : {}),
				}
			}
		} catch (e) {}
		const sanitizeErrorMessage = this._options.sanitizeErrorMessage
		const exception = errorMsg.error ?? new Error(errorMsg.event ?? '')
		const eventPrefix = errorMsg.event?.startsWith('ErrorBoundary: ')
			? 'ErrorBoundary: '
			: ''
		const eventMessage = eventPrefix
			? errorMsg.event?.slice(eventPrefix.length)
			: errorMsg.event
		const exceptionType = getExceptionType(exception)
		let sanitizableEventMessage = eventMessage
		if (
			sanitizeErrorMessage &&
			errorMsg.type === 'window.onerror' &&
			eventMessage !== undefined
		) {
			try {
				const parsedEventMessage: unknown = JSON.parse(eventMessage)
				if (typeof parsedEventMessage === 'string') {
					sanitizableEventMessage = parsedEventMessage
				}
			} catch (e) {}
		}
		const event =
			sanitizeErrorMessage && sanitizableEventMessage !== undefined
				? `${eventPrefix}${applyErrorMessageSanitizer(
						sanitizableEventMessage,
						exception instanceof Error ? exception : undefined,
						sanitizeErrorMessage,
						exceptionType,
					)}`
				: sanitizeErrorMessage && eventMessage === undefined
					? `${eventPrefix}${exceptionType}`
					: errorMsg.event
		if (sanitizeErrorMessage) {
			const { ['exception.cause']: payloadCause, ...safePayload } =
				payload ?? {}
			payload = safePayload
			if (
				payloadCause !== undefined &&
				(exception as Error).cause === undefined
			) {
				const sanitizedCause = formatSanitizedCause(
					payloadCause,
					sanitizeErrorMessage,
				)
				if (sanitizedCause !== undefined) {
					payload = {
						...safePayload,
						'exception.cause': sanitizedCause,
					}
				}
			}
		}
		this.startSpan('highlight.exception', (span) => {
			// This is handled in the callsites, but this redundancy handles it from a pure
			// type safety perspective.
			recordException(
				span,
				exception,
				{
					[ATTR_EXCEPTION_ID]: errorMsg.id,
				},
				sanitizeErrorMessage
					? {
							sanitizeErrorMessage,
							stackTrace: errorMsg.stackTrace,
						}
					: undefined,
			)
			// LD context keys are applied to the span by the startSpan
			// wrapper above; only the error-specific attributes are added here.
			span?.setAttributes({
				...(sanitizeErrorMessage ? (payload ?? {}) : {}),
				event,
				type: errorMsg.type,
				url: errorMsg.url,
				source: errorMsg.source,
				lineNumber: errorMsg.lineNumber,
				columnNumber: errorMsg.columnNumber,
				...(!sanitizeErrorMessage ? (payload ?? {}) : {}),
			})
		})
		const { payload: _, ...errorWithoutPayload } = errorMsg
		for (const integration of this._integrations) {
			if (sanitizeErrorMessage) {
				const { error: _error, ...minimizedError } = errorWithoutPayload
				integration.error(getPersistentSessionSecureID(), {
					...minimizedError,
					event,
					stackTrace: errorMsg.stackTrace,
					payload: JSON.stringify(payload),
				})
			} else {
				integration.error(getPersistentSessionSecureID(), {
					...errorWithoutPayload,
					payload: JSON.stringify(payload),
				})
			}
		}
	}

	recordError(
		error: any,
		message?: string,
		payload?: { [key: string]: string },
		source?: string,
		type?: ErrorMessageType,
	) {
		const sanitizeErrorMessage = this._options.sanitizeErrorMessage
		if (sanitizeErrorMessage && typeof error === 'string') {
			error = new Error(error)
		}
		error = error || new Error('Unknown error')
		if (!sanitizeErrorMessage && error instanceof Error && error.cause) {
			payload = {
				...payload,
				'exception.cause': JSON.stringify(error.cause),
			}
		}
		let event = message ? message + ':' + error.message : error.message
		if (type === 'React.ErrorBoundary') {
			event = 'ErrorBoundary: ' + event
		}
		const res = parseError(error)
		const errorMsg: ErrorMessage = {
			error,
			event,
			type: type ?? 'custom',
			url: window.location.href,
			source: source ?? 'frontend',
			lineNumber: res[0]?.lineNumber ? res[0]?.lineNumber : 0,
			columnNumber: res[0]?.columnNumber ? res[0]?.columnNumber : 0,
			stackTrace: res,
			timestamp: new Date().toISOString(),
			id: randomUuidV4(),
		}
		this._recordErrorMessage(errorMsg, payload)
	}

	recordCount(metric: Metric) {
		let counter = this._counters.get(metric.name)
		if (!counter) {
			counter = getMeter()?.createCounter(
				metric.name,
				metricInstrumentOptions(metric.name, metric.unit),
			)
			if (!counter) return
			this._counters.set(metric.name, counter)
		}
		counter.add(metric.value, {
			...this._defaultAttributes(),
			...metric.attributes,
			'highlight.session_id': getPersistentSessionSecureID(),
		})
	}

	recordGauge(metric: Metric) {
		let gauge = this._gauges.get(metric.name)
		if (!gauge) {
			gauge = getMeter()?.createGauge(
				metric.name,
				metricInstrumentOptions(metric.name, metric.unit),
			)
			if (!gauge) return
			this._gauges.set(metric.name, gauge)
		}
		const attributes: Attributes = {
			...this._defaultAttributes(),
			...metric.attributes,
		}
		gauge.record(metric.value, {
			...attributes,
			'highlight.session_id': getPersistentSessionSecureID(),
		})
		const recordMetric: RecordMetric = {
			name: metric.name,
			value: metric.value,
			unit: metric.unit,
			category: attributes['category'] as MetricCategory,
			group: attributes['group']?.toString(),
			tags: Object.entries(attributes).map(([key, value]) => ({
				name: key ?? '',
				value: value?.toString() ?? '',
			})),
		}
		for (const integration of this._integrations) {
			integration.recordGauge(
				getPersistentSessionSecureID(),
				recordMetric,
			)
		}
	}

	recordIncr(metric: Omit<Metric, 'value'>) {
		this.recordCount({ ...metric, value: 1 })
	}

	recordHistogram(metric: Metric) {
		let histogram = this._histograms.get(metric.name)
		if (!histogram) {
			histogram = getMeter()?.createHistogram(
				metric.name,
				metricInstrumentOptions(metric.name, metric.unit),
			)
			if (!histogram) return
			this._histograms.set(metric.name, histogram)
		}
		histogram.record(metric.value, {
			...this._defaultAttributes(),
			...metric.attributes,
			'highlight.session_id': getPersistentSessionSecureID(),
		})
	}

	recordUpDownCounter(metric: Metric) {
		let up_down_counter = this._up_down_counters.get(metric.name)
		if (!up_down_counter) {
			up_down_counter = getMeter()?.createUpDownCounter(
				metric.name,
				metricInstrumentOptions(metric.name, metric.unit),
			)
			if (!up_down_counter) return
			this._up_down_counters.set(metric.name, up_down_counter)
		}
		up_down_counter.add(metric.value, {
			...this._defaultAttributes(),
			...metric.attributes,
			'highlight.session_id': getPersistentSessionSecureID(),
		})
	}

	startSpan(
		name: string,
		options: SpanOptions | ((span?: Span) => any),
		context?: Context | ((span?: Span) => any),
		fn?: (span?: Span) => any,
	) {
		const tracer = getTracer()
		if (!tracer) {
			const noopSpan = getNoopSpan()

			if (fn === undefined && context === undefined) {
				return (options as Callback)(noopSpan)
			} else if (fn === undefined) {
				return (context as Callback)(noopSpan)
			} else {
				return fn(noopSpan)
			}
		}

		const wrapCallback = (span: Span, callback: (span: Span) => any) => {
			// Apply LD context keys before invoking the caller so any
			// span.setAttributes the caller makes wins on key collisions.
			if (this._ldContextKeys) {
				span.setAttributes(this._ldContextKeys)
			}
			const result = callback(span)
			if (result instanceof Promise) {
				return result.finally(() => span.end())
			} else {
				span.end()
				return result
			}
		}

		if (fn === undefined && context === undefined) {
			return tracer.startActiveSpan(name, (span) =>
				wrapCallback(span, options as Callback),
			)
		} else if (fn === undefined) {
			return tracer.startActiveSpan(
				name,
				options as SpanOptions,
				(span) => wrapCallback(span, context as Callback),
			)
		} else {
			return tracer.startActiveSpan(
				name,
				options as SpanOptions,
				context as Context,
				(span) => wrapCallback(span, fn),
			)
		}
	}

	startManualSpan(
		name: string,
		options: SpanOptions | ((span: Span) => any),
		context?: Context | ((span: Span) => any),
		fn?: (span: Span) => any,
	) {
		const tracer = getTracer()
		if (!tracer) {
			const noopSpan = getNoopSpan()

			if (fn === undefined && context === undefined) {
				return (options as Callback)(noopSpan)
			} else if (fn === undefined) {
				return (context as Callback)(noopSpan)
			} else {
				return fn(noopSpan)
			}
		}

		if (fn === undefined && context === undefined) {
			return tracer.startActiveSpan(name, options as Callback)
		} else if (fn === undefined) {
			return tracer.startActiveSpan(
				name,
				options as SpanOptions,
				context as Callback,
			)
		} else {
			return tracer.startActiveSpan(
				name,
				options as SpanOptions,
				context as Context,
				fn,
			)
		}
	}

	register(client: LDClient, metadata: LDPluginEnvironmentMetadata) {
		this._integrations.push(new LaunchDarklyIntegration(client, metadata))
	}

	getHooks(metadata: LDPluginEnvironmentMetadata): Hook[] {
		return this._integrations.flatMap((i) => i.getHooks?.(metadata) ?? [])
	}

	private submitViewportMetrics({
		height,
		width,
		availHeight,
		availWidth,
	}: ViewportResizeListenerArgs) {
		this.recordGauge({
			name: MetricName.ViewportHeight,
			value: height,
			attributes: {
				category: MetricCategory.Device,
				group: window.location.href,
			},
		})
		this.recordGauge({
			name: MetricName.ViewportWidth,
			value: width,
			attributes: {
				category: MetricCategory.Device,
				group: window.location.href,
			},
		})
		this.recordGauge({
			name: MetricName.ScreenHeight,
			value: availHeight,
			attributes: {
				category: MetricCategory.Device,
				group: window.location.href,
			},
		})
		this.recordGauge({
			name: MetricName.ScreenWidth,
			value: availWidth,
			attributes: {
				category: MetricCategory.Device,
				group: window.location.href,
			},
		})
		this.recordGauge({
			name: MetricName.ViewportArea,
			value: height * width,
			attributes: {
				category: MetricCategory.Device,
				group: window.location.href,
			},
		})
	}

	private setupListeners() {
		const recordErrors = this._options.enableErrorRecording !== false
		const recordMetrics = this._options.enableMetricsRecording !== false
		if (!this._options.disableConsoleRecording) {
			ConsoleListener(
				(c: ConsoleMessage) => {
					this._recordLog(
						c.value?.join(' '),
						c.type as ConsoleMethods,
						c.attributes ? JSON.parse(c.attributes) : {},
						c.trace,
					)
				},
				{
					level: this._options.consoleMethodsToRecord ?? [
						...ALL_CONSOLE_METHODS,
					],
					logger: 'console',
					recordLaunchDarklySdkLogs:
						this._options.recordLaunchDarklySdkLogs,
					recordUncaughtErrors: recordErrors,
					stringifyOptions: {
						depthOfLimit: 10,
						numOfKeysLimit: 100,
						stringLengthLimit: 1000,
					},
				},
			)
		}
		if (
			recordMetrics &&
			this._options.enablePerformanceRecording !== false
		) {
			PerformanceListener((payload: PerformancePayload) => {
				Object.entries(payload)
					.filter(([name]) => name !== 'relativeTimestamp')
					.forEach(
						([name, value]) =>
							value &&
							this.recordGauge({
								name,
								value,
								attributes: {
									category: MetricCategory.Performance,
									group: window.location.href,
								},
							}),
					)
			}, 0)
			JankListener((payload: JankPayload) => {
				this.recordGauge({
					name: 'Jank',
					value: payload.jankAmount,
					attributes: {
						category: MetricCategory.WebVital,
						group: payload.querySelector,
					},
				})
			}, 0)
		}
		if (recordErrors) {
			ErrorListener(
				(e: ErrorMessage) => {
					if (
						ERRORS_TO_IGNORE.includes(e.event) ||
						ERROR_PATTERNS_TO_IGNORE.some((pattern) =>
							e.event.includes(pattern),
						)
					) {
						return
					}
					const err = new Error(e.event)
					err.stack = stringify(e.stackTrace.map((s) => s.toString()))
					let payload: { [key: string]: string } = {}
					try {
						if (e.payload) {
							payload = JSON.parse(e.payload)
						}
					} catch (e) {}
					this._recordErrorMessage(
						{ ...e, error: e.error ?? err },
						payload,
					)
				},
				{ enablePromisePatch: !!this._options.enablePromisePatch },
			)
		}
		if (recordMetrics) {
			this.setupMetricListeners()
		}
		if (this._options.enableReportingObserver !== false) {
			ReportingObserverListener(
				(report) => {
					const attributes: Attributes = {
						...report.attributes,
						[SemanticAttributes.ATTR_URL_PATH]:
							window.location.pathname,
					}
					if (report.kind === 'log') {
						this._recordLog(
							report.message,
							report.level ?? 'warn',
							attributes,
						)
					} else if (recordErrors) {
						const err = new Error(report.message)
						this.recordError(
							err,
							undefined,
							Object.fromEntries(
								Object.entries(attributes).map(([k, v]) => [
									k,
									v === undefined ? '' : String(v),
								]),
							),
							'reporting-observer',
							'custom',
						)
					}
				},
				{
					cspViolationsAsErrors:
						this._options.reportCspViolationsAsErrors === true,
				},
			)
		}
	}

	private setupMetricListeners() {
		WebVitalsListener((data) => {
			const { name, value } = data
			const { hostname, pathname, href } = window.location
			const attributes: Attributes = {
				group: window.location.pathname,
				category: MetricCategory.WebVital,
				[SemanticAttributes.ATTR_URL_FULL]: sanitizeUrl(href),
				[SemanticAttributes.ATTR_URL_PATH]: pathname,
				[SemanticAttributes.ATTR_SERVER_ADDRESS]: hostname,
			}
			switch (data.name) {
				case 'LCP': {
					const a = data.attribution
					if (a.element) attributes['web_vital.element'] = a.element
					if (a.url)
						attributes['web_vital.attribution.url'] = sanitizeUrl(
							a.url,
						)
					break
				}
				case 'CLS': {
					const a = data.attribution
					if (a.largestShiftTarget)
						attributes['web_vital.element'] = a.largestShiftTarget
					if (a.loadState)
						attributes['web_vital.load_state'] = a.loadState
					break
				}
				case 'INP': {
					const a = data.attribution
					if (a.eventTarget)
						attributes['web_vital.element'] = a.eventTarget
					if (a.eventType)
						attributes['web_vital.event_type'] = a.eventType
					if (a.loadState)
						attributes['web_vital.load_state'] = a.loadState
					break
				}
				case 'FID': {
					const a = data.attribution
					if (a.eventTarget)
						attributes['web_vital.element'] = a.eventTarget
					if (a.eventType)
						attributes['web_vital.event_type'] = a.eventType
					break
				}
				case 'FCP': {
					const a = data.attribution
					if (a.loadState)
						attributes['web_vital.load_state'] = a.loadState
					break
				}
				case 'TTFB':
					// No high-signal selector to attribute; timing breakdown
					// is already captured by the metric value itself.
					break
			}
			this.recordGauge({
				name,
				value,
				attributes,
			})
		})
		ViewportResizeListener((viewport: ViewportResizeListenerArgs) => {
			this.submitViewportMetrics(viewport)
		})
		NetworkPerformanceListener((payload: NetworkPerformancePayload) => {
			const attributes: Attributes = {
				category: MetricCategory.Performance,
				group: window.location.href,
			}
			if (payload.saveData !== undefined) {
				attributes['saveData'] = payload.saveData.toString()
			}
			if (payload.effectiveType !== undefined) {
				attributes['effectiveType'] = payload.effectiveType.toString()
			}
			if (payload.type !== undefined) {
				attributes['type'] = payload.type.toString()
			}
			Object.entries(payload)
				.filter(([name]) => name !== 'relativeTimestamp')
				.forEach(([name, value]) => {
					if (isMetricSafeNumber(value)) {
						this.recordGauge({
							name,
							value: value as number,
							attributes,
						})
					}
				})
		}, new Date().getTime())

		const { getDeviceDetails } = getPerformanceMethods()
		if (getDeviceDetails) {
			this.recordGauge({
				name: MetricName.DeviceMemory,
				value: getDeviceDetails().deviceMemory,
				attributes: {
					category: MetricCategory.Device,
					group: window.location.href,
				},
			})
		}
		if (this._options.enableLongtaskRecording !== false) {
			LongtaskListener((entry) => {
				const attributes: Attributes = {
					category: MetricCategory.Performance,
					name: entry.name,
					[SemanticAttributes.ATTR_URL_PATH]:
						window.location.pathname,
				}
				if (entry.containerType) {
					attributes['container_type'] = entry.containerType
				}
				if (entry.containerSrc) {
					attributes['container_src'] = entry.containerSrc
				}
				if (entry.containerId) {
					attributes['container_id'] = entry.containerId
				}
				if (entry.containerName) {
					attributes['container_name'] = entry.containerName
				}
				this.recordHistogram({
					name: 'long_task.duration',
					value: entry.duration,
					attributes,
				})
			})
		}
	}

	recordLog(message: any, level: ConsoleMethods, metadata?: Attributes) {
		return this._recordLog(message, level, metadata)
	}
}
