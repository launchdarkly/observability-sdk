import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _setNativeBridgeForTesting } from './bridge'
import { nativeObservability } from './NativeObservability'
import { createFakeBridge, type FakeBridge } from '../__mocks__/fakeBridge'
import {
	toSeverityNumber,
	toWireObservabilityOptions,
	toWireSessionReplayOptions,
} from './wire'
import { resolveOptions } from '../client/resolveOptions'
import { LogSeverity, ObservabilityLogLevel } from '../api/ObservabilityOptions'
import type { ReactNativeOptions } from '../api/Options'
import { SDK_VERSION } from '../version'

let bridge: FakeBridge

beforeEach(() => {
	bridge = createFakeBridge()
	_setNativeBridgeForTesting(bridge as any)
	nativeObservability._resetForTesting()
})

afterEach(() => {
	_setNativeBridgeForTesting(undefined)
	nativeObservability._resetForTesting()
})

const observabilityWire = () =>
	toWireObservabilityOptions({}, resolveOptions('key', {}), {})

describe('NativeObservabilityCoordinator', () => {
	it('is unavailable without the native module', () => {
		_setNativeBridgeForTesting(null)
		expect(nativeObservability.isAvailable()).toBe(false)
	})

	it('merges observability and replay registered in the same tick into one start', async () => {
		nativeObservability.configureObservability(
			'mob-key',
			observabilityWire(),
		)
		const started = nativeObservability.start()
		// Registered after start() was requested, but before the deferred start runs.
		nativeObservability.configureReplay(toWireSessionReplayOptions({}))

		const result = await started

		expect(bridge.start).toHaveBeenCalledTimes(1)
		expect(bridge.start).toHaveBeenCalledWith(
			'mob-key',
			SDK_VERSION,
			expect.objectContaining({
				serviceName: 'launchdarkly-observability-react-native',
			}),
			expect.objectContaining({ isEnabled: true, sampleRate: 1 }),
		)
		expect(result).toEqual({
			nativeVersion: '0.70.2',
			sessionId: 'native-session',
			alreadyStarted: false,
		})
		expect(nativeObservability.nativeVersion).toBe('0.70.2')
	})

	it('shares one start between callers', async () => {
		nativeObservability.configureObservability(
			'mob-key',
			observabilityWire(),
		)
		await Promise.all([
			nativeObservability.start(),
			nativeObservability.start(),
		])
		expect(bridge.start).toHaveBeenCalledTimes(1)
	})

	it('ignores options that arrive after the start ran', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		nativeObservability.configureObservability(
			'mob-key',
			observabilityWire(),
		)
		await nativeObservability.start()

		expect(
			nativeObservability.configureReplay(toWireSessionReplayOptions({})),
		).toBe(false)

		expect(warn).toHaveBeenCalled()
		expect(bridge.start.mock.calls[0]![3]).toBeUndefined()
		warn.mockRestore()
	})

	it('reports success for late replay options when the start already included replay', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		nativeObservability.setMobileKey('mob-key')
		nativeObservability.configureReplay(toWireSessionReplayOptions({}))
		await nativeObservability.start()

		expect(
			nativeObservability.configureReplay(toWireSessionReplayOptions({})),
		).toBe(true)
		expect(bridge.start).toHaveBeenCalledTimes(1)
		warn.mockRestore()
	})

	it('uses the replay fallback observability options in a replay-only app', async () => {
		nativeObservability.setMobileKey('mob-key')
		nativeObservability.configureReplay(toWireSessionReplayOptions({}), {
			backendUrl: 'https://backend.example',
		})
		await nativeObservability.start()
		expect(bridge.start.mock.calls[0]![2]).toEqual({
			backendUrl: 'https://backend.example',
		})
	})

	it('rejects without a mobile key and allows a retry', async () => {
		await expect(nativeObservability.start()).rejects.toThrow(/mobile key/)
		nativeObservability.setMobileKey('mob-key')
		await expect(nativeObservability.start()).resolves.toBeDefined()
	})

	it('blocks a retry the moment a start with a fallback owner fails', async () => {
		nativeObservability.setMobileKey('mob-key')
		bridge.start.mockRejectedValueOnce(new Error('native boom'))
		const owner = {}
		const first = nativeObservability.start(owner)
		// Runs right after the coordinator's own failure handler, before the owner resumes.
		const retry = first.catch(() => nativeObservability.start())

		await expect(first).rejects.toThrow('native boom')
		await expect(retry).rejects.toThrow(/JavaScript pipeline is delivering/)
		expect(bridge.start).toHaveBeenCalledTimes(1)

		nativeObservability.releaseJsFallback(owner)
		await expect(nativeObservability.start()).resolves.toBeDefined()
	})

	it('does not block retries for a fallback owner released before the start failed', async () => {
		nativeObservability.setMobileKey('mob-key')
		bridge.start.mockRejectedValueOnce(new Error('native boom'))
		const owner = {}
		const first = nativeObservability.start(owner)
		nativeObservability.releaseJsFallback(owner)

		await expect(first).rejects.toThrow('native boom')
		await expect(nativeObservability.start()).resolves.toBeDefined()
	})

	it('forwards an identify made before the start once it completes', async () => {
		nativeObservability.configureObservability(
			'mob-key',
			observabilityWire(),
		)
		nativeObservability.identify({ user: 'u1' }, 'u1', true)
		expect(bridge.identify).not.toHaveBeenCalled()

		await nativeObservability.start()

		expect(bridge.identify).toHaveBeenCalledWith(
			{ user: 'u1' },
			'u1',
			true,
			true,
		)
	})

	it('dedupes the identify both plugin hooks forward in one tick', async () => {
		nativeObservability.configureObservability(
			'mob-key',
			observabilityWire(),
		)
		await nativeObservability.start()

		nativeObservability.identify({ user: 'u1' }, 'u1', true)
		nativeObservability.identify({ user: 'u1' }, 'u1', true)
		nativeObservability.identify({ user: 'u1' }, 'u1', false)

		expect(bridge.identify).toHaveBeenCalledTimes(2)
	})

	it('skips the native identify hook when JS owns the LD.identify log', async () => {
		nativeObservability.configureObservability(
			'mob-key',
			observabilityWire(),
			{
				jsOwnsIdentifyLog: true,
			},
		)
		await nativeObservability.start()
		nativeObservability.identify({ user: 'u1' }, 'u1', true)
		expect(bridge.identify).toHaveBeenCalledWith(
			{ user: 'u1' },
			'u1',
			true,
			false,
		)
	})

	it('starts the native SDK before starting replay', async () => {
		nativeObservability.setMobileKey('mob-key')
		await nativeObservability.startSessionReplay()
		expect(bridge.start).toHaveBeenCalledTimes(1)
		expect(bridge.startSessionReplay).toHaveBeenCalledTimes(1)
	})

	it('does not start the native SDK just to stop replay', async () => {
		await nativeObservability.stopSessionReplay()
		expect(bridge.start).not.toHaveBeenCalled()
		expect(bridge.stopSessionReplay).not.toHaveBeenCalled()
	})

	it('reads the session id from native once started', async () => {
		expect(nativeObservability.sessionId()).toBe('')
		nativeObservability.setMobileKey('mob-key')
		await nativeObservability.start()
		expect(nativeObservability.sessionId()).toBe('native-session')
	})
})

