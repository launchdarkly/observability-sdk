import type { LDContext } from '@launchdarkly/js-sdk-common'
import { PixelRatio, Platform } from 'react-native'
import {
	CONTEXT_KEYS_ATTRIBUTE_PREFIX,
	EMPTY_CONTEXT_KEYS,
	contextKeysSnapshot,
	getContextKeysSnapshot,
	readContextKeys,
} from './contextAttribution'
import {
	Attributes,
	AttributeValue,
	Context,
	context,
	Counter,
	Gauge,
	Histogram,
	isSpanContextValid,
	Span as OtelSpan,
	SpanKind,
	SpanOptions,
	trace,
	propagation,
	UpDownCounter,
} from '@opentelemetry/api'
import { logs } from '@opentelemetry/api-logs'
import { metrics } from '@opentelemetry/api'
import { registerInstrumentations } from '@opentelemetry/instrumentation'
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch'
import { XMLHttpRequestInstrumentation } from '@opentelemetry/instrumentation-xml-http-request'
import { createMetricExporter } from '../otel/createMetricExporter'
import { SpanProcessor, WebTracerProvider } from '@opentelemetry/sdk-trace-web'
import {
	LoggerProvider,
	BatchLogRecordProcessor,
} from '@opentelemetry/sdk-logs'
import {
	MeterProvider,
	PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics'
import { Resource, resourceFromAttributes } from '@opentelemetry/resources'
import {
	ATTR_EXCEPTION_MESSAGE,
	ATTR_EXCEPTION_STACKTRACE,
	ATTR_EXCEPTION_TYPE,
} from '@opentelemetry/semantic-conventions'
import { SpanStatusCode } from '@opentelemetry/api'
import { W3CBaggagePropagator, CompositePropagator } from '@opentelemetry/core'
import {
	FetchHook,
	XHRHook,
} from '../listeners/network-listener/network-listener'
import { Metric } from '../api/Metric'
import { TrackProperties } from '../api/TrackProperties'
import { flattenTrackProperties } from '../utils/trackAttributes'
import { SessionInfo, SessionResumeInfo } from './SessionManager'
import { APP_RELOAD_SPAN_NAME } from '../constants/sessions'
import type { InstrumentationManagerOptions } from './resolveOptions'
import type { ClickEvent, ScreenView } from '../api/Interactions'
import {
	CLICK_SPAN_NAME,
	clickAttributes,
	SCREEN_VIEW_SPAN_NAME,
	screenViewAttributes,
} from './interactionAttributes'
import type { NativeBridge } from '../native/bridge'
import { NativeSpanExporter } from '../native/NativeSpanExporter'
import {
	compactAttributes,
	toLevelName,
	toSeverityNumber,
} from '../native/wire'
import {
	CustomSampler,
	CustomTraceContextPropagator,
	getCorsUrlsPattern,
	getSamplingConfig,
} from '@launchdarkly/observability-shared'
import { CustomBatchSpanProcessor } from '../otel/CustomBatchSpanProcessor'
import { CustomTraceExporter } from '../otel/CustomTraceExporter'
import { CustomLogExporter } from '../otel/CustomLogExporter'
import { GlobalAttributesSpanProcessor } from '../otel/GlobalAttributesSpanProcessor'
import { GlobalAttributesLogRecordProcessor } from '../otel/GlobalAttributesLogRecordProcessor'
import {
	DEFAULT_EXPORT_TIMEOUT_MILLIS,
	DEFAULT_MAX_EXPORT_BATCH_SIZE,
} from '../constants/telemetry'

export type { InstrumentationManagerOptions }

/** Where session ids come from: the JS `SessionManager`, or the native SDK. */
export interface SessionSource {
	getSessionInfo(): SessionInfo
	touch(): void
}

// Span name for custom track events, matching the iOS/Android SDKs (`track`).
const TRACK_SPAN_NAME = 'track'

// Spans are re-created natively, which batches them again; keep the JS hop short.
const NATIVE_SPAN_EXPORT_DELAY_MILLIS = 500

// Attribute namespaces the SDK sets itself; `setAttributes` ignores them.
const RESERVED_ATTRIBUTE_PREFIXES = [
	'highlight.',
	CONTEXT_KEYS_ATTRIBUTE_PREFIX,
	'launchdarkly.',
	'session.',
]

const EMPTY_ATTRIBUTES: Attributes = Object.freeze({})

const isReservedAttribute = (key: string) =>
	RESERVED_ATTRIBUTE_PREFIXES.some((prefix) => key.startsWith(prefix))

// `context.contextKeys.<kind>` attributes as the `{ kind: key }` map native `track` takes.
const toContextKeys = (attributes: Attributes): Record<string, string> =>
	Object.fromEntries(
		Object.entries(attributes)
			.filter(
				([key, value]) =>
					key.startsWith(CONTEXT_KEYS_ATTRIBUTE_PREFIX) &&
					value !== undefined &&
					value !== null,
			)
			.map(([key, value]) => [
				key.slice(CONTEXT_KEYS_ATTRIBUTE_PREFIX.length),
				String(value),
			]),
	)

export class InstrumentationManager {
	private traceProvider?: WebTracerProvider
	private loggerProvider?: LoggerProvider
	private meterProvider?: MeterProvider
	private isInitialized = false
	private serviceName: string
	private resource: Resource = resourceFromAttributes({})
	private headers: Record<string, string> = {}
	private sessionManager?: SessionSource
	// Set when the native SDK delivers telemetry; otherwise the JS OTLP pipeline does.
	private native?: NativeBridge
	private sampler: CustomSampler = new CustomSampler()
	private readonly _gauges: Map<string, Gauge> = new Map<string, Gauge>()
	private readonly _counters: Map<string, Counter> = new Map<
		string,
		Counter
	>()
	private readonly _histograms: Map<string, Histogram> = new Map<
		string,
		Histogram
	>()
	private readonly _upDownCounters: Map<string, UpDownCounter> = new Map<
		string,
		UpDownCounter
	>()
	// Attributes from `setAttributes`, kept in memory for the life of the JS
	// process only (never persisted).
	private readonly _globalAttributes: Map<string, AttributeValue> = new Map()
	// Frozen snapshot of `_globalAttributes`, rebuilt on change so the telemetry
	// hot path doesn't allocate.
	private _globalAttributesSnapshot: Attributes = EMPTY_ATTRIBUTES

	constructor(
		private options: InstrumentationManagerOptions,
		private readonly getContext?: () => LDContext | undefined,
	) {
		this.serviceName =
			this.options.serviceName ??
			'launchdarkly-observability-react-native'
	}

	/**
	 * @param native When provided, spans, logs, metrics and track events are handed to the native
	 * SDK, which samples, batches, persists and delivers them. Otherwise the JS OTLP pipeline does.
	 */
	public async initialize(resource: Resource, native?: NativeBridge) {
		if (this.isInitialized) return

		try {
			this.resource = resource
			this.native = native
			this.headers = {
				...(this.options.customHeaders ?? {}),
			}

			if (!this.options.isEnabled) {
				this.isInitialized = true
				this._log('disabled; no telemetry is recorded')
				return
			}

			if (!native) this.initializeSampling()
			this.initializeTracing()
			this.initializeLogs()
			this.initializeMetrics()

			this.isInitialized = true
			this._log('initialized successfully')
		} catch (error) {
			console.error('Failed to initialize InstrumentationManager:', error)
		}
	}

	public setSessionManager(sessionManager: SessionSource) {
		this.sessionManager = sessionManager
	}

	public get isNative(): boolean {
		return this.native !== undefined
	}

	// The native SDK stamps `session.id` itself, so JS only adds it on the JS pipeline.
	private sessionAttributes(): Attributes {
		if (this.native) return EMPTY_ATTRIBUTES
		const sessionId = this.sessionManager?.getSessionInfo().sessionId
		return sessionId
			? { 'highlight.session_id': sessionId }
			: EMPTY_ATTRIBUTES
	}

	public setAttributes(
		attributes: Record<string, AttributeValue | null | undefined>,
	): void {
		let changed = false
		for (const [key, value] of Object.entries(attributes ?? {})) {
			if (isReservedAttribute(key)) {
				this._warn(`ignoring reserved attribute "${key}"`)
				continue
			}
			if (value === null || value === undefined) {
				changed = this._globalAttributes.delete(key) || changed
			} else {
				this._globalAttributes.set(key, value)
				changed = true
			}
		}
		if (changed) this.updateGlobalAttributesSnapshot()
	}

	public removeAttributes(keys: string[]): void {
		let changed = false
		for (const key of keys ?? []) {
			changed = this._globalAttributes.delete(key) || changed
		}
		if (changed) this.updateGlobalAttributesSnapshot()
	}

	public getGlobalAttributes(): Attributes {
		return this._globalAttributesSnapshot
	}

	public getContextKeyAttributes(): Attributes {
		return readContextKeys(this.getContext)
	}

	private getSharedAttributes(
		snapshot = this.getContextKeyAttributes(),
	): Attributes {
		return snapshot === EMPTY_CONTEXT_KEYS
			? this._globalAttributesSnapshot
			: { ...this._globalAttributesSnapshot, ...snapshot }
	}

	private updateGlobalAttributesSnapshot() {
		this._globalAttributesSnapshot = Object.freeze(
			Object.fromEntries(this._globalAttributes),
		)
	}

	private withSharedAttributes(
		attributes?: Attributes,
		snapshot?: Attributes,
	): Attributes {
		return { ...this.getSharedAttributes(snapshot), ...attributes }
	}

	private initializeTracing() {
		const compositePropagator = new CompositePropagator({
			propagators: [
				new W3CBaggagePropagator(),
				new CustomTraceContextPropagator({
					internalEndpoints: [
						this.options.backendUrl,
						`${this.options.otlpEndpoint}/v1/traces`,
						`${this.options.otlpEndpoint}/v1/logs`,
						`${this.options.otlpEndpoint}/v1/metrics`,
					],
					tracingOrigins: this.options.tracingOrigins,
					urlBlocklist: this.options.urlBlocklist,
				}),
			],
		})

		propagation.setGlobalPropagator(compositePropagator)

		const processors: SpanProcessor[] = [
			new GlobalAttributesSpanProcessor((ctx) =>
				this.getSharedAttributes(getContextKeysSnapshot(ctx)),
			),
			this.native
				? new CustomBatchSpanProcessor(
						new NativeSpanExporter(this.native),
						{
							maxQueueSize: this.options.maxBufferSize,
							scheduledDelayMillis:
								NATIVE_SPAN_EXPORT_DELAY_MILLIS,
							maxExportBatchSize: DEFAULT_MAX_EXPORT_BATCH_SIZE,
						},
					)
				: new CustomBatchSpanProcessor(
						new CustomTraceExporter(
							{
								url: `${this.options.otlpEndpoint}/v1/traces`,
								headers: this.headers,
							},
							this.sampler,
						),
						{
							maxQueueSize: this.options.maxBufferSize,
							scheduledDelayMillis:
								this.options.uploadIntervalMillis,
							exportTimeoutMillis: DEFAULT_EXPORT_TIMEOUT_MILLIS,
							maxExportBatchSize: DEFAULT_MAX_EXPORT_BATCH_SIZE,
						},
					),
		]

		this.traceProvider = new WebTracerProvider({
			resource: this.resource,
			spanProcessors: processors,
		})

		this.traceProvider.register()
		trace.setGlobalTracerProvider(this.traceProvider)

		const corsPattern = getCorsUrlsPattern(this.options.tracingOrigins)
		const networkRecording = this.options.networkRecording

		registerInstrumentations({
			instrumentations: [
				new FetchInstrumentation({
					propagateTraceHeaderCorsUrls: corsPattern,
					applyCustomAttributesOnSpan: FetchHook(
						networkRecording,
						this.options.urlBlocklist,
					),
				}),
				new XMLHttpRequestInstrumentation({
					propagateTraceHeaderCorsUrls: corsPattern,
					applyCustomAttributesOnSpan: XHRHook(
						networkRecording,
						this.options.urlBlocklist,
					),
				}),
			],
		})

		this._log('Tracing initialized')
	}

	private initializeSampling() {
		if (!this.options.projectId) return

		getSamplingConfig(this.options.backendUrl, this.options.projectId)
			.then((samplingConfig) => {
				this.sampler.setConfig(samplingConfig)
				this._log('Sampling configuration loaded', samplingConfig)
			})
			.catch((error) => {
				console.warn('Failed to load sampling configuration:', error)
			})
	}

	// Built even when customer logs are off: internal logs such as `LD.identify` still go out.
	private initializeLogs() {
		if (this.native) return

		const logExporter = new CustomLogExporter(
			{
				headers: this.headers,
				url: `${this.options.otlpEndpoint}/v1/logs`,
			},
			this.sampler,
		)

		this.loggerProvider = new LoggerProvider({
			resource: this.resource,
			processors: [
				new GlobalAttributesLogRecordProcessor((ctx) =>
					this.getSharedAttributes(getContextKeysSnapshot(ctx)),
				),
				new BatchLogRecordProcessor(logExporter, {
					maxQueueSize: this.options.maxBufferSize,
					scheduledDelayMillis: this.options.uploadIntervalMillis,
					exportTimeoutMillis: DEFAULT_EXPORT_TIMEOUT_MILLIS,
					maxExportBatchSize: DEFAULT_MAX_EXPORT_BATCH_SIZE,
				}),
			],
		})

		logs.setGlobalLoggerProvider(this.loggerProvider)

		this._log('Logs initialized')
	}

	private initializeMetrics() {
		if (this.options.disableMetrics || this.native) return

		const metricExporter = createMetricExporter(
			this.headers,
			`${this.options.otlpEndpoint}/v1/metrics`,
		)

		const readers = [
			new PeriodicExportingMetricReader({
				exporter: metricExporter,
				exportIntervalMillis: 10000,
				exportTimeoutMillis: 5000,
			}),
		]

		this.meterProvider = new MeterProvider({
			resource: this.resource,
			readers,
		})

		metrics.setGlobalMeterProvider(this.meterProvider)

		this._log('Metrics initialized')
	}

	public recordError(
		error: Error,
		attributes?: Attributes,
		options?: { span: OtelSpan },
		capturedKeys?: Attributes,
	): void {
		try {
			const snapshot = capturedKeys ?? this.getContextKeyAttributes()
			this.sessionManager?.touch()
			const activeSpan =
				options?.span ??
				(capturedKeys === undefined ? trace.getActiveSpan() : undefined)
			const span =
				activeSpan ??
				this.getTracer().startSpan(
					'error',
					undefined,
					context.active().setValue(contextKeysSnapshot, snapshot),
				)

			// The span itself retains its start-time identity. An exception
			// recorded on it can belong to a different capture-time context.
			const code = (error as Error & { code?: string | number }).code
			const exceptionType = code ? code.toString() : error.name
			if (
				Object.keys(snapshot).length &&
				(exceptionType || error.message)
			) {
				span.addEvent('exception', {
					...snapshot,
					[ATTR_EXCEPTION_MESSAGE]: error.message || undefined,
					[ATTR_EXCEPTION_TYPE]: exceptionType || undefined,
					[ATTR_EXCEPTION_STACKTRACE]: error.stack || undefined,
				})
			} else {
				span.recordException(error)
			}
			span.setAttribute(ATTR_EXCEPTION_MESSAGE, error.message)
			span.setAttribute(ATTR_EXCEPTION_TYPE, error.name ?? 'No name')
			if (error.stack) {
				span.setAttribute(ATTR_EXCEPTION_STACKTRACE, error.stack)
			}
			span.setAttributes(this.sessionAttributes())
			// The exception event is the single error record (the backend derives
			// the error log row from it), so no separate error log is emitted.
			span.setAttribute('log.source', 'react-native-plugin')
			span.setStatus({ code: SpanStatusCode.ERROR })

			if (attributes) {
				span.setAttributes(attributes)
			}

			if (!activeSpan) {
				span.end()
			}
		} catch (e) {
			console.error('Failed to record error:', e)
		}
	}

	// Native mode: the native SDK owns the meters, so each record is forwarded with its kind.
	private recordNativeMetric(
		kind: 'gauge' | 'count' | 'incr' | 'histogram' | 'upDownCounter',
		metric: Metric,
		snapshot?: Attributes,
	): boolean {
		if (!this.native) return false
		if (!this.options.disableMetrics) {
			try {
				this.native.recordMetric({
					kind,
					name: metric.name,
					value: metric.value,
					attributes: compactAttributes(
						this.withSharedAttributes(metric.attributes, snapshot),
					),
				})
			} catch (e) {
				console.error('Failed to record metric:', e)
			}
		}
		return true
	}

	public recordMetric(metric: Metric, snapshot?: Attributes): void {
		if (this.recordNativeMetric('gauge', metric, snapshot)) return
		try {
			let gauge = this._gauges.get(metric.name)
			if (!gauge) {
				const meter = this.getMeter()
				gauge = meter.createGauge(
					metric.name,
					metric.unit ? { unit: metric.unit } : undefined,
				)
				this._gauges.set(metric.name, gauge)
			}
			gauge.record(
				metric.value,
				this.withSharedAttributes(metric.attributes, snapshot),
			)
		} catch (e) {
			console.error('Failed to record metric:', e)
		}
	}

	public recordCount(metric: Metric, snapshot?: Attributes): void {
		if (this.recordNativeMetric('count', metric, snapshot)) return
		try {
			let counter = this._counters.get(metric.name)
			if (!counter) {
				const meter = this.getMeter()
				counter = meter.createCounter(
					metric.name,
					metric.unit ? { unit: metric.unit } : undefined,
				)
				this._counters.set(metric.name, counter)
			}
			counter.add(
				metric.value,
				this.withSharedAttributes(metric.attributes, snapshot),
			)
		} catch (e) {
			console.error('Failed to record count:', e)
		}
	}

	public recordIncr(metric: Metric, snapshot?: Attributes): void {
		if (this.recordNativeMetric('incr', { ...metric, value: 1 }, snapshot))
			return
		const incrMetric = { ...metric, value: 1 }
		this.recordCount(incrMetric, snapshot)
	}

	public recordHistogram(metric: Metric, snapshot?: Attributes): void {
		if (this.recordNativeMetric('histogram', metric, snapshot)) return
		try {
			let histogram = this._histograms.get(metric.name)
			if (!histogram) {
				const meter = this.getMeter()
				histogram = meter.createHistogram(
					metric.name,
					metric.unit ? { unit: metric.unit } : undefined,
				)
				this._histograms.set(metric.name, histogram)
			}
			histogram.record(
				metric.value,
				this.withSharedAttributes(metric.attributes, snapshot),
			)
		} catch (e) {
			console.error('Failed to record histogram:', e)
		}
	}

	public recordUpDownCounter(metric: Metric, snapshot?: Attributes): void {
		if (this.recordNativeMetric('upDownCounter', metric, snapshot)) return
		try {
			let upDownCounter = this._upDownCounters.get(metric.name)
			if (!upDownCounter) {
				const meter = this.getMeter()
				upDownCounter = meter.createUpDownCounter(
					metric.name,
					metric.unit ? { unit: metric.unit } : undefined,
				)
				this._upDownCounters.set(metric.name, upDownCounter)
			}
			upDownCounter.add(
				metric.value,
				this.withSharedAttributes(metric.attributes, snapshot),
			)
		} catch (e) {
			console.error('Failed to record up/down counter:', e)
		}
	}

	/**
	 * @param level A level name (`'info'`, `'warn'`, ...) or an OpenTelemetry severity number
	 * (see `LogSeverity`).
	 * @param internal SDK logs such as `LD.identify`, which skip `logsApiLevel` like the native
	 * internal logger does.
	 */
	public recordLog(
		message: any,
		level: string | number,
		attributes?: Attributes,
		{
			internal = false,
			snapshot = this.getContextKeyAttributes(),
		}: { internal?: boolean; snapshot?: Attributes } = {},
	): void {
		try {
			const severityNumber = toSeverityNumber(level)
			if (!internal && severityNumber < this.options.logsApiLevel) return
			this.sessionManager?.touch()
			const body =
				typeof message === 'string' ? message : JSON.stringify(message)
			const logAttributes: Attributes = {
				...attributes,
				'log.source': 'react-native-plugin',
				...this.sessionAttributes(),
			}

			if (this.native) {
				const spanContext = trace.getActiveSpan()?.spanContext()
				this.native.recordLog({
					message: body,
					severityNumber,
					isInternal: internal,
					traceId: spanContext?.traceId ?? '',
					spanId: spanContext?.spanId ?? '',
					attributes: compactAttributes(
						this.withSharedAttributes(logAttributes, snapshot),
					),
				})
				return
			}

			this.getLogger().emit({
				severityText: (typeof level === 'string'
					? level
					: toLevelName(level)
				).toUpperCase(),
				severityNumber,
				body,
				attributes: logAttributes,
				context: context
					.active()
					.setValue(contextKeysSnapshot, snapshot),
				timestamp: Date.now(),
			})
		} catch (e) {
			console.error('Failed to record log:', e)
		}
	}

	/**
	 * Single emitter for `track` spans, mirroring the iOS/Android `track` API.
	 * Emits a span named `track` carrying the event `key`, an optional numeric
	 * `value`, and any caller `properties` as attributes.
	 */
	public track(
		key: string,
		properties?: TrackProperties,
		metricValue?: number,
		snapshot?: Attributes,
	): void {
		try {
			this.sessionManager?.touch()

			if (this.native) {
				// Native `track` builds the span (and its metric) from these, like Flutter does.
				// The native side has no current span of its own, so the active JS span is passed
				// as the parent.
				// A snapshot means the call was buffered, so the active span isn't its parent.
				const spanContext =
					snapshot === undefined
						? trace.getActiveSpan()?.spanContext()
						: undefined
				const keys = snapshot ?? this.getContextKeyAttributes()
				this.native.track({
					...(spanContext && isSpanContextValid(spanContext)
						? {
								traceId: spanContext.traceId,
								parentSpanId: spanContext.spanId,
							}
						: {}),
					key,
					data: compactAttributes(
						this.withSharedAttributes(
							flattenTrackProperties(properties),
							keys,
						),
					),
					...(metricValue !== undefined ? { metricValue } : {}),
					contextKeys: toContextKeys(keys),
				})
				return
			}

			if (this.options.disableTrackEvents) return
			const attributes: Attributes = {
				...flattenTrackProperties(properties),
				key,
				...(metricValue !== undefined ? { value: metricValue } : {}),
				...this.sessionAttributes(),
			}

			this.getTracer()
				.startSpan(
					TRACK_SPAN_NAME,
					{
						kind: SpanKind.CLIENT,
						attributes,
					},
					snapshot === undefined
						? undefined
						: context
								.active()
								.setValue(contextKeysSnapshot, snapshot),
				)
				.end()
		} catch (e) {
			console.error('Failed to record track event:', e)
		}
	}

	/**
	 * Emits a single `app_reload` span marking that this JS load resumed a
	 * previously persisted session (a soft reload / OTA reload / quick relaunch).
	 * The span carries the resumed session id plus how long the app was gone and
	 * how many times the session has been reloaded.
	 */
	public emitAppReload(
		resumeInfo: SessionResumeInfo | undefined,
		sessionId: string,
	): void {
		try {
			this.getTracer()
				.startSpan(APP_RELOAD_SPAN_NAME, {
					kind: SpanKind.INTERNAL,
					attributes: {
						// The native SDK keeps its own session state, so these are JS-pipeline only.
						...(resumeInfo
							? {
									'app.reload.elapsed_ms':
										resumeInfo.elapsedMs,
									'app.reload.count': resumeInfo.reloadCount,
								}
							: {}),
						...(sessionId && !this.native
							? { 'highlight.session_id': sessionId }
							: {}),
					},
				})
				.end()
		} catch (e) {
			console.error('Failed to emit app_reload span:', e)
		}
	}

	/** Records a screen view; same conventions as Flutter's `trackScreenView`. */
	public trackScreenView(view: ScreenView): void {
		try {
			this.sessionManager?.touch()
			if (this.native) {
				this.native.trackScreenView({
					name: view.name,
					...(view.screenClass
						? { screenClass: view.screenClass }
						: {}),
					...(view.screenId ? { screenId: view.screenId } : {}),
					...(view.category ? { category: view.category } : {}),
					properties: compactAttributes(
						this.withSharedAttributes(
							flattenTrackProperties(view.properties),
						),
					),
				})
				return
			}
			this.getTracer()
				.startSpan(SCREEN_VIEW_SPAN_NAME, {
					kind: SpanKind.INTERNAL,
					attributes: {
						...screenViewAttributes(view),
						...this.sessionAttributes(),
					},
				})
				.end()
		} catch (e) {
			console.error('Failed to record screen view:', e)
		}
	}

	/** Records a click or tap; same conventions as Flutter's `trackClick`. */
	public trackClick(click: ClickEvent): void {
		try {
			this.sessionManager?.touch()
			if (this.native) {
				// Native taps on Android are in pixels; JS coordinates are density-independent.
				const scale = Platform.OS === 'android' ? PixelRatio.get() : 1
				this.native.trackClick({
					...(click.id ? { id: click.id } : {}),
					...(click.tag ? { tag: click.tag } : {}),
					...(click.classname ? { classname: click.classname } : {}),
					...(click.text ? { text: click.text } : {}),
					...(click.xpath ? { xpath: click.xpath } : {}),
					...(click.screenId ? { screenId: click.screenId } : {}),
					...(click.x !== undefined
						? { x: Math.round(click.x * scale) }
						: {}),
					...(click.y !== undefined
						? { y: Math.round(click.y * scale) }
						: {}),
					timestampMillis: Date.now(),
					properties: compactAttributes(
						this.withSharedAttributes(
							flattenTrackProperties(click.properties),
						),
					),
				})
				return
			}
			this.getTracer()
				.startSpan(CLICK_SPAN_NAME, {
					kind: SpanKind.INTERNAL,
					attributes: {
						...clickAttributes(click),
						...this.sessionAttributes(),
					},
				})
				.end()
		} catch (e) {
			console.error('Failed to record click:', e)
		}
	}

	public runWithHeaders(
		name: string,
		headers: Record<string, string>,
		cb: (span: OtelSpan) => any,
		options?: SpanOptions,
		ctx?: Context,
	): any {
		const tracer = this.getTracer()
		const instrument = (span: OtelSpan) => {
			try {
				Object.entries(headers).forEach(([key, value]) => {
					span.setAttribute(`http.header.${key}`, value)
				})

				return cb(span)
			} finally {
				span.end()
			}
		}
		// An explicit context (captured by the buffered facade before init)
		// parents the span and carries the context-keys snapshot; without one,
		// the span uses whatever context is active now.
		return ctx
			? tracer.startActiveSpan(name, options || {}, ctx, instrument)
			: tracer.startActiveSpan(name, options || {}, instrument)
	}

	public startWithHeaders(
		spanName: string,
		headers: Record<string, string>,
		options?: SpanOptions,
		ctx?: Context,
	): OtelSpan {
		const tracer = this.getTracer()
		const span = tracer.startSpan(spanName, options, ctx)

		Object.entries(headers).forEach(([key, value]) => {
			span.setAttribute(`http.header.${key}`, value)
		})

		return span
	}

	public startSpan(
		spanName: string,
		options?: SpanOptions,
		ctx?: Context,
	): OtelSpan {
		this.sessionManager?.touch()
		return this.getTracer().startSpan(spanName, options, ctx)
	}

	public startActiveSpan<T>(
		spanName: string,
		options: SpanOptions = {},
		ctx: Context = context.active(),
		fn: (span: OtelSpan) => T,
	): T {
		this.sessionManager?.touch()
		return this.getTracer().startActiveSpan(spanName, options, ctx, fn)
	}

	public getContextFromSpan(span: OtelSpan): Context {
		return trace.setSpan(context.active(), span)
	}

	public async flush(): Promise<void> {
		this.sessionManager?.touch()
		try {
			if (this.traceProvider) {
				await this.traceProvider.forceFlush()
			}

			if (this.loggerProvider) {
				await this.loggerProvider.forceFlush()
			}

			if (this.meterProvider) {
				await this.meterProvider.forceFlush()
			}

			if (this.native) {
				await this.native.flush()
			}
		} catch (e) {
			console.error('Failed to flush telemetry:', e)
		}
	}

	public async stop(): Promise<void> {
		try {
			if (this.traceProvider) {
				await this.traceProvider.shutdown()
			}

			if (this.loggerProvider) {
				await this.loggerProvider.shutdown()
			}

			if (this.meterProvider) {
				await this.meterProvider.shutdown()
			}

			// Calls after stop() would otherwise keep reaching the still-running native SDK.
			this.native = undefined
			this.isInitialized = false
			this._log('InstrumentationManager stopped')
		} catch (e) {
			console.error('Failed to stop InstrumentationManager:', e)
		}
	}

	private getTracer() {
		return trace.getTracerProvider().getTracer(this.serviceName)
	}

	private getLogger() {
		return logs.getLoggerProvider().getLogger(this.serviceName)
	}

	private getMeter() {
		return metrics.getMeterProvider().getMeter(this.serviceName)
	}

	private _log(...data: any[]): void {
		if (this.options.debug) {
			console.log('[InstrumentationManager]', ...data)
		}
	}

	private _warn(...data: any[]): void {
		if (this.options.debug) {
			console.warn('[InstrumentationManager]', ...data)
		}
	}
}
