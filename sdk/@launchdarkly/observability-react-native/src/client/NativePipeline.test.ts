import type { LDContext } from '@launchdarkly/js-sdk-common'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { context, propagation, trace } from '@opentelemetry/api'
import { PixelRatio, Platform } from 'react-native'
import { RECORD_ATTRIBUTE } from '@launchdarkly/observability-shared'
import { _setNativeBridgeForTesting } from '../native/bridge'
import { nativeObservability } from '../native/NativeObservability'
import { createFakeBridge, type FakeBridge } from '../__mocks__/fakeBridge'
import { ObservabilityClient } from './ObservabilityClient'
import { SessionManager } from './SessionManager'
import { _LDObserve } from '../sdk/LDObserve'
import { Observability } from '../plugin/observability'
import { LogSeverity, ObservabilityLogLevel } from '../api/ObservabilityOptions'
import type { ReactNativeOptions } from '../api/Options'

// Native mode: the JS SDK records telemetry and the native SDK delivers it.

const options: ReactNativeOptions = {
	serviceName: 'test-service',
	backendUrl: 'https://backend.observability.test',
	otlpEndpoint: 'https://otel.observability.test',
}

let bridge: FakeBridge
let client: ObservabilityClient | undefined

async function startClient(
	clientOptions: ReactNativeOptions = options,
	getContext?: () => LDContext | undefined,
) {
	client = new ObservabilityClient('mob-key', clientOptions, getContext)
	_LDObserve._init(client)
	await client.whenInitialized()
	return client
}

const lastCall = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)!

beforeEach(() => {
	bridge = createFakeBridge()
	_setNativeBridgeForTesting(bridge as any)
	nativeObservability._resetForTesting()
	_LDObserve._resetForTesting()
})

afterEach(async () => {
	await client?.stop()
	client = undefined
	// Each test builds a new tracer provider; OpenTelemetry only accepts one global registration.
	trace.disable()
	context.disable()
	propagation.disable()
	_setNativeBridgeForTesting(undefined)
	nativeObservability._resetForTesting()
	_LDObserve._resetForTesting()
})

