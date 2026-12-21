import {
	type Attributes,
	type AttributeValue,
	context,
	type Context,
	type Span as OtelSpan,
	type SpanOptions,
	trace,
} from '@opentelemetry/api'
import { LDObserve as WebLDObserve } from '@launchdarkly/observability'
import type { ObservabilityClient as NativeObservabilityClient } from './ObservabilityClient'
import type { ReactNativeOptions } from '../api/Options'
import type { Metric } from '../api/Metric'
import type { RequestContext } from '../api/RequestContext'
import type { TrackProperties } from '../api/TrackProperties'
import type { ClickEvent, ScreenView } from '../api/Interactions'
import { type LDTracer, wrapTracer } from '../api/LDTracer'
import { NOOP_SPAN_OPS } from '../sdk/withSpan'
import { noOpSpan } from '../utils/NoOpSpan'
import { flattenTrackProperties } from '../utils/trackAttributes'
import {
	resolveOptions,
	type InstrumentationManagerOptions,
} from './resolveOptions'
import type { SessionInfo } from './SessionManager'
import {
	CLICK_SPAN_NAME,
	clickAttributes,
	SCREEN_VIEW_SPAN_NAME,
	screenViewAttributes,
} from './interactionAttributes'
import { toLevelName, toSeverityNumber } from '../native/wire'
import { EMPTY_CONTEXT_KEYS } from './contextAttribution'

type PublicOf<T> = { [K in keyof T]: T[K] }

const TRACK_SPAN_NAME = 'track'

type WebLogLevel = Parameters<typeof WebLDObserve.recordLog>[1]

function stringPayload(
	attributes?: Attributes,
): Record<string, string> | undefined {
	if (!attributes) return undefined
	const payload: Record<string, string> = {}
	for (const [key, value] of Object.entries(attributes)) {
		if (value === undefined || value === null) continue
		payload[key] = typeof value === 'string' ? value : JSON.stringify(value)
	}
	return payload
}

/**
 * The web (react-native-web) client: delegates to `@launchdarkly/observability`, which the web
 * `Observability` plugin initializes. Same surface as the native client so `LDObserve` can buffer
 * calls to either.
 */
export class ObservabilityClient implements PublicOf<NativeObservabilityClient> {
	private readonly options: InstrumentationManagerOptions
	private readonly startTime = Date.now()
	private stopped = false
	private ldTracer?: LDTracer

	constructor(sdkKey: string, options: ReactNativeOptions = {}) {
		this.options = resolveOptions(sdkKey, options)
	}

	whenInitialized(): Promise<boolean> {
		return Promise.resolve(!this.stopped)
	}

	getIsInitialized(): boolean {
		return !this.stopped
	}

	isNative(): boolean {
		return false
	}

	nativeVersion(): string {
		return ''
	}

	consumeCustomError(
		error: Error,
		attributes?: Attributes,
		_options?: { span: OtelSpan },
	): void {
		if (this.options.disableErrorTracking) return
		WebLDObserve.recordError(error, undefined, stringPayload(attributes))
	}

	recordMetric(metric: Metric): void {
		if (this.options.disableMetrics) return
		WebLDObserve.recordGauge(this.webMetric(metric))
	}

	recordCount(metric: Metric): void {
		if (this.options.disableMetrics) return
		WebLDObserve.recordCount(this.webMetric(metric))
	}

	recordIncr(metric: Metric): void {
		if (this.options.disableMetrics) return
		WebLDObserve.recordIncr(this.webMetric(metric))
	}

	recordHistogram(metric: Metric): void {
		if (this.options.disableMetrics) return
		WebLDObserve.recordHistogram(this.webMetric(metric))
	}

	recordUpDownCounter(metric: Metric): void {
		if (this.options.disableMetrics) return
		WebLDObserve.recordUpDownCounter(this.webMetric(metric))
	}

	private webMetric(metric: Metric) {
		return {
			name: metric.name,
			value: metric.value,
			...(metric.unit ? { unit: metric.unit } : {}),
			...(metric.attributes ? { attributes: metric.attributes } : {}),
		}
	}

	async flush(): Promise<void> {
		await WebLDObserve.flush?.()
	}

	recordLog(
		message: any,
		level: string | number,
		attributes?: Attributes,
	): void {
		if (this.options.disableLogs) return
		if (toSeverityNumber(level) < this.options.logsApiLevel) return
		this.sendLog(message, level, attributes)
	}

	private sendLog(
		message: any,
		level: string | number,
		attributes?: Attributes,
	): void {
		const name =
			typeof level === 'number' ? toLevelName(level) : level.toLowerCase()
		// The web SDK takes console method names; OpenTelemetry level names map onto them.
		const consoleLevel =
			name === 'fatal' ? 'error' : name === 'trace' ? 'debug' : name
		WebLDObserve.recordLog(message, consoleLevel as WebLogLevel, {
			...attributes,
			'log.severity_number': toSeverityNumber(level),
		})
	}

