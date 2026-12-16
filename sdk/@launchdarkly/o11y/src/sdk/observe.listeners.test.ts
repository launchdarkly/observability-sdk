import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConsoleListener } from '../client/listeners/console-listener'
import { ErrorListener } from '../client/listeners/error-listener'
import { JankListener } from '../client/listeners/jank-listener/jank-listener'
import { LongtaskListener } from '../client/listeners/longtask-listener'
import { NetworkPerformanceListener } from '../client/listeners/network-listener/performance-listener'
import { PerformanceListener } from '../client/listeners/performance-listener/performance-listener'
import { ReportingObserverListener } from '../client/listeners/reporting-observer-listener'
import { ViewportResizeListener } from '../client/listeners/viewport-resize-listener'
import { WebVitalsListener } from '../client/listeners/web-vitals-listener/web-vitals-listener'
import type { ObserveOptions } from '../client/types/observe'
import { getPerformanceMethods } from '../client/utils/performance/performance'
import { ObserveSDK } from './observe'

vi.mock('../client/listeners/console-listener', () => ({
	ConsoleListener: vi.fn(),
}))
vi.mock('../client/listeners/error-listener', () => ({
	ErrorListener: vi.fn(),
}))
vi.mock('../client/listeners/jank-listener/jank-listener', () => ({
	JankListener: vi.fn(),
}))
vi.mock('../client/listeners/longtask-listener', () => ({
	LongtaskListener: vi.fn(),
}))
vi.mock('../client/listeners/network-listener/performance-listener', () => ({
	NetworkPerformanceListener: vi.fn(),
}))
vi.mock(
	'../client/listeners/performance-listener/performance-listener',
	() => ({
		PerformanceListener: vi.fn(),
	}),
)
vi.mock('../client/listeners/reporting-observer-listener', () => ({
	ReportingObserverListener: vi.fn(),
}))
vi.mock('../client/listeners/viewport-resize-listener', () => ({
	ViewportResizeListener: vi.fn(),
}))
vi.mock('../client/listeners/web-vitals-listener/web-vitals-listener', () => ({
	WebVitalsListener: vi.fn(),
}))
vi.mock('../client/utils/performance/performance', () => ({
	getPerformanceMethods: vi.fn(() => ({
		getDeviceDetails: () => ({ deviceMemory: 8 }),
	})),
}))

const metricListeners = {
	PerformanceListener,
	JankListener,
	WebVitalsListener,
	ViewportResizeListener,
	NetworkPerformanceListener,
	LongtaskListener,
}

const setUp = (options: Partial<ObserveOptions> = {}) => {
	const observe = new ObserveSDK({
		backendUrl: 'https://pub.example.com',
		otel: { otlpEndpoint: 'https://otel.example.com' },
		projectId: '1',
		sessionSecureId: 'test-session',
		environment: 'test',
		...options,
	})
	const recordGauge = vi
		.spyOn(observe, 'recordGauge')
		.mockImplementation(() => {})
	const recordErrorMessage = vi
		.spyOn(observe as any, '_recordErrorMessage')
		.mockImplementation(() => {})
	;(observe as any).setupListeners()
	return { observe, recordGauge, recordErrorMessage }
}

const reportingCallback = () =>
	vi.mocked(ReportingObserverListener).mock.calls[0][0]

const interventionReport = {
	kind: 'error',
	message: 'Blocked a frame',
	attributes: {},
} as unknown as Parameters<ReturnType<typeof reportingCallback>>[0]

describe('ObserveSDK automatic recording switches', () => {
	beforeEach(() => {
		vi.clearAllMocks()
	})

	it('installs the error and every metric listener by default', () => {
		const { recordGauge } = setUp()

		expect(ErrorListener).toHaveBeenCalledTimes(1)
		for (const [name, listener] of Object.entries(metricListeners)) {
			expect(listener, name).toHaveBeenCalledTimes(1)
		}
		expect(recordGauge).toHaveBeenCalledWith(
			expect.objectContaining({ value: 8 }),
		)
		expect(ConsoleListener).toHaveBeenCalledTimes(1)
		expect(vi.mocked(ConsoleListener).mock.calls[0][1]).toMatchObject({
			recordUncaughtErrors: true,
		})
	})

	it('records no automatic metrics when enableMetricsRecording is false', () => {
		const { recordGauge } = setUp({
			enableMetricsRecording: false,
			enablePerformanceRecording: true,
			enableLongtaskRecording: true,
		})

		for (const [name, listener] of Object.entries(metricListeners)) {
			expect(listener, name).not.toHaveBeenCalled()
		}
		expect(getPerformanceMethods).not.toHaveBeenCalled()
		expect(recordGauge).not.toHaveBeenCalled()
		expect(ErrorListener).toHaveBeenCalledTimes(1)
	})

	it('captures no uncaught errors when enableErrorRecording is false', () => {
		setUp({ enableErrorRecording: false })

		expect(ErrorListener).not.toHaveBeenCalled()
		expect(vi.mocked(ConsoleListener).mock.calls[0][1]).toMatchObject({
			recordUncaughtErrors: false,
		})
		expect(WebVitalsListener).toHaveBeenCalledTimes(1)
	})

	it('records Reporting API error reports only while error recording is on', () => {
		const on = setUp()
		reportingCallback()(interventionReport)
		expect(on.recordErrorMessage).toHaveBeenCalledTimes(1)

		vi.clearAllMocks()
		const off = setUp({ enableErrorRecording: false })
		reportingCallback()(interventionReport)
		expect(off.recordErrorMessage).not.toHaveBeenCalled()
	})

	it('keeps reportConsoleErrors from creating errors when error recording is off', () => {
		const { observe, recordErrorMessage } = setUp({
			reportConsoleErrors: true,
			enableErrorRecording: false,
		})

		;(observe as any)._recordLog('boom', 'error', {})

		expect(recordErrorMessage).not.toHaveBeenCalled()
	})

	it('still records errors passed to recordError when error recording is off', () => {
		const { observe, recordErrorMessage } = setUp({
			enableErrorRecording: false,
		})

		observe.recordError(new Error('handled'))

		expect(recordErrorMessage).toHaveBeenCalledTimes(1)
	})
})
