import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// FetchInstrumentation.enable() is a no-op under Node (which vitest reports),
// so capture the config the SDK hands each instrumentation and drive its
// applyCustomAttributesOnSpan callback directly.
const captured = vi.hoisted(() => ({
	fetch: undefined as any,
	xhr: undefined as any,
}))

vi.mock('@opentelemetry/instrumentation-fetch', () => ({
	FetchInstrumentation: class {
		constructor(config: unknown) {
			captured.fetch = config
		}
		setTracerProvider() {}
		setMeterProvider() {}
		setConfig() {}
		getConfig() {
			return { enabled: false }
		}
		enable() {}
		disable() {}
	},
}))
vi.mock('@opentelemetry/instrumentation-xml-http-request', () => ({
	XMLHttpRequestInstrumentation: class {
		constructor(config: unknown) {
			captured.xhr = config
		}
		setTracerProvider() {}
		setMeterProvider() {}
		setConfig() {}
		getConfig() {
			return { enabled: false }
		}
		enable() {}
		disable() {}
	},
}))

import { setupBrowserTracing, shutdown } from './index'
import type { ExportSampler } from './sampling/ExportSampler'
import type { HttpSpanRequest } from '../types/client'
import type { RequestResponsePair } from '../listeners/network-listener/utils/models'

const sampler = {
	shouldSample: () => ({ sample: true }),
	isSamplingEnabled: () => false,
} as unknown as ExportSampler

const ROUTE = '/api/v2/projects/{projectKey}'

const makeSpan = (url: string, method: string) => {
	const span: any = {
		name: `HTTP ${method}`,
		attributes: { 'http.url': url, 'http.method': method },
		updateName(name: string) {
			span.name = name
			return span
		},
		setAttributes(attrs: Record<string, unknown>) {
			Object.assign(span.attributes, attrs)
			return span
		},
	}
	return span
}

describe('onHttpRequestSpan wiring', () => {
	const calls: HttpSpanRequest[] = []

	beforeEach(() => {
		calls.length = 0
		captured.fetch = captured.xhr = undefined
		setupBrowserTracing(
			{
				projectId: 'p',
				sessionSecureId: 's',
				otlpEndpoint: 'https://otel.invalid',
				backendUrl: 'https://pub.invalid',
				networkRecordingOptions: { enabled: true },
				onHttpRequestSpan: (span, request) => {
					calls.push(request)
					span.updateName(`${request.method} ${ROUTE}`)
					span.setAttributes({
						'http.route': ROUTE,
						'url.template': ROUTE,
						'launchdarkly.operation.name': ROUTE,
					})
				},
			},
			sampler,
		)
	})

	afterEach(async () => {
		await shutdown()
	})

	it('templates the auto fetch span and keeps the concrete url', () => {
		const url = 'https://app.example.com/api/v2/projects/default'
		const span = makeSpan(url, 'GET')
		captured.fetch.applyCustomAttributesOnSpan(
			span,
			{ method: 'GET' },
			new Response('{}', { status: 200 }),
		)
		expect(calls).toEqual([{ type: 'fetch', method: 'GET', url }])
		expect(span.name).toBe(`GET ${ROUTE}`)
		expect(span.attributes).toMatchObject({
			'http.route': ROUTE,
			'url.template': ROUTE,
			'launchdarkly.operation.name': ROUTE,
			'http.url': url,
		})
	})

	it('still templates fetch spans that failed', () => {
		const span = makeSpan(
			'https://app.example.com/api/v2/projects/x',
			'GET',
		)
		captured.fetch.applyCustomAttributesOnSpan(
			span,
			{ method: 'GET' },
			{ status: 0, message: 'Failed to fetch' },
		)
		expect(span.name).toBe(`GET ${ROUTE}`)
	})

	it('templates the auto xhr span', () => {
		const url = 'https://app.example.com/api/v2/projects/default'
		const span = makeSpan(url, 'GET')
		captured.xhr.applyCustomAttributesOnSpan(span, {
			_method: 'GET',
			_url: url,
			responseType: '',
			getAllResponseHeaders: () => '',
		})
		expect(calls).toEqual([{ type: 'xhr', method: 'GET', url }])
		expect(span.name).toBe(`GET ${ROUTE}`)
	})
})

