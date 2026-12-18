import {
	type Mock,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from 'vitest'
import { registerFlushOnUnload } from './index'

describe('registerFlushOnUnload', () => {
	let traceExporter: { setUnloading: Mock }
	let metricExporter: { setUnloading: Mock }
	let spanProcessor: { setSkipPendingOnFlush: Mock }
	let tracerProvider: {
		forceFlush: Mock
	}
	let meterProvider: {
		forceFlush: Mock
	}
	let cleanup: () => void

	beforeEach(() => {
		traceExporter = { setUnloading: vi.fn() }
		metricExporter = { setUnloading: vi.fn() }
		spanProcessor = { setSkipPendingOnFlush: vi.fn() }
		tracerProvider = {
			forceFlush: vi.fn().mockResolvedValue(undefined),
		}
		meterProvider = {
			forceFlush: vi.fn().mockResolvedValue(undefined),
		}
		cleanup = registerFlushOnUnload(
			traceExporter,
			metricExporter,
			spanProcessor,
			() => ({
				tracerProvider,
				meterProvider,
			}),
		)
		setVisibility('visible')
	})

	afterEach(() => {
		cleanup()
	})

	it('flushes on visibilitychange → hidden and toggles exporters into unload mode', () => {
		setVisibility('hidden')
		document.dispatchEvent(new Event('visibilitychange'))

		expect(traceExporter.setUnloading).toHaveBeenCalledWith(true)
		expect(metricExporter.setUnloading).toHaveBeenCalledWith(true)
		expect(spanProcessor.setSkipPendingOnFlush).toHaveBeenCalledWith(true)
		expect(tracerProvider.forceFlush).toHaveBeenCalledTimes(1)
		expect(meterProvider.forceFlush).toHaveBeenCalledTimes(1)
	})

	it('resets unload mode when the tab becomes visible again (bfcache restore)', () => {
		setVisibility('hidden')
		document.dispatchEvent(new Event('visibilitychange'))
		setVisibility('visible')
		document.dispatchEvent(new Event('visibilitychange'))

		expect(traceExporter.setUnloading).toHaveBeenLastCalledWith(false)
		expect(metricExporter.setUnloading).toHaveBeenLastCalledWith(false)
		expect(spanProcessor.setSkipPendingOnFlush).toHaveBeenLastCalledWith(
			false,
		)
	})

	it('flushes on pagehide', () => {
		window.dispatchEvent(new Event('pagehide'))

		expect(traceExporter.setUnloading).toHaveBeenCalledWith(true)
		expect(metricExporter.setUnloading).toHaveBeenCalledWith(true)
		expect(tracerProvider.forceFlush).toHaveBeenCalledTimes(1)
		expect(meterProvider.forceFlush).toHaveBeenCalledTimes(1)
	})

	it('collects metrics for each exit signal and reopens on pageshow', async () => {
		meterProvider.forceFlush.mockReturnValueOnce(new Promise(() => {}))
		setVisibility('hidden')
		document.dispatchEvent(new Event('visibilitychange'))
		// The hide export is still pending when pagehide arrives.
		window.dispatchEvent(new Event('pagehide'))
		expect(tracerProvider.forceFlush).toHaveBeenCalledTimes(2)
		expect(meterProvider.forceFlush).toHaveBeenCalledTimes(2)
		await new Promise((resolve) => setTimeout(resolve, 0))

		setVisibility('visible')
		window.dispatchEvent(new Event('pageshow'))
		expect(traceExporter.setUnloading).toHaveBeenLastCalledWith(false)
		window.dispatchEvent(new Event('pagehide'))
		expect(meterProvider.forceFlush).toHaveBeenCalledTimes(3)
	})

	it('does not flush on visibilitychange → visible', () => {
		setVisibility('visible')
		document.dispatchEvent(new Event('visibilitychange'))
		expect(tracerProvider.forceFlush).not.toHaveBeenCalled()
		expect(meterProvider.forceFlush).not.toHaveBeenCalled()
	})

	it('does not treat the initial pageshow of a background tab as an exit', () => {
		setVisibility('hidden')
		window.dispatchEvent(new Event('pageshow'))
		expect(traceExporter.setUnloading).not.toHaveBeenCalled()
		expect(metricExporter.setUnloading).not.toHaveBeenCalled()
		expect(spanProcessor.setSkipPendingOnFlush).not.toHaveBeenCalled()
		expect(tracerProvider.forceFlush).not.toHaveBeenCalled()
		expect(meterProvider.forceFlush).not.toHaveBeenCalled()
	})

	it('stops listening after cleanup', () => {
		cleanup()
		cleanup = () => {}

		setVisibility('hidden')
		document.dispatchEvent(new Event('visibilitychange'))
		window.dispatchEvent(new Event('pagehide'))

		expect(tracerProvider.forceFlush).not.toHaveBeenCalled()
		expect(meterProvider.forceFlush).not.toHaveBeenCalled()
	})

	it('swallows forceFlush rejections so unload handlers never throw', () => {
		tracerProvider.forceFlush.mockRejectedValueOnce(new Error('boom'))
		expect(() => window.dispatchEvent(new Event('pagehide'))).not.toThrow()
	})
})

function setVisibility(state: 'hidden' | 'visible') {
	Object.defineProperty(document, 'visibilityState', {
		configurable: true,
		get: () => state,
	})
}