describe('ObservabilityClient with the native SDK', () => {
	it('starts the native SDK with the resolved options and reports its version', async () => {
		const started = await startClient({
			...options,
			attributes: { team: 'mobile' },
		})

		expect(started.isNative()).toBe(true)
		expect(started.nativeVersion()).toBe('0.70.2')
		expect(_LDObserve.nativeVersion).toBe('0.70.2')
		expect(bridge.start).toHaveBeenCalledWith(
			'mob-key',
			expect.any(String),
			expect.objectContaining({
				serviceName: 'test-service',
				backendUrl: 'https://backend.observability.test',
				attributes: expect.objectContaining({ team: 'mobile' }),
			}),
			undefined,
		)
	})

	it('reports the native session id', async () => {
		await startClient()
		expect(_LDObserve.getSessionInfo().sessionId).toBe('native-session')
	})

	it('exports finished spans to native with ids, times, attributes and events', async () => {
		await startClient()
		_LDObserve.setAttributes({ plan: 'pro' })
		const parent = _LDObserve.startSpan('parent')
		const child = _LDObserve.startSpan(
			'child',
			{ attributes: { step: 2 } },
			_LDObserve.getContextFromSpan(parent),
		)
		child.addEvent('checkpoint', { at: 'middle' })
		child.end()
		parent.end()
		await _LDObserve.flush()

		const spans = bridge.exportSpans.mock.calls.flatMap(([batch]) => batch)
		const exportedChild = spans.find((s: any) => s.name === 'child')
		const exportedParent = spans.find((s: any) => s.name === 'parent')
		expect(exportedChild).toMatchObject({
			traceId: exportedParent.traceId,
			parentSpanId: exportedParent.spanId,
			attributes: { step: 2, plan: 'pro' },
			events: [{ name: 'checkpoint', attributes: { at: 'middle' } }],
		})
		expect(exportedParent.parentSpanId).toBe('')
		expect(exportedChild.endTimeSeconds).toBeGreaterThanOrEqual(
			exportedChild.startTimeSeconds,
		)
		expect(bridge.flush).toHaveBeenCalled()
	})

	it('does not export spans marked not to record, such as LaunchDarkly SDK requests', async () => {
		await startClient()
		_LDObserve
			.startSpan('GET flag evaluation', {
				attributes: { [RECORD_ATTRIBUTE]: false },
			})
			.end()
		_LDObserve.startSpan('GET app request').end()
		await _LDObserve.flush()

		const names = bridge.exportSpans.mock.calls
			.flatMap(([batch]) => batch)
			.map((s: any) => s.name)
		expect(names).toContain('GET app request')
		expect(names).not.toContain('GET flag evaluation')
	})

	it('sends logs to native with a severity number and the active span', async () => {
		await startClient()
		_LDObserve.startActiveSpan('work', (span) => {
			_LDObserve.recordLog('legacy', 'warn', { a: 1 })
			span.end()
		})
		_LDObserve.recordLog('flutter-style', {
			severity: LogSeverity.error,
			stackTrace: 'at foo()',
			properties: { nested: { b: 2 } },
		})

		const [legacy] = bridge.recordLog.mock.calls[0]!
		expect(legacy).toMatchObject({
			message: 'legacy',
			severityNumber: LogSeverity.warn,
			attributes: { a: 1, 'log.source': 'react-native-plugin' },
		})
		expect(legacy.traceId).toMatch(/^[0-9a-f]{32}$/)
		expect(legacy.attributes).not.toHaveProperty('highlight.session_id')

		const [flutter] = lastCall(bridge.recordLog)
		expect(flutter).toMatchObject({
			message: 'flutter-style',
			severityNumber: LogSeverity.error,
			traceId: '',
			attributes: { 'nested.b': 2, 'exception.stacktrace': 'at foo()' },
		})
	})

	it('exports debug and trace logs by default, like the JavaScript-only SDK did', async () => {
		await startClient(options)
		_LDObserve.recordLog('verbose', 'debug')
		_LDObserve.recordLog('very verbose', 'trace')

		expect(bridge.recordLog.mock.calls.map(([log]) => log.message)).toEqual(
			['verbose', 'very verbose'],
		)
		expect(lastCall(bridge.start)[2].logsApiLevel).toBe(
			ObservabilityLogLevel.trace,
		)
	})

	it('drops logs below logsApiLevel', async () => {
		await startClient({
			...options,
			logsApiLevel: ObservabilityLogLevel.warn,
		})
		_LDObserve.recordLog('chatty', 'info')
		_LDObserve.recordLog('careful', 'warn')

		expect(bridge.recordLog.mock.calls.map(([log]) => log.message)).toEqual(
			['careful'],
		)
		expect(lastCall(bridge.recordLog)[0].isInternal).toBe(false)
	})

	it('sends metrics to native with their kind and shared attributes', async () => {
		await startClient()
		_LDObserve.setAttributes({ plan: 'pro' })
		_LDObserve.recordMetric({ name: 'fps', value: 60 })
		_LDObserve.recordCount({ name: 'taps', value: 3 })
		_LDObserve.recordIncr({ name: 'opens', value: 99 })
		_LDObserve.recordHistogram({ name: 'latency', value: 12 })
		_LDObserve.recordUpDownCounter({ name: 'queue', value: -1 })

		expect(
			bridge.recordMetric.mock.calls.map(([m]) => [
				m.kind,
				m.name,
				m.value,
			]),
		).toEqual([
			['gauge', 'fps', 60],
			['count', 'taps', 3],
			['incr', 'opens', 1],
			['histogram', 'latency', 12],
			['upDownCounter', 'queue', -1],
		])
		expect(bridge.recordMetric.mock.calls[0]![0].attributes).toEqual({
			plan: 'pro',
		})
	})

	it('sends track events to the single native emitter with context keys', async () => {
		await startClient(options, () => ({ kind: 'user', key: 'u1' }))
		_LDObserve.track('purchase', { item: { sku: 'a1' } }, 9.5)

		expect(lastCall(bridge.track)[0]).toEqual({
			key: 'purchase',
			data: expect.objectContaining({
				'item.sku': 'a1',
				'context.contextKeys.user': 'u1',
			}),
			metricValue: 9.5,
			contextKeys: { user: 'u1' },
		})
	})

	it('sends a buffered native track with its capture-time keys and no parent', async () => {
		let active: LDContext = { kind: 'user', key: 'u1' }
		client = new ObservabilityClient('mob-key', options, () => active)
		_LDObserve._init(client)
		_LDObserve.withSpan('NotTheParent', () => {
			_LDObserve.track('early')
		})
		active = { kind: 'user', key: 'u2' }
		await vi.waitFor(() => expect(bridge.track).toHaveBeenCalled())

		const track = lastCall(bridge.track)[0]
		expect(track).toMatchObject({
			key: 'early',
			contextKeys: { user: 'u1' },
		})
		expect(track.data['context.contextKeys.user']).toBe('u1')
		expect(track).not.toHaveProperty('parentSpanId')
	})

	it('sends the active span as the parent of a native track', async () => {
		await startClient()
		let parent: { traceId: string; spanId: string } | undefined
		_LDObserve.withSpan('TrackParent', (scope) => {
			parent = scope.span.spanContext()
			_LDObserve.track('in-span')
		})

		expect(lastCall(bridge.track)[0]).toMatchObject({
			key: 'in-span',
			traceId: parent!.traceId,
			parentSpanId: parent!.spanId,
		})
	})

	it('sends screen views and clicks to native', async () => {
		await startClient()
		_LDObserve.trackScreenView('Checkout', {
			screenClass: 'CheckoutScreen',
			properties: { step: 1 },
		})
		_LDObserve.trackClick({ id: 'buy', text: 'Buy', x: 10.4, y: 20.6 })

		expect(lastCall(bridge.trackScreenView)[0]).toEqual({
			name: 'Checkout',
			screenClass: 'CheckoutScreen',
			properties: { step: 1 },
		})
		expect(lastCall(bridge.trackClick)[0]).toMatchObject({
			id: 'buy',
			text: 'Buy',
			x: 10,
			y: 21,
			timestampMillis: expect.any(Number),
		})
	})

	it('sends Android click coordinates to native in pixels', async () => {
		const os = Platform.OS
		;(Platform as { OS: string }).OS = 'android'
		const ratio = vi.spyOn(PixelRatio, 'get').mockReturnValue(3)
		try {
			await startClient()
			_LDObserve.trackClick({ id: 'buy', x: 10.4, y: 20.6 })

			expect(lastCall(bridge.trackClick)[0]).toMatchObject({
				x: 31,
				y: 62,
			})
		} finally {
			;(Platform as { OS: string }).OS = os
			ratio.mockRestore()
		}
	})

	it('keeps screen views and clicks when custom spans are off', async () => {
		await startClient({ ...options, traces: { includeSpans: false } })
		_LDObserve.trackScreenView('Checkout')
		_LDObserve.trackClick({ id: 'buy' })

		expect(bridge.trackScreenView).toHaveBeenCalledTimes(1)
		expect(bridge.trackClick).toHaveBeenCalledTimes(1)
	})

	it('leaves analytics switches to native, which still records the replay timeline', async () => {
		await startClient({
			...options,
			analytics: { views: false, taps: false, trackEvents: false },
		})
		_LDObserve.trackScreenView('Checkout')
		_LDObserve.trackClick({ id: 'buy' })
		_LDObserve.track('purchase')

		expect(lastCall(bridge.start)[2]).toMatchObject({
			analytics: { views: false, taps: false, trackEvents: false },
		})
		expect(bridge.trackScreenView).toHaveBeenCalledTimes(1)
		expect(bridge.trackClick).toHaveBeenCalledTimes(1)
		expect(bridge.track).toHaveBeenCalledTimes(1)
	})

	it('sends track to native when traces are off', async () => {
		await startClient({ ...options, disableTraces: true })
		_LDObserve.track('purchase')
		expect(lastCall(bridge.track)[0]).toMatchObject({ key: 'purchase' })
	})

	it('sends screen views to native when only screen view spans are off', async () => {
		await startClient({ ...options, analytics: { views: false } })
		_LDObserve.trackScreenView('Checkout')

		expect(lastCall(bridge.start)[2].analytics).toMatchObject({
			views: false,
		})
		expect(lastCall(bridge.trackScreenView)[0]).toMatchObject({
			name: 'Checkout',
		})
	})

	it('sends LDObserve.track to native when custom spans are off, like the client track hook', async () => {
		await startClient({ ...options, traces: { includeSpans: false } })
		_LDObserve.track('purchase', { sku: 'a1' })
		client!.recordHookTrack('checkout', undefined, undefined, {})

		expect(lastCall(bridge.start)[2].traces).toMatchObject({
			includeSpans: false,
		})
		expect(bridge.track.mock.calls.map(([t]) => t.key)).toEqual([
			'purchase',
			'checkout',
		])
	})

	it('returns non-recording spans when traces are off', async () => {
		await startClient({ ...options, disableTraces: true })
		const span = _LDObserve.startWithHeaders('request', { 'x-id': '1' })
		span.setAttribute('a', 1)
		span.end()
		await _LDObserve.flush()

		expect(span.isRecording()).toBe(false)
		expect(span.spanContext().traceId).toMatch(/^0+$/)
		expect(bridge.exportSpans).not.toHaveBeenCalled()
	})

	it('reports no session id before the native SDK starts', async () => {
		bridge.start.mockReturnValue(new Promise(() => {}))
		const pending = new ObservabilityClient('mob-key', options)
		expect(pending.getSessionInfo().sessionId).toBe('')
	})

	it('stops reaching native after shutdown', async () => {
		await startClient()
		await _LDObserve.shutdown()
		bridge.recordLog.mockClear()
		bridge.track.mockClear()
		bridge.trackScreenView.mockClear()
		bridge.trackClick.mockClear()

		client!.recordLog('late', 'error')
		client!.track('late')
		client!.trackScreenView({ name: 'Late' })
		client!.trackClick({ id: 'late' })

		expect(bridge.recordLog).not.toHaveBeenCalled()
		expect(bridge.track).not.toHaveBeenCalled()
		expect(bridge.trackScreenView).not.toHaveBeenCalled()
		expect(bridge.trackClick).not.toHaveBeenCalled()
	})

	it('records exceptions as error spans exported to native', async () => {
		await startClient()
		_LDObserve.recordException('not an error', {
			properties: { where: 'cart' },
		})
		await _LDObserve.flush()

		const spans = bridge.exportSpans.mock.calls.flatMap(([batch]) => batch)
		const error = spans.find((s: any) => s.name === 'error')
		expect(error.attributes).toMatchObject({
			'exception.message': 'not an error',
			where: 'cart',
		})
		expect(error.statusCode).toBe(2)
	})

	it('emits app_reload when the native SDK was already running', async () => {
		bridge.start.mockResolvedValue({
			nativeVersion: '0.70.2',
			sessionId: 'native-session',
			alreadyStarted: true,
		})
		await startClient()
		await _LDObserve.flush()

		const spans = bridge.exportSpans.mock.calls.flatMap(([batch]) => batch)
		expect(spans.some((s: any) => s.name === 'app_reload')).toBe(true)
	})

	it('shuts down the native SDK', async () => {
		await startClient()
		await _LDObserve.shutdown()
		expect(bridge.shutdown).toHaveBeenCalledTimes(1)
	})

	it('shuts down the native SDK when shutdown lands during its start', async () => {
		let finishStart!: (result: object) => void
		bridge.start.mockReturnValue(
			new Promise((resolve) => {
				finishStart = resolve
			}),
		)
		client = new ObservabilityClient('mob-key', options)
		_LDObserve._init(client)
		await vi.waitFor(() => expect(bridge.start).toHaveBeenCalled())

		const shutdown = client.shutdown()
		finishStart({
			nativeVersion: '0.70.2',
			sessionId: 'native-session',
			alreadyStarted: false,
		})
		await shutdown

		expect(bridge.shutdown).toHaveBeenCalledTimes(1)
	})

	it('lets initStandalone retry after a failed initialization', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {})
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		bridge.start.mockRejectedValueOnce(new Error('boom'))
		vi.spyOn(SessionManager.prototype, 'initialize').mockRejectedValueOnce(
			new Error('storage'),
		)

		expect(
			await _LDObserve.initStandalone('mob-key', {
				observability: options,
			}),
		).toBe(false)
		expect(
			await _LDObserve.initStandalone('mob-key', {
				observability: options,
			}),
		).toBe(true)
		client = (_LDObserve as any)._sdk
		expect(client?.isNative()).toBe(true)
		error.mockRestore()
		warn.mockRestore()
	})

	it('cancels initStandalone when shutdown lands before it builds the client', async () => {
		const started = _LDObserve.initStandalone('mob-key', {
			observability: options,
		})
		await _LDObserve.shutdown()

		expect(await started).toBe(false)
		expect(bridge.start).not.toHaveBeenCalled()
		expect(_LDObserve.isInitialized()).toBe(false)

		expect(
			await _LDObserve.initStandalone('mob-key', {
				observability: options,
			}),
		).toBe(true)
		client = (_LDObserve as any)._sdk
		expect(bridge.start).toHaveBeenCalledTimes(1)
	})

	it('cancels initStandalone when shutdown lands while it waits for the previous shutdown', async () => {
		await startClient()
		let finishShutdown!: () => void
		bridge.shutdown.mockReturnValueOnce(
			new Promise<void>((resolve) => {
				finishShutdown = resolve
			}),
		)
		const firstShutdown = _LDObserve.shutdown()
		client = undefined
		const started = _LDObserve.initStandalone('mob-key', {
			observability: options,
		})
		const secondShutdown = _LDObserve.shutdown()
		finishShutdown()
		await firstShutdown
		await secondShutdown

		expect(await started).toBe(false)
		expect(bridge.start).toHaveBeenCalledTimes(1)
		expect(_LDObserve.isInitialized()).toBe(false)
	})

	it('keeps native stopped after falling back, so replay cannot deliver telemetry twice', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		bridge.start.mockRejectedValueOnce(new Error('boom'))
		const started = await startClient()
		expect(started.isNative()).toBe(false)

		await expect(nativeObservability.startSessionReplay()).rejects.toThrow(
			'JavaScript pipeline',
		)
		expect(bridge.start).toHaveBeenCalledTimes(1)
		expect(bridge.startSessionReplay).not.toHaveBeenCalled()

		await started.stop()
		client = undefined
		await nativeObservability.startSessionReplay()
		expect(bridge.start).toHaveBeenCalledTimes(2)
		expect(bridge.startSessionReplay).toHaveBeenCalledTimes(1)
		warn.mockRestore()
	})

	it('does not hold native back when stop lands during the failed native start', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		let failStart!: (error: Error) => void
		bridge.start.mockReturnValueOnce(
			new Promise((_, reject) => {
				failStart = reject
			}),
		)
		const stopping = new ObservabilityClient('mob-key', options)
		await vi.waitFor(() => expect(bridge.start).toHaveBeenCalled())
		await stopping.stop()
		failStart(new Error('boom'))
		await vi.waitFor(() =>
			expect(nativeObservability.hasStartRequested).toBe(false),
		)

		await nativeObservability.startSessionReplay()
		expect(bridge.start).toHaveBeenCalledTimes(2)
		warn.mockRestore()
	})

	it('falls back to the JavaScript pipeline when the native start fails', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		bridge.start.mockRejectedValue(new Error('boom'))
		const started = await startClient()

		expect(started.isNative()).toBe(false)
		expect(started.nativeVersion()).toBe('')
		_LDObserve.recordLog('js', 'info')
		expect(bridge.recordLog).not.toHaveBeenCalled()
		warn.mockRestore()
	})

	it('applies the analytics switches in JS after falling back', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		bridge.start.mockRejectedValue(new Error('boom'))
		const started = await startClient({
			...options,
			analytics: { views: false, taps: false },
		})
		const screenView = vi.spyOn(
			(started as any).instrumentationManager,
			'trackScreenView',
		)
		const click = vi.spyOn(
			(started as any).instrumentationManager,
			'trackClick',
		)

		_LDObserve.trackScreenView('Checkout')
		_LDObserve.trackClick({ id: 'buy' })

		expect(screenView).not.toHaveBeenCalled()
		expect(click).not.toHaveBeenCalled()
		warn.mockRestore()
	})
})