	/** An SDK log, so it skips `logsApiLevel` like on iOS and Android. */
	recordIdentifyLog(attributes: Attributes): void {
		if (!this.options.isEnabled) return
		this.sendLog('LD.identify', 'info', attributes)
	}

	recordHookTrack(
		key: string,
		properties: TrackProperties | undefined,
		metricValue: number | undefined,
		_spanAttributes: Attributes,
	): void {
		this.track(key, properties, metricValue)
	}

	setAttributes(
		attributes: Record<string, AttributeValue | null | undefined>,
	): void {
		WebLDObserve.setAttributes(attributes)
	}

	removeAttributes(keys: string[]): void {
		WebLDObserve.removeAttributes(keys)
	}

	/** The browser SDK's own identify hook attributes context keys, so no snapshot is taken here. */
	getContextKeyAttributes(): Attributes {
		return EMPTY_CONTEXT_KEYS
	}

	track(
		key: string,
		properties?: TrackProperties,
		metricValue?: number,
	): void {
		if (this.options.disableTraces || this.options.disableTrackEvents)
			return
		this.emitSpan(TRACK_SPAN_NAME, {
			...flattenTrackProperties(properties),
			key,
			...(metricValue !== undefined ? { value: metricValue } : {}),
		})
	}

	trackScreenView(view: ScreenView): void {
		if (this.options.disableScreenViews) return
		this.emitSpan(SCREEN_VIEW_SPAN_NAME, screenViewAttributes(view))
	}

	trackClick(click: ClickEvent): void {
		if (this.options.disableClicks) return
		this.emitSpan(CLICK_SPAN_NAME, clickAttributes(click))
	}

	private emitSpan(name: string, attributes: Attributes): void {
		WebLDObserve.startManualSpan(name, { attributes }, (span) => span.end())
	}

	parseHeaders(headers: Record<string, string>): RequestContext {
		return {
			sessionId: headers['x-session-id'],
			requestId: headers['x-request-id'],
		}
	}

	runWithHeaders(
		name: string,
		headers: Record<string, string>,
		cb: (span: OtelSpan) => any,
		options?: SpanOptions,
	): any {
		if (this.options.disableTraces) return cb(noOpSpan)
		return WebLDObserve.startManualSpan(name, options ?? {}, (span) => {
			try {
				for (const [key, value] of Object.entries(headers)) {
					span.setAttribute(`http.header.${key}`, value)
				}
				return cb(span)
			} finally {
				span.end()
			}
		})
	}

	startWithHeaders(
		spanName: string,
		headers: Record<string, string>,
		options?: SpanOptions,
	): OtelSpan {
		const span = this.startSpan(spanName, options)
		for (const [key, value] of Object.entries(headers)) {
			span.setAttribute(`http.header.${key}`, value)
		}
		return span
	}

	startSpan(
		spanName: string,
		options?: SpanOptions,
		ctx?: Context,
	): OtelSpan {
		if (this.options.disableTraces) return noOpSpan
		return ctx
			? WebLDObserve.startManualSpan(
					spanName,
					options ?? {},
					ctx,
					(span) => span,
				)
			: WebLDObserve.startManualSpan(
					spanName,
					options ?? {},
					(span) => span,
				)
	}

	startActiveSpan<T>(
		spanName: string,
		fn: (span: OtelSpan) => T,
		options?: SpanOptions,
		ctx?: Context,
	): T {
		if (this.options.disableTraces) return fn(noOpSpan)
		return WebLDObserve.startManualSpan(
			spanName,
			options ?? {},
			ctx ?? context.active(),
			fn,
		)
	}

	getTracer(): LDTracer {
		if (!this.ldTracer) {
			this.ldTracer = wrapTracer(
				this.options.disableTraces
					? NOOP_SPAN_OPS
					: {
							startSpan: (name, options, ctx) =>
								this.startSpan(name, options, ctx),
							startActiveSpan: (name, fn, options, ctx) =>
								this.startActiveSpan(name, fn, options, ctx),
							recordError: (error, attributes, options) =>
								this.consumeCustomError(
									error,
									attributes,
									options,
								),
						},
			)
		}
		return this.ldTracer
	}

	getContextFromSpan(span: OtelSpan): Context {
		return trace.setSpan(context.active(), span)
	}

	/** The browser SDK's session: the `highlight.session_id` on web telemetry and replays. */
	getSessionInfo(): SessionInfo {
		return {
			sessionId: WebLDObserve.getSessionId?.() ?? '',
			startTime: this.startTime,
		}
	}

	async stop(): Promise<void> {
		this.stopped = true
		await WebLDObserve.stop()
	}

	async shutdown(): Promise<void> {
		await this.stop()
	}

	_log(...data: any[]): void {
		if (this.options.debug) {
			console.log('[ObservabilityClient]', ...data)
		}
	}
}
