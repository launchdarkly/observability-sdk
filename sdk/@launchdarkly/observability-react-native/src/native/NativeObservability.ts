import { getNativeBridge, type NativeBridge } from './bridge'
import type { WireObservabilityOptions, WireSessionReplayOptions } from './wire'
import { SDK_VERSION } from '../version'

export type NativeStartResult = {
	nativeVersion: string
	sessionId: string
	alreadyStarted: boolean
}

export const MOBILE_KEY_REQUIRED_MESSAGE =
	'Observability requires a non-empty mobile key. Provide metadata.sdkKey or metadata.mobileKey when initializing the LaunchDarkly client.'

// Both plugin hooks (observability and session replay) forward the same identify in one tick.
const IDENTIFY_DEDUPE_WINDOW_MS = 1000

/**
 * Coordinates the single native start shared by the observability and session replay plugins.
 *
 * The LaunchDarkly client registers every plugin synchronously, so the native start is deferred by
 * a microtask: each plugin contributes its options first, then one `start` boots observability and
 * (when configured) session replay together. Identify calls made before the start completes are
 * forwarded once it does.
 */
export class NativeObservabilityCoordinator {
	private mobileKey?: string
	private observability?: WireObservabilityOptions
	private replay?: WireSessionReplayOptions
	// Used when no observability plugin configured the native SDK (a replay-only app).
	private fallbackObservability?: Partial<WireObservabilityOptions>
	private startPromise?: Promise<NativeStartResult>
	// Set once the deferred start runs; options provided after that cannot apply.
	private startBegun = false
	private result?: NativeStartResult
	private pendingIdentify?: () => void
	private lastIdentify?: { signature: string; at: number }
	private _jsOwnsIdentifyLog = false
	// The observability client delivering through the JS exporters after the native start failed.
	// Starting native while it does (e.g. from startSessionReplay) would deliver telemetry twice,
	// with replay on a different session than the JS pipeline.
	private jsFallbackOwner?: object
	// The observability client waiting on the pending start; it becomes jsFallbackOwner if it fails.
	private jsFallbackCandidate?: object

	get bridge(): NativeBridge | null {
		return getNativeBridge()
	}

	isAvailable(): boolean {
		return this.bridge !== null
	}

	/** The native SDK version once started, otherwise an empty string. */
	get nativeVersion(): string {
		return this.result?.nativeVersion ?? ''
	}

	get startResult(): NativeStartResult | undefined {
		return this.result
	}

	get hasStartRequested(): boolean {
		return this.startPromise !== undefined
	}

	/**
	 * True when JS records the `LD.identify` log (a function `contextFriendlyName`, which native
	 * cannot evaluate); native then skips its observability identify hook.
	 */
	get jsOwnsIdentifyLog(): boolean {
		return this._jsOwnsIdentifyLog
	}

	configureObservability(
		mobileKey: string,
		options: WireObservabilityOptions,
		{ jsOwnsIdentifyLog = false }: { jsOwnsIdentifyLog?: boolean } = {},
	): void {
		if (this.startBegun) {
			console.warn(
				'[LDObserve] Observability options were provided after the native SDK started; they are ignored.',
			)
			return
		}
		this.setMobileKey(mobileKey)
		this.observability = options
		this._jsOwnsIdentifyLog = jsOwnsIdentifyLog
	}

	/**
	 * @param fallbackObservability Observability settings to use when no observability plugin
	 * configures the native SDK, such as the replay plugin's deprecated `backendUrl`.
	 * @returns `false` when the native SDK already started without session replay. Options passed
	 * after the start are ignored either way.
	 */
	configureReplay(
		options: WireSessionReplayOptions,
		fallbackObservability?: Partial<WireObservabilityOptions>,
	): boolean {
		if (this.startBegun) {
			console.warn(
				'[LDObserve] Session replay options were provided after the native SDK started; they are ignored.',
			)
			return this.replay !== undefined
		}
		this.replay = options
		this.fallbackObservability = fallbackObservability
		return true
	}

	setMobileKey(mobileKey: string): void {
		const key = typeof mobileKey === 'string' ? mobileKey.trim() : ''
		if (key && !this.mobileKey) this.mobileKey = key
	}

	/** Lets native start again once `owner` stops delivering through the JS pipeline. */
	releaseJsFallback(owner: object): void {
		if (this.jsFallbackCandidate === owner)
			this.jsFallbackCandidate = undefined
		if (this.jsFallbackOwner === owner) this.jsFallbackOwner = undefined
	}