describe('Observability plugin with the native SDK', () => {
	const metadata = {
		sdk: {
			name: '@launchdarkly/react-native-client-sdk',
			version: '10.0.0',
		},
		mobileKey: 'mob-key',
	}

	const identify = (hook: any, status = 'completed') =>
		hook.afterIdentify(
			{ context: { kind: 'user', key: 'u1' }, timeout: 5 },
			{},
			{ status },
		)

	it('forwards identify to native, which records LD.identify', async () => {
		const plugin = new Observability(options)
		const [hook] = plugin.getHooks!(metadata as any)
		plugin.register({} as any, metadata as any)
		identify(hook)
		await _LDObserve.getSessionIdWhenReady(1000)
		client = (_LDObserve as any)._sdk

		expect(bridge.identify).toHaveBeenCalledWith(
			{ user: 'u1' },
			'u1',
			true,
			true,
		)
		expect(
			bridge.recordLog.mock.calls.some(
				([log]) => log.message === 'LD.identify',
			),
		).toBe(false)
	})

	it('records LD.identify in JS when contextFriendlyName is a function', async () => {
		const plugin = new Observability({
			...options,
			contextFriendlyName: () => 'Friendly',
		})
		const [hook] = plugin.getHooks!(metadata as any)
		plugin.register({} as any, metadata as any)
		identify(hook)
		await _LDObserve.getSessionIdWhenReady(1000)
		client = (_LDObserve as any)._sdk

		expect(bridge.identify).toHaveBeenCalledWith(
			{ user: 'u1' },
			'u1',
			true,
			false,
		)
		const log = bridge.recordLog.mock.calls.find(
			([l]) => l.message === 'LD.identify',
		)?.[0]
		expect(log.attributes).toMatchObject({
			key: 'Friendly',
			canonicalKey: 'u1',
		})
	})

	it('records LD.identify as an internal log that ignores logsApiLevel', async () => {
		const plugin = new Observability({
			...options,
			logsApiLevel: ObservabilityLogLevel.none,
			contextFriendlyName: () => 'Friendly',
		})
		const [hook] = plugin.getHooks!(metadata as any)
		plugin.register({} as any, metadata as any)
		identify(hook)
		await _LDObserve.getSessionIdWhenReady(1000)
		client = (_LDObserve as any)._sdk

		const log = bridge.recordLog.mock.calls.find(
			([l]) => l.message === 'LD.identify',
		)?.[0]
		expect(log).toMatchObject({ isInternal: true })
	})

	it('sends the client track hook to the native emitter', async () => {
		const plugin = new Observability(options)
		const [hook] = plugin.getHooks!(metadata as any)
		plugin.register({} as any, metadata as any)
		await _LDObserve.getSessionIdWhenReady(1000)
		client = (_LDObserve as any)._sdk

		hook!.afterTrack!({
			key: 'checkout',
			context: { kind: 'user', key: 'u1' },
			data: { cart: 3 },
			metricValue: 2,
		} as any)

		expect(lastCall(bridge.track)[0]).toMatchObject({
			key: 'checkout',
			data: { cart: 3 },
			metricValue: 2,
		})
	})

	it('skips the track hook span without the native module when track events are off', () => {
		_setNativeBridgeForTesting(null)
		const startActiveSpan = vi.fn()
		const provider = vi
			.spyOn(trace, 'getTracerProvider')
			.mockReturnValue({ getTracer: () => ({ startActiveSpan }) } as any)
		const track = (pluginOptions: ReactNativeOptions) => {
			const [hook] = new Observability(pluginOptions).getHooks!(
				metadata as any,
			)
			hook!.afterTrack!({
				key: 'checkout',
				context: { kind: 'user', key: 'u1' },
			} as any)
		}

		track({ ...options, analytics: { trackEvents: false } })
		track({ ...options, isEnabled: false })
		expect(startActiveSpan).not.toHaveBeenCalled()

		track(options)
		expect(startActiveSpan).toHaveBeenCalledTimes(1)
		provider.mockRestore()
	})
})
