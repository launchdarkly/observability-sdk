import type { LDContext } from '@launchdarkly/js-sdk-common'
import type { ReactNativeOptions } from '../api/Options'
import {
	contextKeysSnapshot,
	EMPTY_CONTEXT_KEYS,
} from '../client/contextAttribution'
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
	// Bumped by every _init() and stop(). A whenInitialized() completion from an
	// earlier generation is stale: it must not clear a newer registration or
	// load() a client that has since been stopped or superseded.
	private _initGeneration = 0
	// Shutdown of the most recently stopped client (cleared once it settles).
	// _register() parks on it so a new client never starts (and never touches
	// the global OpenTelemetry providers) while the previous one is still
	// tearing down.
	private _shutdown?: Promise<void>
	// initStandalone() while it waits for the previous shutdown and builds its
	// client. Resolves to undefined when a stop() cancelled it before the client
	// was built; a stop() during this window tears down whatever it resolves to.
	private _standaloneStart?: Promise<ObservabilityClient | undefined>
	// The registration currently parked on _shutdown (undefined when none is).
	// While one is parked, a later _register() is ignored — the same one-owner
	// rule as the _earlyClient/_isLoaded guard — and a stop() that cancels the
	// parked registration clears it.
	private _parkedRegistration?: {
		sdkKey: string
		options: ReactNativeOptions | undefined
		getContext: () => LDContext | undefined
	}
	// Whether a client was ever registered (even if its init failed and the
	// registration state was released). Distinguishes a stop() that shuts down
	// a real — if failed — registration (post-stop calls must be dropped)
	// from a vacuous stop() before the first registration (buffering for that
	// future registration must continue).
	private _hadRegistration = false
	// flush() calls made while a client is starting. They resolve once that client
	// loads and finishes flushing, or immediately if its start fails or is stopped.
	private _pendingFlushes: Array<(flushing?: Promise<void>) => void> = []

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
		this._initGeneration = 0
		this._shutdown = undefined
		this._standaloneStart = undefined
		this._parkedRegistration = undefined
		this._hadRegistration = false
		this._settlePendingFlushes()
		super._resetForTesting()
	}

	recordError(
		error: Error,
		attributes?: Attributes,
		options?: { span: OtelSpan },
	): void {
		const snapshot = this._bufferedContextKeys()
		// While buffering, don't fall back to the span that happens to be
		// active at capture time: before init finishes it can only come from a
		// foreign tracer or a torn-down previous client, and the buffered
		// exception would be recorded there — outside LaunchDarkly telemetry,
		// or silently dropped if that span already ended. Replay creates a
		// dedicated 'error' span on our own tracer (carrying `snapshot`)
		// instead. Callers can still opt in explicitly via `options.span`.
		return this._bufferCall('consumeCustomError', [
			error,
			attributes,
			options,
			snapshot,
		])
	}

	recordMetric(metric: Metric): void {
		return this._bufferCall('recordMetric', [
			metric,
			this._bufferedContextKeys(),
		])
	}

	recordCount(metric: Metric): void {
		return this._bufferCall('recordCount', [
			metric,
			this._bufferedContextKeys(),
		])
	}

	recordIncr(metric: Metric): void {
		return this._bufferCall('recordIncr', [
			metric,
			this._bufferedContextKeys(),
		])
	}

	recordHistogram(metric: Metric): void {
		return this._bufferCall('recordHistogram', [
			metric,
			this._bufferedContextKeys(),
		])
	}

	recordUpDownCounter(metric: Metric): void {
		return this._bufferCall('recordUpDownCounter', [
			metric,
			this._bufferedContextKeys(),
		])
	}

	flush(): Promise<void> {
		if (this._isLoaded) {
			return this._bufferCall('flush', []) || Promise.resolve()
		}
		const starting =
			this._earlyClient ||
			this._standaloneStart ||
			this._parkedRegistration
		if (this._stopped || !starting) return Promise.resolve()
		return new Promise<void>((resolve) =>
			this._pendingFlushes.push(resolve),
		)
	}

	load(sdk: ObservabilityClient): void {
		// The buffered telemetry replays into the client first, so the flush exports it.
		super.load(sdk)
		if (this._pendingFlushes.length > 0) {
			this._settlePendingFlushes(this._bufferCall('flush', []))
		}
	}

	private _settlePendingFlushes(flushing?: Promise<void>): void {
		const pending = this._pendingFlushes
		this._pendingFlushes = []
		for (const resolve of pending) resolve(flushing)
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
				this._bufferedContextKeys(),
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
			this._bufferedContextKeys(),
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
			this._bufferedContextKeys(),
		])
	}

	trackScreenView(name: string, options: ScreenViewOptions = {}): void {
		return this._bufferCall('trackScreenView', [{ ...options, name }])
	}

	trackClick(click: ClickEvent): void {
		return this._bufferCall('trackClick', [click])
	}

	shutdown(): Promise<void> {
		return this._teardown('shutdown')
	}

	get nativeVersion(): string {
		if (this._isLoaded) return this._sdk.nativeVersion()
		return this._earlyClient?.nativeVersion() ?? ''
	}

	async initStandalone(
		mobileKey: string,
		options: StandaloneOptions = {},
	): Promise<boolean> {
		if (
			this._isLoaded ||
			this._earlyClient ||
			this._standaloneStart ||
			this._parkedRegistration
		) {
			console.warn('[LDObserve] Observability is already initialized.')
			return false
		}
		// Like a parked _register(): a stop() while starting bumps the generation,
		// cancelling this start, and calls made while starting buffer for this client.
		const generation = ++this._initGeneration
		this._stopped = false
		const previousShutdown = this._shutdown
		const starting = (async () => {
			// Like _register(): never start over a client that is still tearing down.
			await previousShutdown
			if (generation !== this._initGeneration) return undefined
			return createStandaloneClient(
				mobileKey,
				options.observability ?? {},
				options.replay,
			)
		})()
		this._standaloneStart = starting
		let client: ObservabilityClient | undefined
		try {
			client = await starting
		} catch (error) {
			if (generation === this._initGeneration)
				this._settlePendingFlushes()
			throw error
		} finally {
			if (this._standaloneStart === starting)
				this._standaloneStart = undefined
		}
		if (!client || generation !== this._initGeneration) return false
		this._init(client)
		return client.whenInitialized()
	}

	// Internal: the `LD.identify` log from the plugin's identify hook.
	_recordIdentifyLog(attributes: Attributes): void {
		return this._bufferCall('recordIdentifyLog', [
			attributes,
			this._bufferedContextKeys(),
		])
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
			this._bufferedContextKeys(),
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

	track(
		key: string,
		properties?: TrackProperties,
		metricValue?: number,
	): void {
		return this._bufferCall('track', [
			key,
			properties,
			metricValue,
			this._bufferedContextKeys(),
		])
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
		// Startup callbacks run once on a no-op span; initialization never
		// replays the application callback (fixes the double execution that
		// buffering it introduced). Loaded calls delegate directly.
		return this._isLoaded
			? this._bufferCall('runWithHeaders', [name, headers, cb, options])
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
			this._spanContext(),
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
		const response = this._bufferCall('startSpan', [
			spanName,
			options,
			this._spanContext(ctx),
		])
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
		// Startup callbacks run once on a no-op span; initialization never
		// replays the application callback (fixes the double execution that
		// buffering it introduced). Loaded calls delegate directly.
		return this._isLoaded
			? this._bufferCall('startActiveSpan', [spanName, fn, options, ctx])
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
		return this._teardown('stop')
	}

	// `stop` ends the JS pipeline; `shutdown` also stops native session replay.
	private _teardown(method: 'stop' | 'shutdown'): Promise<void> {
		if (!this._isLoaded) this._settlePendingFlushes()
		// When init() is still in flight (early client captured but not yet
		// loaded), buffering `stop` would resolve immediately and never reach the
		// client — so the in-flight async init() could still finish (e.g. emit
		// app_reload) after we asked to stop. Stop the early client directly to
		// set its `stopped` guard now, and invalidate its pending
		// whenInitialized() callback (stale generation) so it cannot act after a
		// newer registration lands.
		if (!this._isLoaded && this._earlyClient) {
			this._initGeneration += 1
			const earlyClient = this._earlyClient
			// Release the registration state so a later _register() can start a
			// new client instead of being blocked by the torn-down one.
			this._earlyClient = undefined
			// Drop calls buffered for the client being torn down: its session is
			// ending, so replaying them into some future client would record
			// that (stopped) session's telemetry there.
			this._callBuffer = []
			// Enter the stopped state: calls made while shut down are dropped,
			// not buffered up for some future client to replay.
			this._stopped = true
			// Remember the shutdown so _register() can wait for it to finish
			// before starting a new client over the same global providers.
			return this._recordShutdown(earlyClient[method]())
		}
		if (!this._isLoaded && this._standaloneStart) {
			// initStandalone() is still waiting or building its client: cancel it
			// like a parked registration, and tear down the client if it was
			// already built (its constructor starts init, including the native start).
			const starting = this._standaloneStart
			this._standaloneStart = undefined
			this._initGeneration += 1
			this._callBuffer = []
			this._stopped = true
			return this._recordShutdown(
				starting.then((client) => client?.[method]()),
			)
		}
		if (!this._isLoaded) {
			// No client to stop (nothing registered yet, or the previous one
			// already stopped or failed init). Don't buffer a `stop` that would
			// tear down the next registered client when the buffer replays.
			//
			// A deferred registration may still be parked on an in-flight
			// shutdown (its _init() waits for _shutdown to settle): cancel it —
			// drop the calls buffered in its window, and re-enter the stopped
			// state so calls made after this stop are dropped too, instead of
			// buffering for the cancelled successor.
			if (this._parkedRegistration) {
				this._parkedRegistration = undefined
				this._initGeneration += 1
				this._callBuffer = []
				this._stopped = true
			} else if (this._hadRegistration) {
				// A previous registration existed but its init failed (or it was
				// already released): this stop is a real shutdown, so enter the
				// stopped state and drop calls buffered for the failed
				// registration instead of replaying them into a later client.
				this._callBuffer = []
				this._stopped = true
			}
			// With nothing registered yet there is nothing to cancel: leave the
			// (pre-init) buffering state alone. In particular a stop() before
			// the first registration must not open a gap that would drop
			// cold-start telemetry buffered for that future registration.
			//
			// A repeated stop() or shutdown() still waits for the teardown already
			// in flight, so the caller doesn't continue while that client is stopping.
			return this._shutdown ?? Promise.resolve()
		}
		const response = this._bufferCall(method, [])
		// Invalidate any pending init callback and release the registration
		// state so a later _register() can start a new client after this one
		// has been torn down.
		this._initGeneration += 1
		this._earlyClient = undefined
		this._parkedRegistration = undefined
		this._isLoaded = false
		// Enter the stopped state: calls made after this are dropped, not
		// buffered up for some future client to replay.
		this._stopped = true
		return this._recordShutdown(response)
	}

	// Remember an in-flight shutdown so _register() can park on it, and forget
	// it once it settles — after that there is nothing to wait for, and a
	// later _register() must start the next client synchronously again so the
	// early-client view (session id, context-keys snapshot) is not left empty.
	private _recordShutdown(stopping: unknown): Promise<void> {
		const settled = Promise.resolve(stopping).then(
			() => undefined,
			() => undefined,
		) as Promise<void>
		this._shutdown = settled
		void settled.then(() => {
			if (this._shutdown === settled) this._shutdown = undefined
		})
		return settled
	}

	isInitialized(): boolean {
		const response = this._bufferCall('getIsInitialized', [])
		return this._isLoaded ? response : false
	}

	// An empty map explicitly preserves captures made before context activation.
	private _bufferedContextKeys(): Attributes | undefined {
		if (this._isLoaded) return undefined
		return (
			this._earlyClient?.getContextKeyAttributes() ?? EMPTY_CONTEXT_KEYS
		)
	}

	private _spanContext(ctx?: Context): Context | undefined {
		const snapshot = this._bufferedContextKeys()
		return snapshot === undefined
			? ctx
			: (ctx ?? context.active()).setValue(contextKeysSnapshot, snapshot)
	}

	_register(
		sdkKey: string,
		options: ReactNativeOptions | undefined,
		getContext: () => LDContext | undefined,
	): void {
		// The facade and global OpenTelemetry providers have one owner.
		if (this._earlyClient || this._isLoaded) return
		// So does the parked window: while a registration is waiting for an
		// in-flight shutdown, a later _register() is ignored — same as when a
		// client is already active — so the first registration keeps owning
		// the pipeline (its sdkKey, options and getContext). A pending
		// initStandalone() owns it the same way.
		if (this._parkedRegistration || this._standaloneStart) return
		if (this._shutdown) {
			// A previous client is still shutting down (or its shutdown is still
			// resolving). Starting a new client now would race that teardown for
			// the global tracer, logger and meter providers — the old client's
			// stop() could register after (and shut down) the new pipeline.
			// Wait for the shutdown to finish first.
			//
			// The successor registration does leave the stopped state, though:
			// calls made between now and the deferred _init() below are buffered
			// for the new client, not dropped. Only a stop() with no successor
			// keeps dropping.
			// Tag the parked registration with a new generation (before leaving
			// the stopped state): a stop() arriving while the deferred _init()
			// is still parked bumps the generation again, cancelling this
			// callback.
			const parked = { sdkKey, options, getContext }
			this._parkedRegistration = parked
			const generation = ++this._initGeneration
			this._stopped = false
			void this._shutdown.then(() => {
				if (generation !== this._initGeneration) return
				if (this._parkedRegistration !== parked) return
				this._parkedRegistration = undefined
				if (this._earlyClient || this._isLoaded) return
				this._init(new ObservabilityClient(sdkKey, options, getContext))
			})
			return
		}
		this._init(new ObservabilityClient(sdkKey, options, getContext))
	}

	_init(client: ObservabilityClient): void {
		this._hadRegistration = true
		this._earlyClient = client
		// A new registration leaves the stopped state: pre-init calls buffer
		// again so they replay into this client once it loads.
		this._stopped = false
		// Tag this registration with a new generation: the whenInitialized()
		// callback below only acts if its generation is still current. A stale
		// completion — from a client that was stopped or superseded since —
		// must not clear the newer registration or load() a torn-down client.
		const generation = ++this._initGeneration
		// Await the client's terminal init outcome instead of polling
		// getIsInitialized() on a timer: this resolves once init is ready,
		// stop-aborted, or failed — so there is no timer that spins indefinitely
		// when init never becomes ready.
		void client.whenInitialized().then((ready) => {
			if (generation !== this._initGeneration) return
			// A failed init never becomes ready: there is no usable client, so
			// release the registration state; otherwise _register() would keep
			// early-returning and a later client could never start.
			// A later _register() or initStandalone() can then retry with a new client.
			if (!ready) {
				this._earlyClient = undefined
				this._settlePendingFlushes()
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
