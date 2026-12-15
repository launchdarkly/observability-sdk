import {
	Attributes,
	AttributeValue,
	context,
	Context,
	Span as OtelSpan,
	SpanOptions,
} from '@opentelemetry/api'
import { wrapTracer } from '../api/LDTracer'
import type { LDTracer } from '../api/LDTracer'
import { ObservabilityClient } from '../client/ObservabilityClient'
import { Metric } from '../api/Metric'
import { RequestContext } from '../api/RequestContext'
import { Observe } from '../api/Observe'
import { SpanScope, WithSpanOptions } from '../api/SpanScope'
import { TrackProperties } from '../api/TrackProperties'
import { BufferedClass } from './BufferedClass'
import { noOpSpan } from '../utils/NoOpSpan'
import { NOOP_SPAN_OPS, runInSpan, SpanOps } from './withSpan'
import { PixelRatio, Platform } from 'react-native'
import { ATTR_EXCEPTION_STACKTRACE } from '@opentelemetry/semantic-conventions'
import type {
	RecordExceptionOptions,
	RecordLogOptions,
	StandaloneOptions,
} from '../api/Observe'
import type { ClickEvent, ScreenViewOptions } from '../api/Interactions'
import { LogSeverity } from '../api/ObservabilityOptions'
import { flattenTrackProperties } from '../utils/trackAttributes'
import { createStandaloneClient } from '../client/standalone'

