import { describe, expect, it } from 'vitest'
import { ObservabilityLogLevel } from '../api/ObservabilityOptions'
import { toWebObserveOptions } from './webOptions'

describe('toWebObserveOptions', () => {
	it('keeps the browser defaults when no level or metrics switch is set', () => {
		const web = toWebObserveOptions({})
		expect(web).not.toHaveProperty('consoleMethodsToRecord')
		expect(web).not.toHaveProperty('disableConsoleRecording')
		expect(web).not.toHaveProperty('enableMetricsRecording')
		expect(web).not.toHaveProperty('enableErrorRecording')
	})

	it('records only console methods at or above logsApiLevel', () => {
		const web = toWebObserveOptions({
			logsApiLevel: ObservabilityLogLevel.warn,
		})
		expect(web.consoleMethodsToRecord).toEqual(['assert', 'error', 'warn'])
	})

	it('turns console recording off when logs are off', () => {
		expect(
			toWebObserveOptions({ logsApiLevel: ObservabilityLogLevel.none })
				.disableConsoleRecording,
		).toBe(true)
		expect(
			toWebObserveOptions({ disableLogs: true }).disableConsoleRecording,
		).toBe(true)
	})

	it('turns every automatic browser metric off when metrics are off', () => {
		expect(
			toWebObserveOptions({ metricsEnabled: false })
				.enableMetricsRecording,
		).toBe(false)
		expect(
			toWebObserveOptions({ disableMetrics: true })
				.enableMetricsRecording,
		).toBe(false)
	})

	it('turns automatic error capture off when errors are off', () => {
		expect(
			toWebObserveOptions({ traces: { includeErrors: false } })
				.enableErrorRecording,
		).toBe(false)
		expect(
			toWebObserveOptions({ disableErrorTracking: true })
				.enableErrorRecording,
		).toBe(false)
	})
})
