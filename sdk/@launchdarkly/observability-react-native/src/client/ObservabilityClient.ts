import type { LDContext } from '@launchdarkly/js-sdk-common'
import type {
	Attributes,
	AttributeValue,
	Context,
	Span as OtelSpan,
	SpanOptions,
} from '@opentelemetry/api'
import { LDTracer, wrapTracer } from '../api/LDTracer'
import { context } from '@opentelemetry/api'
import { NOOP_SPAN_OPS } from '../sdk/withSpan'
import { noOpSpan } from '../utils/NoOpSpan'
import { resourceFromAttributes } from '@opentelemetry/resources'
import {
	ATTR_SERVICE_NAME,
	ATTR_SERVICE_VERSION,
	ATTR_TELEMETRY_SDK_LANGUAGE,
	ATTR_TELEMETRY_SDK_NAME,
	ATTR_TELEMETRY_SDK_VERSION,
} from '@opentelemetry/semantic-conventions'
import { ReactNativeOptions } from '../api/Options'
import { Metric } from '../api/Metric'
import { RequestContext } from '../api/RequestContext'
import { TrackProperties } from '../api/TrackProperties'
import type { ClickEvent, ScreenView } from '../api/Interactions'
import { SessionInfo, SessionManager } from '../client/SessionManager'
import {
	InstrumentationManager,
	InstrumentationManagerOptions,
	SessionSource,
} from '../client/InstrumentationManager'
import { resolveOptions } from './resolveOptions'
import { ErrorInstrumentation } from '../instrumentation/ErrorInstrumentation'
import { getPlatformResourceAttributes } from '../utils/platformAttributes'
import {
	nativeObservability,
	type NativeStartResult,
} from '../native/NativeObservability'
import { toWireObservabilityOptions } from '../native/wire'
import { startInternalActiveSpan } from '../internal/internalSpans'
import { contextKeysSnapshot } from './contextAttribution'
import { LD_TRACK_SPAN_NAME } from '../constants/featureFlags'

// Resource attribute carrying the deterministic symbols id (htlhash of the
// composed source map). The Metro plugin injects globalThis.__LD_SYMBOLS_ID__ at
// build time; reporting it here lets the backend resolve React Native symbols by
// symbols id (Symbols Id Lane), independent of the bundle filename or app
// version.
const ATTR_LAUNCHDARKLY_SYMBOLS_ID_HTLHASH = 'launchdarkly.symbols_id.htlhash'

// The Metro plugin reserves a fixed-length placeholder (32 zeros) and overwrites
// it in place with the real id. Seeing the placeholder (or nothing) means no
// usable symbols id was injected, so we omit the attribute and fall back to the
// Version Lane.
const SYMBOLS_ID_PLACEHOLDER = '0'.repeat(32)

function getInjectedSymbolsId(): string | undefined {
	const id = (globalThis as { __LD_SYMBOLS_ID__?: string }).__LD_SYMBOLS_ID__
	if (typeof id !== 'string' || id === '' || id === SYMBOLS_ID_PLACEHOLDER) {
		return undefined
	}
	return id
}

function symbolsIdAttributes(): Attributes {
	const symbolsId = getInjectedSymbolsId()
	return symbolsId
		? { [ATTR_LAUNCHDARKLY_SYMBOLS_ID_HTLHASH]: symbolsId }
		: {}
}

/** Session ids owned by the native SDK, which rotates them on its own background timeout. */
class NativeSession implements SessionSource {
	private readonly startTime = Date.now()

	getSessionInfo(): SessionInfo {
		return {
			sessionId: nativeObservability.sessionId(),
			startTime: this.startTime,
		}
	}

	touch(): void {}
}

