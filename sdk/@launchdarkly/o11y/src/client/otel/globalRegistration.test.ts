import * as api from '@opentelemetry/api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setupBrowserTracing, shutdown } from './index'
import type { ExportSampler } from './sampling/ExportSampler'

const sampler = {
	shouldSample: () => ({ sample: true }),
	isSamplingEnabled: () => false,
} as unknown as ExportSampler

describe('setupBrowserTracing global registration', () => {
	beforeEach(() => {
		api.trace.disable()
		api.context.disable()
		api.propagation.disable()
	})

	afterEach(async () => {
		await shutdown()
		vi.restoreAllMocks()
	})

	it('registers each OpenTelemetry global once, and each registration is accepted', () => {
		const setTracer = vi.spyOn(api.trace, 'setGlobalTracerProvider')
		const setContext = vi.spyOn(api.context, 'setGlobalContextManager')
		const setPropagator = vi.spyOn(api.propagation, 'setGlobalPropagator')

		setupBrowserTracing(
			{
				projectId: 'p',
				sessionSecureId: 's',
				otlpEndpoint: 'https://otel.invalid',
				backendUrl: 'https://pub.invalid',
			},
			sampler,
		)

		for (const spy of [setTracer, setContext, setPropagator]) {
			expect(spy).toHaveBeenCalledTimes(1)
			expect(spy).toHaveReturnedWith(true)
		}
	})
})
