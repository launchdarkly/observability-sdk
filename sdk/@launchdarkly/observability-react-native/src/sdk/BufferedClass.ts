type Event = { method: string; args: any[] }

// TODO: Consider sharing this class with other SDKs. We also may want to
// re-think the logic for when we exceed capacity and drop old events to make
// room for new ones.
export class BufferedClass<T extends object> {
	protected _sdk!: T
	protected _isLoaded = false
	// Set while the most recently registered client has been stopped. Calls
	// made after an explicit stop() are dropped instead of buffered: the
	// reporter asked to shut telemetry down, so queueing them (up to the
	// capacity cap) to replay into some future client would record activity
	// from a session that was already torn down. Cleared by load().
	protected _stopped = false
	protected _callBuffer: Array<Event> = []
	protected _capacity: number = 10_000
	protected _droppedEvents: number = 0
	protected _exceededCapacity: boolean = false
	private _loadResolvers: Array<() => void> = []

	/**
	 * Resolves once {@link load} has been called (i.e. the underlying SDK is
	 * ready). Resolves immediately if already loaded. Never rejects; callers that
	 * need to bound the wait should race it against a timeout, since a failed
	 * initialization means load() may never be called.
	 */
	protected _whenLoaded(): Promise<void> {
		if (this._isLoaded) return Promise.resolve()
		return new Promise<void>((resolve) => {
			this._loadResolvers.push(resolve)
		})
	}

	protected _bufferCall(method: keyof T, args: any[]) {
		if (this._isLoaded) {
			try {
				return (this._sdk as any)[method](...args)
			} catch (error) {
				console.warn(
					`Error executing buffered call to ${String(method)}:`,
					error,
				)
			}
		} else {
			// After an explicit stop() there is no client to run this on and no
			// registration to buffer for — drop the call (the return-value
			// fallbacks for `!_isLoaded` above already read as no-ops).
			if (this._stopped) return undefined
			this._enqueue({ method: String(method), args })
			return undefined
		}
	}

	protected _enqueue(event: Event) {
		if (this._callBuffer.length < this._capacity) {
			this._callBuffer.push(event)
			this._exceededCapacity = false
		} else {
			if (!this._exceededCapacity) {
				this._exceededCapacity = true
				console.warn(
					'Exceeded event queue capacity. Increase capacity to avoid dropping events.',
				)
			}
			this._droppedEvents += 1
		}
	}

	load(sdk: T) {
		this._sdk = sdk
		this._isLoaded = true
		this._stopped = false

		const resolvers = this._loadResolvers
		this._loadResolvers = []
		for (const resolve of resolvers) {
			resolve()
		}

		for (const { method, args } of this._callBuffer) {
			try {
				;(this._sdk as any)[method](...args)
			} catch (error) {
				console.warn(
					`Error executing buffered call to ${String(method)}:`,
					error,
				)
			}
		}

		this._callBuffer = []
	}

	// Internal methods for testing
	_getBufferStatus() {
		return {
			buffer: this._callBuffer,
			bufferSize: this._callBuffer.length,
			droppedEvents: this._droppedEvents,
			isLoaded: this._isLoaded,
			stopped: this._stopped,
			exceededCapacity: this._exceededCapacity,
		}
	}

	_resetForTesting() {
		this._callBuffer = []
		this._droppedEvents = 0
		this._exceededCapacity = false
		this._isLoaded = false
		this._stopped = false
		this._loadResolvers = []
		this._sdk = undefined as any
	}
}