export class ObservabilityClient {
	private sessionManager: SessionManager
	private session: SessionSource
	// Set when the native SDK started and delivers telemetry for this client.
	private nativeStart?: NativeStartResult
	private pendingNativeStart?: Promise<NativeStartResult | undefined>
	private instrumentationManager: InstrumentationManager
	private errorInstrumentation?: ErrorInstrumentation
	private options: InstrumentationManagerOptions
	private isInitialized = false
	private initStarted = false
	// Set once stop() runs. init() is async, so a stop() can land while init()
	// is awaiting; this lets the in-flight init() abort instead of reviving a
	// torn-down client (re-enabling instrumentation, emitting app_reload, or
	// letting LDObserve load() a stopped client).
	private stopped = false
	// Resolved once init() reaches any terminal outcome — ready, stop-aborted, or
	// failed — with the final readiness. Lets callers (LDObserve) await readiness
	// instead of polling getIsInitialized() forever when init aborts or fails.
	private initSettled = false
	private initReadyResolvers: Array<(ready: boolean) => void> = []
	private ldTracer?: LDTracer

	constructor(
		private readonly sdkKey: string,
		options: ReactNativeOptions = {},
		getContext?: () => LDContext | undefined,
	) {
		this.options = resolveOptions(sdkKey, options)
		this.sessionManager = new SessionManager(this.options)
		// Until the native start settles, don't hand out a JavaScript session id that native-path
		// telemetry would never carry.
		this.session = nativeObservability.isAvailable()
			? new NativeSession()
			: this.sessionManager
		this.instrumentationManager = new InstrumentationManager(
			this.options,
			getContext,
		)
		if (nativeObservability.isAvailable()) {
			nativeObservability.configureObservability(
				sdkKey,
				toWireObservabilityOptions(options, this.options, {
					...getPlatformResourceAttributes(),
					...symbolsIdAttributes(),
				}),
				{
					jsOwnsIdentifyLog:
						typeof options.contextFriendlyName === 'function',
				},
			)
		}
		// Init is async (it resolves any persisted session from storage before
		// building the OTel resource). Callers await readiness via
		// whenInitialized(); LDObserve buffers calls until then.
		void this.init()
	}

	/**
	 * Resolves when init() settles: `true` once the client is initialized, or
	 * `false` if init was aborted by stop() or failed. Never rejects and always
	 * settles, so callers can await readiness without polling forever.
	 */
	public whenInitialized(): Promise<boolean> {
		if (this.initSettled) {
			return Promise.resolve(this.isInitialized)
		}
		return new Promise<boolean>((resolve) => {
			this.initReadyResolvers.push(resolve)
		})
	}

	private settleInit(): void {
		if (this.initSettled) return
		this.initSettled = true
		const resolvers = this.initReadyResolvers
		this.initReadyResolvers = []
		for (const resolve of resolvers) {
			resolve(this.isInitialized)
		}
	}

	/** Starts the native SDK; returns `undefined` (JS pipeline) when it is missing or fails. */
	private async startNative(): Promise<NativeStartResult | undefined> {
		if (!nativeObservability.isAvailable()) return undefined
		try {
			return await nativeObservability.start()
		} catch (error) {
			console.warn(
				'[LDObserve] The native observability SDK failed to start; using the JavaScript pipeline instead.',
				error,
			)
			return undefined
		}
	}