class LDObserveClass
	extends BufferedClass<ObservabilityClient>
	implements Observe
{
	private _lazyTracer?: LDTracer
	// Captured at _init time, before async initialization completes, so the
	// (provisional) session id can be read synchronously.
	private _earlyClient?: ObservabilityClient
	// Set when stop() runs before load(), so the readiness poller in _init()
	// stops waiting for a client that has been torn down mid-initialization.
	private _initCancelled = false
	private _standaloneStarting = false

	private _resolveTracer(): LDTracer {
		if (this._isLoaded) {
			return this._sdk.getTracer()
		}
		return wrapTracer(NOOP_SPAN_OPS)
	}

	private _getLazyTracer(): LDTracer {
		if (!this._lazyTracer) {
			this._lazyTracer = {
				startSpan: (name, options, ctx) =>
					this._resolveTracer().startSpan(name, options, ctx),
				startActiveSpan: ((name: string, ...rest: unknown[]) =>
					(this._resolveTracer().startActiveSpan as Function)(
						name,
						...rest,
					)) as LDTracer['startActiveSpan'],
				withSpan: (name, fn, options) =>
					this._resolveTracer().withSpan(name, fn, options),
			}
		}
		return this._lazyTracer
	}

	_resetForTesting(): void {
		this._lazyTracer = undefined
		this._earlyClient = undefined
		this._initCancelled = false
		this._standaloneStarting = false
		super._resetForTesting()
	}

	recordError(
		error: Error,
		attributes?: Attributes,
		options?: { span: OtelSpan },
	): void {
		return this._bufferCall('consumeCustomError', [
			error,
			attributes,
			options,
		])
	}

	recordMetric(metric: Metric): void {
		return this._bufferCall('recordMetric', [metric])
	}

	recordCount(metric: Metric): void {
		return this._bufferCall('recordCount', [metric])
	}

	recordIncr(metric: Metric): void {
		return this._bufferCall('recordIncr', [metric])
	}

	recordHistogram(metric: Metric): void {
		return this._bufferCall('recordHistogram', [metric])
	}

	recordUpDownCounter(metric: Metric): void {
		return this._bufferCall('recordUpDownCounter', [metric])
	}

	flush(): Promise<void> {
		return this._bufferCall('flush', []) || Promise.resolve()
	}

	recordLog(
		message: any,
		level: string | LogSeverity,
		attributes?: Attributes,
	): void
	recordLog(message: string, options?: RecordLogOptions): void
	recordLog(
		message: any,
		levelOrOptions?: string | LogSeverity | RecordLogOptions,
		attributes?: Attributes,
	): void {
		if (
			typeof levelOrOptions === 'string' ||
			typeof levelOrOptions === 'number'
		) {
			return this._bufferCall('recordLog', [
				message,
				levelOrOptions,
				attributes,
			])
		}
		const options = levelOrOptions ?? {}
		return this._bufferCall('recordLog', [
			message,
			options.severity ?? LogSeverity.info,
			{
				...flattenTrackProperties(options.properties),
				...(options.stackTrace
					? { [ATTR_EXCEPTION_STACKTRACE]: options.stackTrace }
					: {}),
			},
		])
	}

	recordException(
		exception: unknown,
		options: RecordExceptionOptions = {},
	): void {
		const error =
			exception instanceof Error
				? exception
				: new Error(String(exception))
		if (options.stackTrace) {
			error.stack = options.stackTrace
		}
		return this._bufferCall('consumeCustomError', [
			error,
			flattenTrackProperties(options.properties),
			undefined,
		])
	}

	trackScreenView(name: string, options: ScreenViewOptions = {}): void {
		return this._bufferCall('trackScreenView', [{ ...options, name }])
	}

	trackClick(click: ClickEvent): void {
		const scale = Platform.OS === 'android' ? PixelRatio.get() : 1
		return this._bufferCall('trackClick', [
			{
				...click,
				...(click.x !== undefined
					? { x: Math.round(click.x * scale) }
					: {}),
				...(click.y !== undefined
					? { y: Math.round(click.y * scale) }
					: {}),
			},
		])
	}

	shutdown(): Promise<void> {
		if (!this._isLoaded && this._earlyClient) {
			this._initCancelled = true
			return this._earlyClient.shutdown()
		}
		const response = this._bufferCall('shutdown', [])
		return this._isLoaded ? response : Promise.resolve()
	}

	get nativeVersion(): string {
		if (this._isLoaded) return this._sdk.nativeVersion()
		return this._earlyClient?.nativeVersion() ?? ''
	}

	async initStandalone(
		mobileKey: string,
		options: StandaloneOptions = {},
	): Promise<boolean> {
		if (this._isLoaded || this._earlyClient || this._standaloneStarting) {
			console.warn('[LDObserve] Observability is already initialized.')
			return false
		}
		this._standaloneStarting = true
		try {
			const client = await createStandaloneClient(
				mobileKey,
				options.observability ?? {},
				options.replay,
			)
			this._init(client)
			return await client.whenInitialized()
		} finally {
			this._standaloneStarting = false
		}
	}

	// Internal: the `LD.identify` log from the plugin's identify hook.
	_recordIdentifyLog(attributes: Attributes): void {
		return this._bufferCall('recordIdentifyLog', [attributes])
	}

	// Internal: the LaunchDarkly client's `track`, from the plugin's track hook.
	_recordHookTrack(
		key: string,
		properties: TrackProperties | undefined,
		metricValue: number | undefined,
		spanAttributes: Attributes,
	): void {
		return this._bufferCall('recordHookTrack', [
			key,
			properties,
			metricValue,
			spanAttributes,
		])
	}

	setAttributes(
		attributes: Record<string, AttributeValue | null | undefined>,
	): void {
		return this._bufferCall('setAttributes', [attributes])
	}

	removeAttributes(keys: string[]): void {
		return this._bufferCall('removeAttributes', [keys])
	}

	// Internal: sets the LaunchDarkly context keys stamped on all telemetry.
	_setContextKeys(contextKeys: Attributes): void {
		return this._bufferCall('setContextKeys', [contextKeys])
	}

	track(
		key: string,
		properties?: TrackProperties,
		metricValue?: number,
	): void {
		return this._bufferCall('track', [key, properties, metricValue])
	}

	parseHeaders(headers: Record<string, string>): RequestContext {
		const response = this._bufferCall('parseHeaders', [headers])
		return this._isLoaded
			? response
			: {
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
		const response = this._bufferCall('runWithHeaders', [
			name,
			headers,
			cb,
			options,
		])
		return this._isLoaded
			? response
			: cb(noOpSpan.setAttribute('method', 'runWithHeaders'))
	}

	startWithHeaders(
		spanName: string,
		headers: Record<string, string>,
		options?: SpanOptions,
	): OtelSpan {
		const response = this._bufferCall('startWithHeaders', [
			spanName,
			headers,
			options,
		])
		return this._isLoaded
			? response
			: noOpSpan.setAttribute('method', 'startWithHeaders')
	}

	startSpan(
		spanName: string,
		options?: SpanOptions,
		ctx?: Context,
	): OtelSpan {
		const response = this._bufferCall('startSpan', [spanName, options, ctx])
		return this._isLoaded
			? response
			: noOpSpan.setAttribute('method', 'startSpan')
	}

	startActiveSpan<T>(
		spanName: string,
		fn: (span: OtelSpan) => T,
		options?: SpanOptions,
		ctx?: Context,
	): T {
		const response = this._bufferCall('startActiveSpan', [
			spanName,
			fn,
			options,
			ctx,
		])

		return this._isLoaded
			? response
			: fn(noOpSpan.setAttribute('method', 'startActiveSpan'))
	}

	withSpan<T>(
		spanName: string,
		fn: (scope: SpanScope) => T,
		options?: WithSpanOptions,
	): T {
		// When loaded, `this` routes recordError through consumeCustomError (respects
		// disableErrorTracking). Before init we use no-op span ops.
		const ops: SpanOps = this._isLoaded ? this : NOOP_SPAN_OPS
		return runInSpan(ops, spanName, fn, options)
	}

	getTracer(): LDTracer {
		return this._getLazyTracer()
	}

	getContextFromSpan(span: OtelSpan): Context {
		const response = this._bufferCall('getContextFromSpan', [span])
		return this._isLoaded ? response : context.active()
	}

	getSessionInfo(): any {
		if (this._isLoaded) {
			return this._bufferCall('getSessionInfo', [])
		}
		// Init is async, but the session id is resolved (at least provisionally)
		// when the client is constructed — before init finishes. Expose it early
		// so integrations that register right after observability (e.g. session
		// replay) can adopt the same `session.id` synchronously instead of
		// falling back to a separate id.
		try {
			return this._earlyClient?.getSessionInfo() ?? {}
		} catch {
			return {}
		}
	}

	async getSessionIdWhenReady(
		timeoutMs: number = 3000,
	): Promise<string | undefined> {
		// Unlike getSessionInfo (which returns the provisional id synchronously),
		// this waits for init to finish resolving the session so a persisted
		// session that gets *resumed* asynchronously is reflected. Integrations
		// that seed a separate pipeline with the session id (e.g. session replay
		// on a cold start) must use this to avoid baking in the provisional id and
		// then diverging once the stored id is restored.
		//
		// Bounded by a timeout and falls back to the provisional id, so a slow or
		// failed init never blocks the caller (load() may never run on failure).
		//
		// If init has not even started (no observability plugin registered, or the
		// caller ran before _init), there is nothing to wait for — return at once
		// rather than stalling the caller for the whole timeout.
		if (!this._isLoaded && !this._earlyClient) {
			return undefined
		}
		await Promise.race([
			this._whenLoaded(),
			new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
		])
		try {
			const info = this._isLoaded
				? this._sdk.getSessionInfo()
				: this._earlyClient?.getSessionInfo()
			const id = info?.sessionId
			return typeof id === 'string' && id.length > 0 ? id : undefined
		} catch {
			return undefined
		}
	}

	stop(): Promise<void> {
		// When init() is still in flight (early client captured but not yet
		// loaded), buffering `stop` would resolve immediately and never reach the
		// client — so the in-flight async init() could still finish (e.g. emit
		// app_reload) after we asked to stop. Stop the early client directly to set
		// its `stopped` guard now, and cancel the readiness poller so it does not
		// spin forever waiting for a client that will never initialize.
		if (!this._isLoaded && this._earlyClient) {
			this._initCancelled = true
			return this._earlyClient.stop()
		}
		const response = this._bufferCall('stop', [])
		return this._isLoaded ? response : Promise.resolve()
	}

	isInitialized(): boolean {
		const response = this._bufferCall('getIsInitialized', [])
		return this._isLoaded ? response : false
	}

	_init(client: ObservabilityClient): void {
		this._earlyClient = client
		this._initCancelled = false
		// Await the client's terminal init outcome instead of polling
		// getIsInitialized() on a timer: this resolves once init is ready,
		// stop-aborted, or (a retryable) failure leaves it pending forever — so
		// there is no timer that spins indefinitely when init never becomes ready.
		void client.whenInitialized().then((ready) => {
			// A stop() before load() cancels initialization; don't load a client
			// that has been torn down.
			if (this._initCancelled) return
			if (!ready) {
				// Let a later initStandalone() retry with a new client.
				if (this._earlyClient === client) this._earlyClient = undefined
				return
			}
			this.load(client)
		})
	}
}

// The _LDObserve object is for internal use.
const _LDObserve = new LDObserveClass()

// The LDObserve object is for external use and is exposed with a limited interface.
const LDObserve: Observe = _LDObserve

export { LDObserve, _LDObserve }
