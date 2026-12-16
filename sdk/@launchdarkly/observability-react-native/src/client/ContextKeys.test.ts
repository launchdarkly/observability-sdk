import type { LDContext } from '@launchdarkly/js-sdk-common'
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http'
import type { ResourceMetrics } from '@opentelemetry/sdk-metrics'
import type { ReadableLogRecord } from '@opentelemetry/sdk-logs'
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base'
import { InstrumentationManager } from './InstrumentationManager'
import { CustomLogExporter } from '../otel/CustomLogExporter'
import { CustomTraceExporter } from '../otel/CustomTraceExporter'
import { Observability } from '../plugin/observability'
import { _LDObserve } from '../sdk/LDObserve'
import { readContextKeys } from './contextAttribution'
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from 'vitest'

// Local endpoints that fail fast (connection refused) so nothing reaches the
// network.
const localOptions = {
	projectId: 'test-project-id',
	serviceName: 'test-service',
	backendUrl: 'http://127.0.0.1:1',
	otlpEndpoint: 'http://127.0.0.1:1',
	serviceVersion: '1.0.0',
	resourceAttributes: {},
	customHeaders: {},
	sessionTimeout: 15 * 60 * 1000,
	debug: false,
	isEnabled: true,
	disableErrorTracking: false,
	disableLogs: false,
	disableTraces: false,
	disableMetrics: false,
	tracingOrigins: false as const,
	urlBlocklist: [],
	networkRecording: {},
	contextFriendlyName: () => undefined,
	flagExposureDedupeWindowMillis: 0,
	flagExposureDedupeMaxSize: 2000,
	maxBufferSize: 1000,
	uploadIntervalMillis: 10 * 60 * 1000,
}

const USER_KEY = 'context.contextKeys.user'
const DEVICE_KEY = 'context.contextKeys.device'

const exportedMetrics: ResourceMetrics[] = []
const exportedLogs: ReadableLogRecord[] = []
const exportedSpans: ReadableSpan[] = []

beforeAll(() => {
	vi.spyOn(OTLPMetricExporter.prototype, 'export').mockImplementation(
		(items, resultCallback) => {
			exportedMetrics.push(items)
			resultCallback({ code: 0 })
		},
	)
	vi.spyOn(CustomLogExporter.prototype, 'export').mockImplementation(
		(items, resultCallback) => {
			exportedLogs.push(...items)
			resultCallback({ code: 0 })
		},
	)
	vi.spyOn(CustomTraceExporter.prototype, 'export').mockImplementation(
		(items, resultCallback) => {
			exportedSpans.push(...items)
			resultCallback({ code: 0 })
		},
	)
})

beforeEach(() => {
	exportedMetrics.length = 0
	exportedLogs.length = 0
	exportedSpans.length = 0
})

const findSpan = (predicate: (span: ReadableSpan) => boolean) => {
	const span = exportedSpans.find(predicate)
	expect(span).toBeDefined()
	return span!.attributes as Record<string, unknown>
}

const findLog = (body: string) => {
	const log = exportedLogs.find((l) => l.body === body)
	expect(log).toBeDefined()
	return log!.attributes as Record<string, unknown>
}