	private async init() {
		if (this.isInitialized || this.initStarted || this.stopped) return
		this.initStarted = true

		try {
			this.pendingNativeStart = this.startNative()
			this.nativeStart = await this.pendingNativeStart
			if (this.nativeStart) {
				this.session = new NativeSession()
			} else {
				if (nativeObservability.isAvailable() && !this.stopped) {
					nativeObservability.claimJsFallback(this)
				}
				this.session = this.sessionManager
				// Resolve (and possibly resume) the session before building the
				// resource, so the session id baked into the tracer resource is the
				// resumed id from the start.
				await this.sessionManager.initialize()
			}

			// A stop() may have landed while we were awaiting; abort before
			// building any pipeline so we don't revive a torn-down client.
			if (this.stopped) {
				this.settleInit()
				return
			}

			const sessionAttributes = this.nativeStart
				? {}
				: this.sessionManager.getSessionAttributes()
			const resource = resourceFromAttributes({
				[ATTR_SERVICE_NAME]: this.options.serviceName,
				[ATTR_SERVICE_VERSION]: this.options.serviceVersion,
				[ATTR_TELEMETRY_SDK_NAME]:
					'@launchdarkly/observability-react-native',
				[ATTR_TELEMETRY_SDK_VERSION]: this.options.serviceVersion,
				[ATTR_TELEMETRY_SDK_LANGUAGE]: 'javascript',
				// Report the symbols id (Symbols Id Lane) only when the Metro plugin
				// injected a real one; otherwise omit it and let the backend fall back
				// to the Version Lane.
				...symbolsIdAttributes(),
				// Old attribute for connecting to LD project. Can be deprecated in the
				// future in favor of X-LaunchDarkly-Project header.
				'highlight.project_id': this.sdkKey,
				// Platform / device attributes (semantic conventions `os.*`,
				// `device.*`) are constant for the app process and flow onto every
				// log, span, error and metric through the Resource. They go before
				// user `resourceAttributes` so an explicit user value wins.
				...getPlatformResourceAttributes(),
				...this.options.resourceAttributes,
				...sessionAttributes,
			})

			this.instrumentationManager.setSessionManager(this.session)
			await this.instrumentationManager.initialize(
				resource,
				this.nativeStart
					? (nativeObservability.bridge ?? undefined)
					: undefined,
			)

			// If stop() ran while instrumentation was initializing, its
			// instrumentationManager.stop() may have run before this initialize()
			// finished — tear the freshly-built pipeline back down and abort so we
			// don't leave a live pipeline on a stopped client.
			if (this.stopped) {
				await this.instrumentationManager.stop()
				this.settleInit()
				return
			}

			// Initialize automatic error instrumentation (enabled by default)
			if (!this.options.disableErrorTracking) {
				this.errorInstrumentation = new ErrorInstrumentation(this)
				this.errorInstrumentation.initialize()
			}

			this.isInitialized = true

			// If this JS load resumed a previously persisted session (soft reload,
			// OTA reload, or quick relaunch within the resume window), emit an
			// `app_reload` span marking the boundary. Tracing is live at this point.
			// With the native SDK, a native start that was already running means the JS reloaded.
			if (this.nativeStart?.alreadyStarted) {
				this.instrumentationManager.emitAppReload(
					undefined,
					this.session.getSessionInfo().sessionId,
				)
			} else if (!this.nativeStart && this.sessionManager.wasReloaded()) {
				this.instrumentationManager.emitAppReload(
					this.sessionManager.getResumeInfo(),
					this.sessionManager.getSessionInfo().sessionId,
				)
			}

			this._log('initialized successfully')
			this.settleInit()
		} catch (error) {
			console.error('Failed to initialize ObservabilityClient:', error)
			// No JS pipeline came up, so a later client may start native again.
			nativeObservability.releaseJsFallback(this)
			// Release the guard so a later init() can retry; otherwise a single
			// failed attempt would permanently prevent this client from ever
			// becoming ready (initStarted stays true while isInitialized is false).
			this.initStarted = false
			// Settle readiness as not-ready so awaiters (e.g. LDObserve._init) don't
			// hang forever: init() is only ever driven from the constructor, so
			// nothing retries on our behalf, and a still-pending whenInitialized()
			// would never resolve. Callers that want to retry can start a new client.
			this.settleInit()
		}
	}

	public consumeCustomError(
		error: Error,
		attributes?: Attributes,
		options?: { span: OtelSpan },
		snapshot?: Attributes,
	): void {
		if (this.options.disableErrorTracking) return
		this.instrumentationManager.recordError(
			error,
			attributes,
			options,
			snapshot,
		)
	}

	public recordMetric(metric: Metric, snapshot?: Attributes): void {
		if (this.options.disableMetrics) return
		this.instrumentationManager.recordMetric(metric, snapshot)
	}

	public recordCount(metric: Metric, snapshot?: Attributes): void {
		if (this.options.disableMetrics) return
		this.instrumentationManager.recordCount(metric, snapshot)
	}