	/**
	 * Starts the native SDK once; later calls share the same start. A failed start can be retried,
	 * except while an observability client has fallen back to the JS pipeline.
	 *
	 * @param fallbackOwner Falls back to the JS pipeline if this start fails. It becomes the
	 * fallback owner in the same step that allows a retry, so no other start can slip in between.
	 */
	start(fallbackOwner?: object): Promise<NativeStartResult> {
		if (!this.startPromise && this.jsFallbackOwner) {
			return Promise.reject(
				new Error(
					'The native observability SDK failed to start and the JavaScript pipeline is delivering telemetry; native session replay is unavailable.',
				),
			)
		}
		if (fallbackOwner) this.jsFallbackCandidate = fallbackOwner
		if (!this.startPromise) {
			const promise = Promise.resolve().then(() => this.doStart())
			this.startPromise = promise
			promise.then(
				() => {
					if (this.startPromise === promise)
						this.jsFallbackCandidate = undefined
				},
				() => {
					if (this.startPromise !== promise) return
					this.startPromise = undefined
					this.startBegun = false
					this.jsFallbackOwner = this.jsFallbackCandidate
					this.jsFallbackCandidate = undefined
				},
			)
		}
		return this.startPromise
	}

	private async doStart(): Promise<NativeStartResult> {
		this.startBegun = true
		const bridge = this.bridge
		if (!bridge) {
			throw new Error(
				'The LaunchDarkly observability native module is not linked.',
			)
		}
		if (!this.mobileKey) {
			throw new Error(MOBILE_KEY_REQUIRED_MESSAGE)
		}
		const observability =
			this.observability ?? this.fallbackObservability ?? {}
		const raw = (await bridge.start(
			this.mobileKey,
			SDK_VERSION,
			observability,
			this.replay,
		)) as Partial<NativeStartResult> | null
		this.result = {
			nativeVersion: raw?.nativeVersion ?? '',
			sessionId: raw?.sessionId ?? '',
			alreadyStarted: raw?.alreadyStarted ?? false,
		}
		const pending = this.pendingIdentify
		this.pendingIdentify = undefined
		pending?.()
		return this.result
	}

	identify(
		contextKeys: Record<string, string>,
		canonicalKey: string,
		completed: boolean,
	): void {
		const signature = JSON.stringify([
			Object.entries(contextKeys).sort(([a], [b]) =>
				a < b ? -1 : a > b ? 1 : 0,
			),
			canonicalKey,
			completed,
		])
		const now = Date.now()
		if (
			this.lastIdentify?.signature === signature &&
			now - this.lastIdentify.at < IDENTIFY_DEDUPE_WINDOW_MS
		) {
			return
		}
		this.lastIdentify = { signature, at: now }
		const send = () => {
			try {
				this.bridge?.identify(
					contextKeys,
					canonicalKey,
					completed,
					!this._jsOwnsIdentifyLog,
				)
			} catch (error) {
				console.error(
					'[LDObserve] Failed to forward identify to native:',
					error,
				)
			}
		}
		if (this.result) {
			send()
		} else {
			// Only the latest identify matters once the native SDK starts.
			this.pendingIdentify = send
		}
	}

	async startSessionReplay(): Promise<void> {
		await this.start()
		await this.bridge?.startSessionReplay()
	}

	async stopSessionReplay(): Promise<void> {
		if (!this.startPromise) return
		await this.start()
		await this.bridge?.stopSessionReplay()
	}

	async flush(): Promise<void> {
		if (!this.result) return
		await this.bridge?.flush()
	}

	async shutdown(): Promise<void> {
		if (!this.startPromise) return
		try {
			await this.start()
		} catch {
			return
		}
		await this.bridge?.shutdown()
	}

	/** The native `session.id`, or an empty string before the native SDK starts. */
	sessionId(): string {
		if (!this.result) return ''
		try {
			return this.bridge?.getSessionId() || this.result.sessionId
		} catch {
			return this.result.sessionId
		}
	}

	/** @internal */
	_resetForTesting(): void {
		this.mobileKey = undefined
		this.observability = undefined
		this.replay = undefined
		this.fallbackObservability = undefined
		this.startPromise = undefined
		this.startBegun = false
		this.result = undefined
		this.pendingIdentify = undefined
		this.lastIdentify = undefined
		this._jsOwnsIdentifyLog = false
		this.jsFallbackOwner = undefined
		this.jsFallbackCandidate = undefined
	}
}

export const nativeObservability = new NativeObservabilityCoordinator()