describe('InstrumentationManager context keys', () => {
	describe('capture snapshots', () => {
		it('snapshots only kind and key, replacing removed kinds', () => {
			let active: LDContext | undefined
			const manager = new InstrumentationManager(
				localOptions,
				() => active,
			)
			expect(manager.getContextKeyAttributes()).toEqual({})

			active = {
				kind: 'multi',
				user: { key: 'u1', name: 'ignored' },
				device: { key: 'd1' },
			}
			const snapshot = manager.getContextKeyAttributes()
			expect(snapshot).toEqual({ [USER_KEY]: 'u1', [DEVICE_KEY]: 'd1' })
			expect(Object.isFrozen(snapshot)).toBe(true)

			active = { kind: 'device', key: 'd2', anonymous: true }
			expect(manager.getContextKeyAttributes()).toEqual({
				[DEVICE_KEY]: 'd2',
			})
			active = { key: 'legacy-user' }
			expect(manager.getContextKeyAttributes()).toEqual({
				[USER_KEY]: 'legacy-user',
			})
			active = undefined
			expect(manager.getContextKeyAttributes()).toEqual({})
			expect(snapshot).toEqual({ [USER_KEY]: 'u1', [DEVICE_KEY]: 'd1' })
		})

		it('adds context keys to metrics alongside global attributes', () => {
			const instrument = { record: vi.fn(), add: vi.fn() }
			const meter = {
				createGauge: vi.fn(() => instrument),
				createCounter: vi.fn(() => instrument),
				createHistogram: vi.fn(() => instrument),
				createUpDownCounter: vi.fn(() => instrument),
			}
			const manager = new InstrumentationManager(localOptions, () => ({
				key: 'current',
			}))
			;(manager as any).getMeter = () => meter
			manager.setAttributes({ campaign: 'spring' })

			const metric = { name: 'm', value: 2, attributes: { own: 'v' } }
			const expected = {
				campaign: 'spring',
				[USER_KEY]: 'current',
				own: 'v',
			}
			manager.recordMetric(metric)
			manager.recordHistogram(metric)
			manager.recordCount(metric)
			manager.recordIncr(metric)
			manager.recordUpDownCounter(metric)
			expect(instrument.record).toHaveBeenNthCalledWith(1, 2, expected)
			expect(instrument.record).toHaveBeenNthCalledWith(2, 2, expected)
			expect(instrument.add).toHaveBeenNthCalledWith(1, 2, expected)
			expect(instrument.add).toHaveBeenNthCalledWith(2, 1, expected)
			expect(instrument.add).toHaveBeenNthCalledWith(3, 2, expected)
			manager.recordMetric(metric, {})
			manager.recordMetric(metric, { [USER_KEY]: 'earlier' })
			expect(instrument.record).toHaveBeenNthCalledWith(3, 2, {
				campaign: 'spring',
				own: 'v',
			})
			expect(instrument.record).toHaveBeenNthCalledWith(4, 2, {
				...expected,
				[USER_KEY]: 'earlier',
			})
		})
	})

	describe('plugin attribution', () => {
		let active: LDContext | undefined
		const plugin = new Observability(localOptions)
		const metadata = {
			sdk: { name: 'test-sdk', version: '1.0.0' },
			mobileKey: 'mob-key',
		}
		const [hook] = plugin.getHooks!(metadata)

		const identify = (context: LDContext, status = 'completed') =>
			hook.afterIdentify!({ context, timeout: 5 } as any, {}, {
				status,
			} as any)

		beforeAll(async () => {
			_LDObserve._resetForTesting()
			_LDObserve.recordLog('unbound', 'info')
			_LDObserve.recordMetric({ name: 'startup', value: 1 })
			_LDObserve.recordError(new Error('unbound-error'))
			plugin.register({ getContext: () => active }, metadata)
			_LDObserve.recordLog('before-activation', 'info')
			active = {
				kind: 'multi',
				user: { key: 'user-1' },
				device: { key: 'device-1' },
			}
			_LDObserve.recordLog('during-identify', 'info')
			_LDObserve.recordMetric({ name: 'startup', value: 2 })
			_LDObserve.recordError(new Error('during-identify-error'))
			_LDObserve.track('during-identify-track')
			identify(active)
			active = { key: 'user-2' }
			await vi.waitFor(
				() => expect(_LDObserve.isInitialized()).toBe(true),
				{ timeout: 2000 },
			)
		})

		afterAll(async () => {
			await _LDObserve.stop()
			_LDObserve._resetForTesting()
		})

		it('preserves buffered absence and identity through export over an account change', async () => {
			_LDObserve.recordMetric({ name: 'startup', value: 3 })
			await _LDObserve.flush()
			expect(findLog('LD.identify')).toMatchObject({
				[DEVICE_KEY]: 'device-1',
				// The bare keys on the identify log are kept for back-compat.
				device: 'device-1',
			})

			for (const body of ['unbound', 'before-activation']) {
				const log = findLog(body)
				expect(log[DEVICE_KEY]).toBeUndefined()
				expect(log[USER_KEY]).toBeUndefined()
			}
			expect(findLog('during-identify')).toMatchObject({
				[DEVICE_KEY]: 'device-1',
				[USER_KEY]: 'user-1',
			})
			expect(
				findSpan(
					(s) =>
						s.attributes['exception.message'] === 'unbound-error',
				)[USER_KEY],
			).toBeUndefined()
			expect(
				findSpan(
					(s) =>
						s.attributes['exception.message'] ===
						'during-identify-error',
				),
			).toMatchObject({ [DEVICE_KEY]: 'device-1', [USER_KEY]: 'user-1' })
			expect(
				findSpan((s) => s.attributes.key === 'during-identify-track'),
			).toMatchObject({ [DEVICE_KEY]: 'device-1', [USER_KEY]: 'user-1' })
			const points = exportedMetrics
				.flatMap((resource) => resource.scopeMetrics)
				.flatMap((scope) => scope.metrics)
				.filter((metric) => metric.descriptor.name === 'startup')
				.flatMap((metric) =>
					metric.dataPoints.map(({ value, attributes }) => [
						value,
						attributes[USER_KEY],
						attributes[DEVICE_KEY],
					]),
				)
			expect(points).toEqual([
				[1, undefined, undefined],
				[2, 'user-1', 'device-1'],
				[3, 'user-2', undefined],
			])
		})

		describe('after a multi-context identify', () => {
			beforeAll(() => {
				active = {
					kind: 'multi',
					user: { key: 'user-1' },
					device: { key: 'device-1' },
				}
				identify(active)
			})

			const expected = { [USER_KEY]: 'user-1', [DEVICE_KEY]: 'device-1' }

			it('adds keys to recordLog', async () => {
				_LDObserve.recordLog('post-login', 'info', { own: 'v' })
				await _LDObserve.flush()
				expect(findLog('post-login')).toMatchObject({
					...expected,
					own: 'v',
				})
			})

			it('adds keys to recordError spans', async () => {
				_LDObserve.recordError(new Error('boom-context'))
				await _LDObserve.flush()
				expect(
					findSpan(
						(s) =>
							s.attributes['exception.message'] ===
							'boom-context',
					),
				).toMatchObject(expected)
			})

			it('adds keys to console.error spans', async () => {
				console.error('boom-console-context')
				await _LDObserve.flush()
				expect(
					findSpan((s) =>
						String(s.attributes['exception.message']).includes(
							'boom-console-context',
						),
					),
				).toMatchObject(expected)
			})

			it('adds keys to manual and track spans', async () => {
				_LDObserve.startSpan('manual-context').end()
				_LDObserve.track('signup-context')
				await _LDObserve.flush()
				expect(
					findSpan((s) => s.name === 'manual-context'),
				).toMatchObject(expected)
				expect(
					findSpan(
						(s) =>
							s.name === 'track' &&
							s.attributes.key === 'signup-context',
					),
				).toMatchObject(expected)
			})

			it('adds keys to flag evaluation spans', async () => {
				hook.afterEvaluation!(
					{ flagKey: 'context-flag', defaultValue: false } as any,
					{},
					{ value: true, variationIndex: 0, reason: null },
				)
				await _LDObserve.flush()
				expect(
					findSpan(
						(s) =>
							s.attributes['feature_flag.key'] === 'context-flag',
					),
				).toMatchObject(expected)
			})

			it('adds keys to network spans', async () => {
				const url = 'http://127.0.0.1:59999/context-keys'
				await new Promise<void>((resolve) => {
					const xhr = new XMLHttpRequest()
					xhr.onloadend = () => resolve()
					xhr.open('GET', url)
					xhr.send()
				})
				const isXhrSpan = (s: ReadableSpan) =>
					Object.values(s.attributes).some((v) => v === url)
				await vi.waitFor(async () => {
					await _LDObserve.flush()
					expect(exportedSpans.some(isXhrSpan)).toBe(true)
				})
				expect(findSpan(isXhrSpan)).toMatchObject(expected)
			})
		})

		it('replaces keys on re-identify', async () => {
			active = { kind: 'user', key: 'user-2' }
			identify(active)
			_LDObserve.recordLog('re-identified', 'info')
			await _LDObserve.flush()
			const log = findLog('re-identified')
			expect(log).toMatchObject({ [USER_KEY]: 'user-2' })
			expect(log).not.toHaveProperty(DEVICE_KEY)
		})

		it('keeps facade attribution with the first registered client', async () => {
			active = { key: 'primary' }
			const getContext = vi.fn(() => ({ key: 'secondary' }))
			new Observability(localOptions).register({ getContext }, metadata)
			_LDObserve.recordLog('primary-owner', 'info')
			await _LDObserve.flush()

			expect(findLog('primary-owner')[USER_KEY]).toBe('primary')
			expect(getContext).not.toHaveBeenCalled()
		})

		it('follows activation before completion and after transport failure, despite shed and late hooks', async () => {
			active = { kind: 'user', key: 'user-3' }
			const span = _LDObserve.startSpan('spans-keep-start-identity')
			identify(active, 'error')
			identify({ key: 'never-active' }, 'shed')
			_LDObserve.recordLog('after-transport-failure', 'info')

			active = {
				kind: 'device',
				key: 'anonymous-device',
				anonymous: true,
			}
			identify({ key: 'user-3' })
			_LDObserve.recordLog('after-logout', 'info')
			_LDObserve.recordError(new Error('after-logout-error'), undefined, {
				span,
			})
			span.end()
			await _LDObserve.flush()

			expect(findLog('after-transport-failure')[USER_KEY]).toBe('user-3')
			expect(findLog('after-logout')[USER_KEY]).toBeUndefined()
			expect(findLog('after-logout')[DEVICE_KEY]).toBe('anonymous-device')
			expect(findLog('LD.identify')).toMatchObject({
				user: 'user-3',
				canonicalKey: 'user-3',
				[DEVICE_KEY]: 'anonymous-device',
			})

			const exported = exportedSpans.find(
				(s) => s.name === 'spans-keep-start-identity',
			)!
			expect(exported.attributes[USER_KEY]).toBe('user-3')
			expect(exported.attributes[DEVICE_KEY]).toBeUndefined()
			expect(exported.events[0].attributes?.[DEVICE_KEY]).toBe(
				'anonymous-device',
			)
			expect(exported.events[0].attributes?.[USER_KEY]).toBeUndefined()
		})
	})

	it('registers a minimal client without getContext as unattributed', () => {
		const register = vi
			.spyOn(_LDObserve, '_register')
			.mockImplementation(() => {})
		try {
			new Observability(localOptions).register(
				{},
				{
					sdk: { name: 'test-sdk', version: '1.0.0' },
					mobileKey: 'mob-key',
				},
			)
			const getContext = register.mock.calls[0]![2]
			expect(getContext()).toBeUndefined()
			expect(readContextKeys(getContext)).toEqual({})
		} finally {
			register.mockRestore()
		}
	})
})