	public recordIncr(metric: Metric, snapshot?: Attributes): void {
		if (this.options.disableMetrics) return
		this.instrumentationManager.recordIncr(metric, snapshot)
	}

	public recordHistogram(metric: Metric, snapshot?: Attributes): void {
		if (this.options.disableMetrics) return
		this.instrumentationManager.recordHistogram(metric, snapshot)
	}

	public recordUpDownCounter(metric: Metric, snapshot?: Attributes): void {
		if (this.options.disableMetrics) return
		this.instrumentationManager.recordUpDownCounter(metric, snapshot)
	}

	public async flush(): Promise<void> {
		return this.instrumentationManager.flush()
	}

	public recordLog(
		message: any,
		level: string | number,
		attributes?: Attributes,
		snapshot?: Attributes,
	): void {
		if (this.options.disableLogs) return
		this.instrumentationManager.recordLog(message, level, attributes, {
			snapshot,
		})
	}

	public setAttributes(
		attributes: Record<string, AttributeValue | null | undefined>,
	): void {
		this.instrumentationManager.setAttributes(attributes)
	}

	public removeAttributes(keys: string[]): void {
		this.instrumentationManager.removeAttributes(keys)
	}

	public getContextKeyAttributes(): Attributes {
		return this.instrumentationManager.getContextKeyAttributes()
	}

	public track(
		key: string,
		properties?: TrackProperties,
		metricValue?: number,
		snapshot?: Attributes,
	): void {
		if (!this.nativeStart && this.options.disableTraces) return
		this.instrumentationManager.track(
			key,
			properties,
			metricValue,
			snapshot,
		)
	}

	/**
	 * Records the `LD.identify` log for a completed identify. With the native SDK, its identify hook
	 * records it instead, unless `contextFriendlyName` is a function that only JS can evaluate.
	 */
	public recordIdentifyLog(
		attributes: Attributes,
		snapshot?: Attributes,
	): void {
		if (!this.options.isEnabled) return
		if (this.nativeStart && !nativeObservability.jsOwnsIdentifyLog) return
		this.instrumentationManager.recordLog(
			'LD.identify',
			'info',
			attributes,
			{ internal: true, snapshot },
		)
	}

	/**
	 * Records the LaunchDarkly client's `track`. With the native SDK it goes to the single native
	 * emitter, like Flutter; on the JavaScript pipeline it becomes an internal span.
	 */
	public recordHookTrack(
		key: string,
		properties: TrackProperties | undefined,
		metricValue: number | undefined,
		spanAttributes: Attributes,
		snapshot?: Attributes,
	): void {
		if (this.nativeStart) {
			this.instrumentationManager.track(
				key,
				properties,
				metricValue,
				snapshot,
			)
			return
		}
		if (this.options.disableTrackEvents) return
		startInternalActiveSpan(
			this.options.serviceName,
			LD_TRACK_SPAN_NAME,
			(span) => {
				span.setAttributes(spanAttributes)
				span.setStatus({ code: 1 })
				span.end()
			},
			undefined,
			snapshot === undefined
				? undefined
				: context.active().setValue(contextKeysSnapshot, snapshot),
		)
	}

	// With the native SDK, screen views, clicks and track always go to native: session replay builds
	// its Navigate/Click/Track timeline from them, and native applies the analytics switches itself.

	public trackScreenView(view: ScreenView): void {
		if (!this.nativeStart && this.options.disableScreenViews) return
		this.instrumentationManager.trackScreenView(view)
	}

	public trackClick(click: ClickEvent): void {
		if (!this.nativeStart && this.options.disableClicks) return
		this.instrumentationManager.trackClick(click)
	}

	/** Whether the native SDK delivers this client's telemetry. */
	public isNative(): boolean {
		return this.nativeStart !== undefined
	}

	/** The native SDK version, or an empty string on the JavaScript pipeline. */
	public nativeVersion(): string {
		return this.nativeStart?.nativeVersion ?? ''
	}

