import * as api from '@opentelemetry/api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flush, setupBrowserTracing, shutdown } from './index'
import type { ExportSampler } from './sampling/ExportSampler'

const sampler = {
	shouldSample: () => ({ sample: true }),
	isSamplingEnabled: () => false,
} as unknown as ExportSampler

describe('otel flush', () => {
	beforeEach(() => {
		api.trace.disable()
		api.context.disable()
		api.propagation.disable()
	})

	afterEach(async () => {
		await shutdown()
		vi.restoreAllMocks()
	})

	it('resolves once the tracer and meter providers finish exporting', async () => {
		const providers = setupBrowserTracing(
			{
				projectId: 'p',
				sessionSecureId: 's',
				otlpEndpoint: 'https://otel.invalid',
				backendUrl: 'https://pub.invalid',
			},
			sampler,
		)
		let finishTraces!: () => void
		const traces = vi
			.spyOn(providers!.tracerProvider!, 'forceFlush')
			.mockReturnValue(
				new Promise<void>((resolve) => {
					finishTraces = resolve
				}),
			)
		const metrics = vi
			.spyOn(providers!.meterProvider!, 'forceFlush')
			.mockResolvedValue(undefined)

		let flushed = false
		const flushing = flush().then(() => {
			flushed = true
		})
		await Promise.resolve()
		expect(traces).toHaveBeenCalledTimes(1)
		expect(metrics).toHaveBeenCalledTimes(1)
		expect(flushed).toBe(false)

		finishTraces()
		await flushing
		expect(flushed).toBe(true)
	})

	it('resolves instead of rejecting when the exports fail', async () => {
		const providers = setupBrowserTracing(
			{
				projectId: 'p',
				sessionSecureId: 's',
				otlpEndpoint: 'https://otel.invalid',
				backendUrl: 'https://pub.invalid',
			},
			sampler,
		)
		vi.spyOn(providers!.tracerProvider!, 'forceFlush').mockRejectedValue([
			new Error('Timeout'),
		])
		const metrics = vi
			.spyOn(providers!.meterProvider!, 'forceFlush')
			.mockRejectedValue(new Error('metrics export failed'))

		await expect(flush()).resolves.toBeUndefined()
		expect(metrics).toHaveBeenCalledTimes(1)
	})

	it('resolves when tracing was never set up', async () => {
		await expect(flush()).resolves.toBeUndefined()
	})
})