describe('wire options', () => {
	it('maps Flutter-shaped observability options', () => {
		const options = {
			serviceName: 'svc',
			serviceVersion: '3.1.0',
			attributes: { team: 'mobile' },
			sessionBackgroundTimeout: 60_000,
			logsApiLevel: ObservabilityLogLevel.warn,
			traces: { includeErrors: false },
			metricsEnabled: false,
			analytics: { taps: false },
			instrumentation: { crashReporting: true },
			contextFriendlyName: 'friendly',
		}
		const wire = toWireObservabilityOptions(
			options,
			resolveOptions('key', options),
			{ 'os.name': 'iOS' },
		)
		expect(wire).toMatchObject({
			isEnabled: true,
			serviceName: 'svc',
			serviceVersion: '3.1.0',
			contextFriendlyName: 'friendly',
			attributes: { team: 'mobile', 'os.name': 'iOS' },
			customHeaders: {},
			sessionBackgroundTimeoutMillis: 60_000,
			logsApiLevel: LogSeverity.warn,
			metricsEnabled: false,
			traces: { includeErrors: false, includeSpans: true },
			analytics: { taps: false, views: true, trackEvents: true },
			instrumentation: { launchTimes: true, crashReporting: true },
		})
	})

	it('lets user resource attributes win over platform attributes', () => {
		const options: ReactNativeOptions = {
			resourceAttributes: { 'os.name': 'custom' },
		}
		const wire = toWireObservabilityOptions(
			options,
			resolveOptions('key', options),
			{ 'os.name': 'iOS', 'os.version': '26.2' },
		)
		expect(wire.attributes).toMatchObject({
			'os.name': 'custom',
			'os.version': '26.2',
		})
	})

	it('keeps the native defaults for unset service version and session timeout', () => {
		const wire = observabilityWire()
		expect(wire).not.toHaveProperty('serviceVersion')
		expect(wire).not.toHaveProperty('sessionBackgroundTimeoutMillis')
		expect(wire.instrumentation.crashReporting).toBe(false)
	})

	it('sends the React Native upload interval default, not the native one', () => {
		expect(observabilityWire().uploadIntervalMillis).toBe(5000)
	})

	it('sends the default upload interval for non-positive values', () => {
		for (const uploadIntervalMillis of [0, -1]) {
			const options = { uploadIntervalMillis }
			expect(
				toWireObservabilityOptions(
					options,
					resolveOptions('key', options),
					{},
				).uploadIntervalMillis,
			).toBe(5000)
		}
	})

	it('turns persistence on only when it is configured', () => {
		expect(observabilityWire().persistence).toEqual({ isEnabled: false })

		const wire = (persistence: object) =>
			toWireObservabilityOptions(
				{ persistence },
				resolveOptions('key', {}),
				{},
			).persistence
		expect(wire({})).toEqual({ isEnabled: true })
		expect(wire({ maxBytes: 1_000_000 })).toEqual({
			isEnabled: true,
			maxBytes: 1_000_000,
		})
		expect(wire({ isEnabled: false, maxBytes: 1_000_000 })).toEqual({
			isEnabled: false,
			maxBytes: 1_000_000,
		})
	})

	it('maps the deprecated flags onto the Flutter-shaped switches', () => {
		const options = {
			disableErrorTracking: true,
			disableTraces: true,
		}
		const wire = toWireObservabilityOptions(
			options,
			resolveOptions('key', options),
			{},
		)
		expect(wire.traces.includeErrors).toBe(false)
		expect(wire.traces.includeSpans).toBe(false)
	})

	it('carries a configuration written for the JavaScript-only SDK to native', () => {
		// Every option the SDK had before the native pipeline, typed as `ReactNativeOptions`.
		const options: ReactNativeOptions = {
			serviceName: 'svc',
			serviceVersion: '2.0.0',
			backendUrl: 'https://pub.example.com',
			otlpEndpoint: 'https://otel.example.com',
			resourceAttributes: { team: 'mobile' },
			customHeaders: { 'x-tenant': 't1' },
			tracingOrigins: ['api.example.com'],
			urlBlocklist: ['secret.example.com'],
			sessionTimeout: 60_000,
			debug: true,
			disableErrorTracking: true,
			disableTraces: false,
			networkRecording: { recordHeadersAndBody: true },
			contextFriendlyName: (context) => context.key,
			flagExposureDedupeWindowMillis: 1000,
			flagExposureDedupeMaxSize: 10,
			maxBufferSize: 100,
			uploadIntervalMillis: 1000,
		}
		const wire = toWireObservabilityOptions(
			options,
			resolveOptions('key', options),
			{},
		)
		expect(wire).toMatchObject({
			serviceName: 'svc',
			serviceVersion: '2.0.0',
			backendUrl: 'https://pub.example.com',
			otlpEndpoint: 'https://otel.example.com',
			attributes: { team: 'mobile' },
			customHeaders: { 'x-tenant': 't1' },
			sessionBackgroundTimeoutMillis: 60_000,
			debug: true,
			logsApiLevel: LogSeverity.trace,
			metricsEnabled: true,
			traces: { includeErrors: false, includeSpans: true },
			uploadIntervalMillis: 1000,
		})
		expect(
			toWireObservabilityOptions(
				{ sessionTimeout: 60_000, sessionBackgroundTimeout: 30_000 },
				resolveOptions('key', {}),
				{},
			).sessionBackgroundTimeoutMillis,
		).toBe(30_000)
	})

	it('fills session replay defaults', () => {
		expect(toWireSessionReplayOptions({ scale: 0 })).toEqual({
			isEnabled: true,
			sampleRate: 1,
			captureMode: 'image',
			frameRate: 1,
			scale: 1,
			imageQuality: 0.3,
			privacy: {
				maskTextInputs: true,
				maskWebViews: false,
				maskLabels: false,
				maskImages: false,
				minimumAlpha: 0.02,
				maskTestIDs: ['__LD_INTERNAL_MASK__'],
				unmaskTestIDs: ['__LD_INTERNAL_UNMASK__'],
			},
		})
	})

	it('passes the replay capture mode through', () => {
		expect(
			toWireSessionReplayOptions({ captureMode: 'viewHierarchy' })
				.captureMode,
		).toBe('viewHierarchy')
	})

	it('puts the LDMask / LDUnmask testIDs first in the replay lists, once', () => {
		const { privacy } = toWireSessionReplayOptions({
			privacy: {
				maskTestIDs: ['password', '__LD_INTERNAL_MASK__'],
				unmaskTestIDs: ['safe'],
			},
		})
		expect(privacy.maskTestIDs).toEqual([
			'__LD_INTERNAL_MASK__',
			'password',
		])
		expect(privacy.unmaskTestIDs).toEqual([
			'__LD_INTERNAL_UNMASK__',
			'safe',
		])
	})

	it('maps level names to severity numbers', () => {
		expect(toSeverityNumber('warn')).toBe(LogSeverity.warn)
		expect(toSeverityNumber('log')).toBe(LogSeverity.info)
		expect(toSeverityNumber(LogSeverity.fatal)).toBe(LogSeverity.fatal)
		expect(toSeverityNumber('unknown')).toBe(LogSeverity.info)
	})
})