	public parseHeaders(headers: Record<string, string>): RequestContext {
		const sessionInfo = this.session.getSessionInfo()
		return {
			sessionId: headers['x-session-id'] || sessionInfo.sessionId,
			requestId: headers['x-request-id'],
		}
	}

	public runWithHeaders(
		name: string,
		headers: Record<string, string>,
		cb: (span: OtelSpan) => any,
		options?: SpanOptions,
		ctx?: Context,
	): any {
		if (this.options.disableTraces) {
			return cb(noOpSpan)
		}

		return this.instrumentationManager.runWithHeaders(
			name,
			headers,
			cb,
			options,
			ctx,
		)
	}

	public startWithHeaders(
		spanName: string,
		headers: Record<string, string>,
		options?: SpanOptions,
		ctx?: Context,
	): OtelSpan {
		if (this.options.disableTraces) {
			return noOpSpan
		}

		return this.instrumentationManager.startWithHeaders(
			spanName,
			headers,
			options,
			ctx,
		)
	}

	public startSpan(
		spanName: string,
		options?: SpanOptions,
		ctx?: Context,
	): OtelSpan {
		if (this.options.disableTraces) {
			return noOpSpan
		}

		return this.instrumentationManager.startSpan(spanName, options, ctx)
	}

	public startActiveSpan<T>(
		spanName: string,
		fn: (span: OtelSpan) => T,
		options?: SpanOptions,
		ctx?: Context,
	): T {
		if (this.options.disableTraces) {
			return fn(noOpSpan)
		}

		return this.instrumentationManager.startActiveSpan(
			spanName,
			options || {},
			ctx || context.active(),
			fn,
		)
	}

	public getTracer(): LDTracer {
		if (!this.ldTracer) {
			if (this.options.disableTraces) {
				this.ldTracer = wrapTracer(NOOP_SPAN_OPS)
			} else {
				this.ldTracer = wrapTracer({
					startSpan: (name, options, ctx) =>
						this.instrumentationManager.startSpan(
							name,
							options,
							ctx,
						),
					startActiveSpan: (name, fn, options, ctx) =>
						this.instrumentationManager.startActiveSpan(
							name,
							options || {},
							ctx || context.active(),
							fn,
						),
					recordError: (error, attributes, options) =>
						this.consumeCustomError(error, attributes, options),
				})
			}
		}
		return this.ldTracer
	}

	public getContextFromSpan(span: OtelSpan): Context {
		return this.instrumentationManager.getContextFromSpan(span)
	}

	public getSessionInfo(): any {
		return this.session.getSessionInfo()
	}

	/**
	 * Stops the JS instrumentation, then flushes and stops the native SDK (including session
	 * replay). Mirrors Flutter's `shutdown`; the native SDK cannot be restarted in this process.
	 */
	public async shutdown(): Promise<void> {
		const pendingNativeStart = this.pendingNativeStart
		await this.stop()
		// A native start still in flight completes after stop(), and would leave replay running.
		const nativeStart = this.nativeStart ?? (await pendingNativeStart)
		if (nativeStart) {
			try {
				await nativeObservability.shutdown()
			} catch (error) {
				console.error(
					'[LDObserve] Failed to shut down the native SDK:',
					error,
				)
			}
		}
	}

	public async stop(): Promise<void> {
		// Signal any in-flight async init() to abort instead of reviving the
		// client after teardown (see init() and the `stopped` field).
		this.stopped = true

		// Clean up error instrumentation
		if (this.errorInstrumentation) {
			this.errorInstrumentation.destroy()
			this.errorInstrumentation = undefined
		}

		await this.instrumentationManager.stop()
		nativeObservability.releaseJsFallback(this)
		this.ldTracer = undefined
		this.isInitialized = false
		this.initStarted = false
		// Resolve any pending whenInitialized() awaiters as not-ready so they stop
		// waiting on a client that has been torn down.
		this.settleInit()
	}

	public getIsInitialized(): boolean {
		return this.isInitialized
	}

	public _log(...data: any[]): void {
		if (this.options.debug) {
			console.log('[ObservabilityClient]', ...data)
		}
	}
}