describe('request-response URL sanitization order', () => {
	afterEach(async () => {
		await shutdown()
	})

	it('lets request-response filters match the built-in sanitized URL', () => {
		captured.fetch = captured.xhr = undefined
		const rawUrl = 'https://app.example.com/projects/private-path'
		const requestResponseSanitizer = vi.fn((pair: RequestResponsePair) =>
			pair.request.url.includes('/private-path') ? null : pair,
		)
		setupBrowserTracing(
			{
				projectId: 'p',
				sessionSecureId: 's',
				otlpEndpoint: 'https://otel.invalid',
				backendUrl: 'https://pub.invalid',
				sanitizeUrl: (url) => url.replace('/private-path', '/REDACTED'),
				networkRecordingOptions: {
					enabled: true,
					requestResponseSanitizer,
				},
			},
			sampler,
		)

		const span = makeSpan(rawUrl, 'GET')
		captured.fetch.applyCustomAttributesOnSpan(
			span,
			{ method: 'GET' },
			new Response('{}', { status: 200 }),
		)

		expect(requestResponseSanitizer).toHaveBeenCalledOnce()
		expect(requestResponseSanitizer.mock.calls[0][0].request.url).toBe(
			rawUrl,
		)
		expect(span.attributes['highlight.record']).toBe(false)
	})
})

describe('default http span names', () => {
	const setup = (extra: Record<string, unknown>) => {
		captured.fetch = captured.xhr = undefined
		setupBrowserTracing(
			{
				projectId: 'p',
				sessionSecureId: 's',
				otlpEndpoint: 'https://otel.invalid',
				backendUrl: 'https://pub.invalid',
				networkRecordingOptions: { enabled: true },
				...extra,
			},
			sampler,
		)
	}

	afterEach(async () => {
		await shutdown()
	})

	it('names fetch spans METHOD /path by default', () => {
		setup({})
		const span = makeSpan(
			'https://app.example.com/api/v2/product/123?q=secret',
			'GET',
		)
		captured.fetch.applyCustomAttributesOnSpan(
			span,
			{ method: 'GET' },
			new Response('{}', { status: 200 }),
		)
		expect(span.name).toBe('GET /api/v2/product/{id}')
	})

	it('names xhr spans METHOD /path by default', () => {
		setup({})
		const url = 'https://app.example.com/api/v2/guest/checkOut_Guest'
		const span = makeSpan(url, 'POST')
		span.name = 'POST'
		captured.xhr.applyCustomAttributesOnSpan(span, {
			_method: 'POST',
			_url: url,
			responseType: '',
			getAllResponseHeaders: () => '',
		})
		expect(span.name).toBe('POST /api/v2/guest/checkOut_Guest')
	})

	it('lets onHttpRequestSpan override the default name', () => {
		setup({ onHttpRequestSpan: (span: any) => span.updateName('custom') })
		const span = makeSpan('https://app.example.com/a/1', 'GET')
		captured.fetch.applyCustomAttributesOnSpan(
			span,
			{ method: 'GET' },
			new Response('{}', { status: 200 }),
		)
		expect(span.name).toBe('custom')
	})

	it('keeps the original name when httpSpanNameIncludesPath is false', () => {
		setup({ httpSpanNameIncludesPath: false })
		const span = makeSpan('https://app.example.com/a/1', 'GET')
		captured.fetch.applyCustomAttributesOnSpan(
			span,
			{ method: 'GET' },
			new Response('{}', { status: 200 }),
		)
		expect(span.name).toBe('HTTP GET')
	})
})
