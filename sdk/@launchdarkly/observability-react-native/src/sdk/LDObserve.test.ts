import { describe, it, expect, beforeEach, vi } from 'vitest'
import { _LDObserve } from './LDObserve'
import { ObservabilityClient } from '../client/ObservabilityClient'
import { context, createContextKey, trace } from '@opentelemetry/api'
import { contextKeysSnapshot } from '../client/contextAttribution'

describe('LDObserve Buffering', () => {
	beforeEach(() => {
		_LDObserve._resetForTesting()
		// The test environment may provide localStorage; clear any persisted
		// session so each test starts from a clean (cold-start) state rather than
		// resuming a session written by a previous test.
		try {
			;(globalThis as { localStorage?: Storage }).localStorage?.clear()
		} catch {}
	})

	describe('Method Calls Before Initialization', () => {
		it('should buffer recordError calls when not initialized', async () => {
			const error = new Error('Test error')
			const attributes = { test: 'value' }

			_LDObserve.recordError(error, attributes)

			let bufferStatus = _LDObserve._getBufferStatus()
			expect(bufferStatus.bufferSize).toBe(1)
			expect(bufferStatus.isLoaded).toBe(false)
			expect(bufferStatus.buffer[0].method).toBe('consumeCustomError')

			const client = new ObservabilityClient('sdkKey', {})
			_LDObserve._init(client)

			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{ timeout: 2000 },
			)
			bufferStatus = _LDObserve._getBufferStatus()
			expect(bufferStatus.bufferSize).toBe(0)
		})

		it('should buffer recordLog calls when not initialized', async () => {
			const message = 'Test log message'
			const level = 'info'
			const attributes = { test: 'value' }

			_LDObserve.recordLog(message, level, attributes)

			let bufferStatus = _LDObserve._getBufferStatus()
			expect(bufferStatus.bufferSize).toBe(1)
			expect(bufferStatus.isLoaded).toBe(false)
			expect(bufferStatus.buffer[0].method).toBe('recordLog')

			_LDObserve._init(new ObservabilityClient('sdkKey', {}))

			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{ timeout: 2000 },
			)
			bufferStatus = _LDObserve._getBufferStatus()
			expect(bufferStatus.bufferSize).toBe(0)
		})

		it('should buffer setAttributes and removeAttributes calls when not initialized', async () => {
			_LDObserve.setAttributes({ campaign: 'spring', intent: 'signup' })
			_LDObserve.removeAttributes(['intent'])

			let bufferStatus = _LDObserve._getBufferStatus()
			expect(bufferStatus.bufferSize).toBe(2)
			expect(bufferStatus.buffer[0].method).toBe('setAttributes')
			expect(bufferStatus.buffer[1].method).toBe('removeAttributes')

			const client = new ObservabilityClient('sdkKey', {})
			_LDObserve._init(client)

			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{ timeout: 2000 },
			)
			bufferStatus = _LDObserve._getBufferStatus()
			expect(bufferStatus.bufferSize).toBe(0)
			expect(
				(client as any).instrumentationManager.getGlobalAttributes(),
			).toEqual({ campaign: 'spring' })
		})

		it('should buffer startSpan calls when not initialized', async () => {
			const spanName = 'Test span'
			const attributes = { test: 'value' }

			_LDObserve.startSpan(spanName, { attributes })

			let bufferStatus = _LDObserve._getBufferStatus()
			expect(bufferStatus.bufferSize).toBe(1)
			expect(bufferStatus.isLoaded).toBe(false)
			expect(bufferStatus.buffer[0].method).toBe('startSpan')

			_LDObserve._init(new ObservabilityClient('sdkKey', {}))

			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{ timeout: 2000 },
			)
			bufferStatus = _LDObserve._getBufferStatus()
			expect(bufferStatus.bufferSize).toBe(0)
		})

		it('should return a functional no-op span when not initialized', () => {
			const spanName = 'Test span'
			const attributes = { test: 'value' }

			const span = _LDObserve.startSpan(spanName, { attributes })

			expect(() => {
				span.setAttribute('key', 'value')
				span.setAttributes({ multiple: 'attributes' })
				span.addEvent('test-event')
				span.setStatus({ code: 1 })
				span.updateName('new-name')
				span.recordException(new Error('test'))
				span.end()
			}).not.toThrow()

			expect(span.isRecording()).toBe(false)

			const context = span.spanContext()
			expect(context.traceId).toBe('00000000000000000000000000000000')
			expect(context.spanId).toBe('0000000000000000')
			expect(context.traceFlags).toBe(0)
		})

		it('should handle startActiveSpan callback with no-op span when not initialized', () => {
			const spanName = 'Test active span'
			let callbackSpan: any = null

			const result = _LDObserve.startActiveSpan(spanName, (span) => {
				callbackSpan = span

				span.setAttribute('key', 'value')
				span.setStatus({ code: 1 })
				span.end()

				return 'callback-result'
			})

			expect(result).toBe('callback-result')

			expect(callbackSpan).toBeTruthy()
			expect(callbackSpan.isRecording()).toBe(false)
		})

		it('exposes the session id synchronously before init completes (session replay adoption)', async () => {
			const client = new ObservabilityClient('sdkKey', {})
			_LDObserve._init(client)

			// Before async init finishes, integrations (e.g. session replay)
			// must still be able to read a stable session id to adopt it.
			const earlyId = _LDObserve.getSessionInfo().sessionId
			expect(typeof earlyId).toBe('string')
			expect(earlyId.length).toBeGreaterThan(0)

			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{ timeout: 2000 },
			)

			// On a fresh (cold) start the id must not change once init completes.
			expect(_LDObserve.getSessionInfo().sessionId).toBe(earlyId)
		})

		it('getSessionIdWhenReady waits for init and returns the resolved session id', async () => {
			const client = new ObservabilityClient('sdkKey', {})
			_LDObserve._init(client)

			const readyId = await _LDObserve.getSessionIdWhenReady(2000)

			expect(_LDObserve.isInitialized()).toBe(true)
			expect(typeof readyId).toBe('string')
			expect(readyId).toBe(_LDObserve.getSessionInfo().sessionId)
		})

		it('getSessionIdWhenReady resolves (does not hang) when init never completes', async () => {
			// No _init(): load() is never called. The bounded wait must still resolve
			// instead of blocking session replay from starting forever.
			await expect(
				_LDObserve.getSessionIdWhenReady(50),
			).resolves.toBeUndefined()
		})

		it('stop() before load aborts the in-flight init and never loads the client', async () => {
			const client = new ObservabilityClient('sdkKey', {})
			const stopSpy = vi.spyOn(client, 'stop')
			_LDObserve._init(client)

			// Stop while init() is still in flight (buffered, not yet loaded). This
			// must reach the real client so its `stopped` guard is set, rather than
			// being swallowed by the buffer.
			await _LDObserve.stop()
			expect(stopSpy).toHaveBeenCalledTimes(1)

			// Give any lingering init() microtasks and poller ticks a chance to run;
			// the client must not come up initialized/loaded after being stopped.
			await new Promise((resolve) => setTimeout(resolve, 150))

			expect(client.getIsInitialized()).toBe(false)
			expect(_LDObserve.isInitialized()).toBe(false)
		})

		it('should upgrade getTracer() obtained before init after client loads', async () => {
			const earlyTracer = _LDObserve.getTracer()
			const client = new ObservabilityClient('sdkKey', {})
			const getTracerSpy = vi.spyOn(client, 'getTracer')

			_LDObserve._init(client)

			await vi.waitFor(
				() => {
					expect(_LDObserve.isInitialized()).toBe(true)
				},
				{ timeout: 2000 },
			)

			earlyTracer.startSpan('post-init-span')
			expect(getTracerSpy).toHaveBeenCalled()
		})
	})

	describe('init/shutdown races', () => {
		// A client whose whenInitialized() completion we control manually, to
		// simulate completions that arrive out of order (e.g. a client stopped
		// mid-init whose callback runs after a newer client was registered).
		function withManualInit(client: ObservabilityClient) {
			let settle!: (ready: boolean) => void
			vi.spyOn(client, 'whenInitialized').mockImplementation(
				() =>
					new Promise<boolean>((resolve) => {
						settle = resolve
					}),
			)
			return () => settle
		}

		it('a stale whenInitialized callback does not clear a newer registration', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			_LDObserve._init(clientA)

			// Stop the initializing client; _register() must now be able to start
			// a new client.
			await _LDObserve.stop()
			const clientB = new ObservabilityClient('sdkKey', {})
			const settleB = withManualInit(clientB)
			_LDObserve._init(clientB)

			// A's completion finally arrives — after B was registered. It must not
			// tear down B's registration.
			settleA()(false)
			await new Promise((resolve) => setTimeout(resolve, 20))

			settleB()(true)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{
					timeout: 2000,
				},
			)
			expect((_LDObserve as any)._earlyClient).toBe(clientB)
		})

		it('a stale whenInitialized callback does not load a superseded, stopped client', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			_LDObserve._init(clientA)

			await _LDObserve.stop()
			const clientB = new ObservabilityClient('sdkKey', {})
			const settleB = withManualInit(clientB)
			_LDObserve._init(clientB)

			// A's completion reports ready even though A was stopped and
			// superseded: the stale callback must not load() the stopped client
			// (which would flush the call buffer into it).
			settleA()(true)
			await new Promise((resolve) => setTimeout(resolve, 20))
			expect(_LDObserve._getBufferStatus().isLoaded).toBe(false)

			// B still loads normally once its own init completes.
			settleB()(true)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{
					timeout: 2000,
				},
			)
			expect((_LDObserve as any)._earlyClient).toBe(clientB)
		})

		it('_register waits for the previous client to finish shutting down', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			_LDObserve._init(clientA)

			// Make the shutdown itself asynchronous and manually controlled.
			let releaseStop!: () => void
			const stopped = new Promise<void>((resolve) => {
				releaseStop = () => resolve()
			})
			vi.spyOn(clientA, 'stop').mockReturnValue(stopped)

			// Fire-and-forget stop (shutdown still in flight), then register a
			// new client immediately.
			const stopPromise = _LDObserve.stop()
			_LDObserve._register('sdkKey', {}, () => undefined)

			// The old client's shutdown is still running: no new client may have
			// been created yet (it would race the teardown for the global
			// OpenTelemetry providers).
			expect((_LDObserve as any)._earlyClient).toBeUndefined()

			releaseStop()
			await stopPromise

			// Once the shutdown completed, _register proceeds with a fresh client.
			await vi.waitFor(
				() => {
					const early: any = (_LDObserve as any)._earlyClient
					expect(early).toBeTruthy()
					expect(early).not.toBe(clientA)
					expect(_LDObserve.isInitialized()).toBe(true)
				},
				{ timeout: 2000 },
			)
		})

		it('a second registration during a pending shutdown does not replace the parked one', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			_LDObserve._init(clientA)
			settleA()(true)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{
					timeout: 2000,
				},
			)

			// Keep the old client's shutdown in flight, then register twice in
			// the parked window.
			let releaseStop!: () => void
			const stopped = new Promise<void>((resolve) => {
				releaseStop = () => resolve()
			})
			vi.spyOn(clientA, 'stop').mockReturnValue(stopped)
			const stopPromise = _LDObserve.stop()
			_LDObserve._register('sdkKeyA', {}, () => undefined)

			// The second registration must be ignored — the one-owner rule is
			// the same as when a client is already active — instead of replacing
			// the parked registration and dropping its sdkKey/options/getContext.
			_LDObserve._register('sdkKeyB', {}, () => undefined)

			releaseStop()
			await stopPromise

			// The parked (first) registration's client is the one that starts.
			await vi.waitFor(
				() => expect((_LDObserve as any)._earlyClient).toBeTruthy(),
				{ timeout: 2000 },
			)
			expect(((_LDObserve as any)._earlyClient as any).sdkKey).toBe(
				'sdkKeyA',
			)
		})

		it('_register starts the client synchronously once the previous shutdown has settled', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			_LDObserve._init(clientA)

			await _LDObserve.stop()
			// Let the shutdown's cleanup microtasks run so the parked registration
			// state is forgotten.
			await new Promise((resolve) => setTimeout(resolve, 0))

			// A later registration must capture the early client synchronously
			// again — no deferred gap in which the session id and context-keys
			// snapshot would read as absent.
			_LDObserve._register('sdkKey', {}, () => undefined)
			const early: any = (_LDObserve as any)._earlyClient
			expect(early).toBeTruthy()
			expect(early).not.toBe(clientA)
		})

		it('buffered runWithHeaders keeps the replayed span active for its callback', async () => {
			let spanInCb: any
			let activeInCb: any
			_LDObserve.runWithHeaders('test', { 'x-a': 'b' }, (span) => {
				spanInCb = span
				activeInCb = trace.getSpan(context.active())
			})

			_LDObserve._init(new ObservabilityClient('sdkKey', {}))
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{
					timeout: 2000,
				},
			)

			// The replayed span must still be the active span inside the
			// callback, so child work and recordError attach to it (and not to
			// whatever was active at replay time).
			expect(activeInCb).toBe(spanInCb)
		})

		it('buffered runWithHeaders captures the call-time context and context-keys snapshot', async () => {
			const marker = createContextKey('runWithHeaders marker')
			let captured: {
				name: string
				cb: (span: any) => any
				ctx?: any
			}

			await context.with(
				context.active().setValue(marker, 'call-time'),
				() => {
					_LDObserve.runWithHeaders('test', { 'x-a': 'b' }, () => {})
				},
			)

			const client = new ObservabilityClient('sdkKey', {})
			vi.spyOn(client, 'runWithHeaders').mockImplementation(((
				name: string,
				_headers: any,
				_cb: any,
				_options: any,
				ctx: any,
			) => {
				captured = { name, ctx }
			}) as any as any)
			_LDObserve._init(client)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{
					timeout: 2000,
				},
			)

			// The buffered call must carry the context captured at invocation
			// time — parent context included — not the replay-time one.
			expect(captured!.name).toBe('test')
			expect(captured!.ctx?.getValue(marker)).toBe('call-time')
			expect(captured!.ctx?.getValue(contextKeysSnapshot)).toBeDefined()
		})
	})

	describe('post-stop calls are dropped, not buffered', () => {
		function withManualInit(client: ObservabilityClient) {
			let settle!: (ready: boolean) => void
			vi.spyOn(client, 'whenInitialized').mockImplementation(
				() =>
					new Promise<boolean>((resolve) => {
						settle = resolve
					}),
			)
			return () => settle
		}

		it('calls made after stop() on a loaded client are dropped', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			vi.spyOn(clientA, 'stop').mockResolvedValue(undefined)
			_LDObserve._init(clientA)
			settleA()(true)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{
					timeout: 2000,
				},
			)

			await _LDObserve.stop()
			expect(_LDObserve._getBufferStatus().stopped).toBe(true)

			// Telemetry after an explicit shutdown must not be queued up to
			// replay into a future client.
			_LDObserve.recordError(new Error('after stop'))
			_LDObserve.recordLog('after stop', 'info')
			_LDObserve.track('after-stop', {})
			_LDObserve.startSpan('after-stop')
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(0)
		})

		it('calls made after aborting an in-flight init with stop() are dropped', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			withManualInit(clientA)
			_LDObserve._init(clientA)
			await _LDObserve.stop()

			_LDObserve.recordError(new Error('after stop'))
			_LDObserve.recordLog('after stop', 'info')
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(0)
		})

		it('calls made after registering during a pending shutdown are buffered for the new client', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			_LDObserve._init(clientA)
			settleA()(true)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{
					timeout: 2000,
				},
			)

			// Keep the old client's shutdown in flight while a successor
			// registers, so _register() parks on the shutdown and defers _init().
			let releaseStop!: () => void
			const stopped = new Promise<void>((resolve) => {
				releaseStop = () => resolve()
			})
			vi.spyOn(clientA, 'stop').mockReturnValue(stopped)
			const stopPromise = _LDObserve.stop()
			_LDObserve._register('sdkKey', {}, () => undefined)
			expect((_LDObserve as any)._earlyClient).toBeUndefined()

			// A successor has been requested: calls in the deferred window are
			// buffered for it, not dropped.
			_LDObserve.recordError(new Error('during pending shutdown'))
			expect(_LDObserve._getBufferStatus().stopped).toBe(false)
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(1)

			// Hold the deferred client's init so we can spy on it before load()
			// replays the buffer. (_register creates the client itself, so this
			// has to go through the prototype; restore it right away so the spy
			// does not leak into other tests.)
			let settleB!: (ready: boolean) => void
			const whenInitSpy = vi
				.spyOn(ObservabilityClient.prototype as any, 'whenInitialized')
				.mockImplementation(
					() =>
						new Promise<boolean>((resolve) => {
							settleB = resolve
						}),
				)
			releaseStop()
			await stopPromise
			// Once the shutdown settled, the deferred _init() created the fresh
			// client.
			const clientB: any = (_LDObserve as any)._earlyClient
			expect(clientB).toBeTruthy()
			expect(clientB).not.toBe(clientA)
			const consumeSpy = vi.spyOn(clientB, 'consumeCustomError')
			whenInitSpy.mockRestore()

			settleB(true)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{ timeout: 2000 },
			)
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(0)
			// The window call replayed into the new client.
			expect(consumeSpy).toHaveBeenCalledTimes(1)
			expect((consumeSpy.mock.calls[0] as any[])[0]).toBeInstanceOf(Error)
		})

		it('a second stop() cancels the deferred registration parked on the shutdown', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			_LDObserve._init(clientA)
			settleA()(true)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{
					timeout: 2000,
				},
			)

			// Keep the old client's shutdown in flight while a successor
			// registers, so _register() parks on the shutdown and defers _init().
			let releaseStop!: () => void
			const stopped = new Promise<void>((resolve) => {
				releaseStop = () => resolve()
			})
			vi.spyOn(clientA, 'stop').mockReturnValue(stopped)
			const stopPromise = _LDObserve.stop()
			_LDObserve._register('sdkKey', {}, () => undefined)
			expect((_LDObserve as any)._earlyClient).toBeUndefined()

			// A second stop() while the successor is parked must cancel the
			// deferred _init(): the reporter asked to shut down after the
			// successor was requested, so no successor may start once the
			// shutdown settles, and post-stop telemetry must be dropped, not
			// buffered for the cancelled successor. (Spy on the prototype so a
			// wrongly-started successor is observable.)
			let settleB!: (ready: boolean) => void
			const whenInitSpy = vi
				.spyOn(ObservabilityClient.prototype as any, 'whenInitialized')
				.mockImplementation(
					() =>
						new Promise<boolean>((resolve) => {
							settleB = resolve
						}),
				)
			try {
				await _LDObserve.stop()

				// The stop re-entered the stopped state: calls after it are
				// dropped, not queued up for the cancelled successor.
				_LDObserve.recordError(new Error('after second stop'))
				expect(_LDObserve._getBufferStatus().stopped).toBe(true)
				expect(_LDObserve._getBufferStatus().bufferSize).toBe(0)

				releaseStop()
				await stopPromise
				// Let the shutdown's cleanup microtasks (and any wrongly-parked
				// deferred _init()) run.
				await new Promise((resolve) => setTimeout(resolve, 20))

				// The successor was never started: no second client was
				// constructed and the early-client view stayed empty.
				expect(whenInitSpy).not.toHaveBeenCalled()
				expect((_LDObserve as any)._earlyClient).toBeUndefined()
			} finally {
				whenInitSpy.mockRestore()
			}
		})

		it('stop() cancelling a parked registration drops the calls buffered in its window', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			_LDObserve._init(clientA)
			settleA()(true)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{
					timeout: 2000,
				},
			)

			// Keep the old client's shutdown in flight while a successor
			// registers, so _register() parks on the shutdown and defers _init().
			let releaseStop!: () => void
			const stopped = new Promise<void>((resolve) => {
				releaseStop = () => resolve()
			})
			vi.spyOn(clientA, 'stop').mockReturnValue(stopped)
			const stopPromise = _LDObserve.stop()
			_LDObserve._register('sdkKey', {}, () => undefined)

			// Calls in the parked window are buffered for the deferred
			// registration.
			_LDObserve.recordError(new Error('parked-window error'))
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(1)

			// A stop() that cancels that registration must drop them too: no
			// later client may replay the cancelled registration's telemetry.
			await _LDObserve.stop()
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(0)
			expect(_LDObserve._getBufferStatus().stopped).toBe(true)

			releaseStop()
			await stopPromise
			// Let the cancelled parked callback (and the shutdown cleanup) run.
			await new Promise((resolve) => setTimeout(resolve, 20))

			// A brand-new registration starts a fresh client; none of the
			// cancelled window's calls replay into it.
			const consumeSpy = vi.spyOn(
				ObservabilityClient.prototype as any,
				'consumeCustomError',
			)
			try {
				_LDObserve._register('sdkKey', {}, () => undefined)
				await vi.waitFor(
					() => expect(_LDObserve.isInitialized()).toBe(true),
					{ timeout: 2000 },
				)
				expect(consumeSpy).not.toHaveBeenCalled()
			} finally {
				consumeSpy.mockRestore()
			}
		})

		it('stop() before the first registration keeps buffering cold-start telemetry', async () => {
			// No client has ever been registered and no registration is parked:
			// the stop is vacuous (nothing was torn down, nothing cancelled), so
			// it must not open a gap that drops calls buffered for the future
			// first registration.
			await _LDObserve.stop()
			expect(_LDObserve._getBufferStatus().stopped).toBe(false)

			_LDObserve.recordError(new Error('cold start'))
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(1)

			// The first registration still starts the client and replays them.
			const client = new ObservabilityClient('sdkKey', {})
			const consumeSpy = vi.spyOn(client, 'consumeCustomError')
			_LDObserve._init(client)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{ timeout: 2000 },
			)
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(0)
			expect(consumeSpy).toHaveBeenCalledTimes(1)
		})

		it('stop() after a failed init enters the stopped state', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			_LDObserve._init(clientA)
			// Init fails: the registration state is released (no usable client),
			// but a registration did exist.
			settleA()(false)
			await new Promise((resolve) => setTimeout(resolve, 0))
			expect((_LDObserve as any)._earlyClient).toBeUndefined()

			// Still buffering (no stop yet)...
			_LDObserve.recordError(new Error('after failed init'))
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(1)

			// ...but the explicit shutdown must enter the stopped state and drop
			// the calls buffered for the failed registration: no later client
			// may replay them.
			await _LDObserve.stop()
			expect(_LDObserve._getBufferStatus().stopped).toBe(true)
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(0)

			_LDObserve.recordError(new Error('after stop'))
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(0)
		})

		it('a later registration leaves the stopped state and buffers again', async () => {
			const clientA = new ObservabilityClient('sdkKey', {})
			const settleA = withManualInit(clientA)
			vi.spyOn(clientA, 'stop').mockResolvedValue(undefined)
			_LDObserve._init(clientA)
			settleA()(true)
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{
					timeout: 2000,
				},
			)
			await _LDObserve.stop()

			// A brand-new registration (e.g. the app reloaded and re-registered)
			// resumes normal pre-init buffering for ITS lifetime.
			const clientB = new ObservabilityClient('sdkKey', {})
			const recordErrorSpy = vi.spyOn(clientB, 'consumeCustomError')
			_LDObserve._init(clientB)
			expect(_LDObserve._getBufferStatus().stopped).toBe(false)

			_LDObserve.recordError(new Error('buffered for B'))
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(1)

			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{ timeout: 2000 },
			)
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(0)
			// Only the post-registration call replays into B — the post-stop
			// calls were dropped, never buffered.
			expect(recordErrorSpy).toHaveBeenCalledTimes(1)
			expect((recordErrorSpy.mock.calls[0] as any[])[0]).toBeInstanceOf(
				Error,
			)
		})
	})
})
