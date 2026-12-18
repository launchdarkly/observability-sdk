import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
	type MockInstance,
} from 'vitest'
import { ExportResultCode } from '@opentelemetry/core'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http'
import {
	AggregationTemporality,
	DataPointType,
	MeterProvider,
	type MetricData,
	PeriodicExportingMetricReader,
	type ResourceMetrics,
} from '@opentelemetry/sdk-metrics'
import { AggregationTemporalityPreference } from '@opentelemetry/exporter-metrics-otlp-http'
import type { ReadableSpan } from '@opentelemetry/sdk-trace-web'
import {
	BrowserExitTransport,
	OTLPMetricExporterBrowser,
	OTLPTraceExporterBrowserWithXhrRetry,
} from './exporter'
import { CustomBatchSpanProcessor, registerFlushOnUnload } from './index'
import type { ExportSampler } from './sampling/ExportSampler'

const TRACES_URL = 'https://pub.test.invalid/v1/traces'
const METRICS_URL = 'https://pub.test.invalid/v1/metrics'
const resource = { attributes: { 'service.name': 'test' } }
const scope = { name: 'test', version: '0.0.0' }

const span = (name: string, id: number, payload = 0) =>
	({
		name,
		kind: 0,
		spanContext: () => ({
			traceId: '0af7651916cd43dd' + '8448eb211c80319c',
			spanId: id.toString(16).padStart(16, '0'),
			traceFlags: 1,
		}),
		startTime: [1, 0],
		endTime: [1, 0],
		status: { code: 0 },
		attributes: payload ? { payload: '界'.repeat(payload) } : {},
		links: [],
		events: [],
		duration: [0, 0],
		ended: true,
		resource,
		instrumentationLibrary: scope,
		droppedAttributesCount: 0,
		droppedEventsCount: 0,
		droppedLinksCount: 0,
	}) as unknown as ReadableSpan

const setVisibility = (state: 'visible' | 'hidden') => {
	Object.defineProperty(document, 'visibilityState', {
		configurable: true,
		get: () => state,
	})
	document.dispatchEvent(new Event('visibilitychange'))
}

const readJson = (blob: Blob) =>
	new Promise<any>((resolve) => {
		const reader = new FileReader()
		reader.onload = () => resolve(JSON.parse(String(reader.result)))
		reader.readAsText(blob)
	})

describe('exit retention across a hide that the document survives', () => {
	let fetchSpy: MockInstance
	let xhrSpans: MockInstance
	let cleanup = () => {}

	beforeEach(() => {
		vi.useFakeTimers({
			toFake: ['setTimeout', 'clearTimeout', 'performance'],
		})
		fetchSpy = vi
			.spyOn(globalThis, 'fetch')
			.mockImplementation(async () => new Response('OK'))
		xhrSpans = vi
			.spyOn(OTLPTraceExporter.prototype, 'export')
			.mockImplementation((_, done) =>
				done({ code: ExportResultCode.SUCCESS }),
			)
		setVisibility('visible')
	})

	afterEach(() => {
		cleanup()
		vi.useRealTimers()
		vi.restoreAllMocks()
	})

	const keepaliveSpanNames = async () =>
		Promise.all(
			fetchSpy.mock.calls.map(async ([, init]) =>
				(await readJson(init.body)).resourceSpans.flatMap((r: any) =>
					r.scopeSpans.flatMap((s: any) =>
						s.spans.map((x: any) => x.name),
					),
				),
			),
		)

	it('keeps never-dispatched spans, once, in order, with their sample decision', async () => {
		const shouldSample = vi.fn(() => ({
			sample: true,
			attributes: { 'sampling.ratio': 2 },
		}))
		const sampler: ExportSampler = {
			isSamplingEnabled: () => true,
			shouldSample,
			setConfig: () => {},
		}
		const transport = new BrowserExitTransport()
		const exporter = new OTLPTraceExporterBrowserWithXhrRetry(
			{ url: TRACES_URL },
			sampler,
			transport,
		)
		const metricExporter = new OTLPMetricExporterBrowser(
			{ url: METRICS_URL },
			transport,
		)
		const processor = new CustomBatchSpanProcessor(exporter)
		cleanup = registerFlushOnUnload(
			exporter,
			metricExporter,
			processor,
			() => ({
				tracerProvider: { forceFlush: () => processor.forceFlush() },
			}),
			() => transport.reset(),
		)

		// About 30 KiB each: the 46 KiB trace allowance holds only one.
		processor.onEnd(span('small-1', 1))
		processor.onEnd(span('large-1', 2, 10_000))
		processor.onEnd(span('large-2', 3, 10_000))
		processor.onEnd(span('small-2', 4))

		setVisibility('hidden')
		processor.onEnd(span('while-hidden', 5))
		window.dispatchEvent(new Event('pagehide'))
		await vi.advanceTimersByTimeAsync(0)

		expect(await keepaliveSpanNames()).toEqual([
			['small-1', 'large-1', 'small-2'],
			['while-hidden'],
		])
		expect(xhrSpans).not.toHaveBeenCalled()

		window.dispatchEvent(new Event('pageshow'))
		setVisibility('visible')
		await vi.advanceTimersByTimeAsync(5000)

		expect(xhrSpans).toHaveBeenCalledTimes(1)
		const [retained] = xhrSpans.mock.calls[0] as [ReadableSpan[]]
		expect(retained.map(({ name }) => name)).toEqual(['large-2'])
		// The clone made by the original sample decision, not a resample.
		expect(retained[0].attributes['sampling.ratio']).toBe(2)
		expect(shouldSample).toHaveBeenCalledTimes(5)
		expect(fetchSpy).toHaveBeenCalledTimes(2)
	})

	it('does not keep spans whose keepalive request started, even if it rejected', () => {
		const exporter = new OTLPTraceExporterBrowserWithXhrRetry(
			{ url: TRACES_URL },
			{
				isSamplingEnabled: () => false,
				shouldSample: () => ({ sample: true }),
				setConfig: () => {},
			},
		)
		fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'))
		expect(exporter.exportExit([span('ambiguous', 1)], () => {})).toEqual(
			[],
		)
		fetchSpy.mockImplementationOnce(() => {
			throw new TypeError('fetch unavailable')
		})
		const unsent = exporter.exportExit([span('not-started', 2)], () => {})
		expect(unsent.map(({ name }) => name)).toEqual(['not-started'])
	})

	it('drops kept spans at shutdown while hidden instead of reordering it', async () => {
		const exporter = new OTLPTraceExporterBrowserWithXhrRetry(
			{ url: TRACES_URL },
			{
				isSamplingEnabled: () => false,
				shouldSample: () => ({ sample: true }),
				setConfig: () => {},
			},
		)
		const shutdown = vi.spyOn(exporter, 'shutdown')
		const processor = new CustomBatchSpanProcessor(exporter)
		processor.onEnd(span('large-1', 1, 10_000))
		processor.onEnd(span('large-2', 2, 10_000))
		exporter.setUnloading(true)
		processor.setSkipPendingOnFlush(true)
		await processor.shutdown()
		expect(await keepaliveSpanNames()).toEqual([['large-1']])
		expect(shutdown).toHaveBeenCalledTimes(1)
		processor.setSkipPendingOnFlush(false)
		await vi.advanceTimersByTimeAsync(10_000)
		expect(xhrSpans).not.toHaveBeenCalled()
	})
})

describe('metric exit retention', () => {
	let fetchSpy: MockInstance
	let xhrMetrics: MockInstance

	const metric = (
		name: string,
		temporality: AggregationTemporality,
		description = '',
	) =>
		({
			descriptor: { name, description, unit: '', valueType: 1 },
			dataPointType: DataPointType.SUM,
			aggregationTemporality: temporality,
			isMonotonic: true,
			dataPoints: [
				{
					attributes: {},
					startTime: [1, 0],
					endTime: [2, 0],
					value: 1,
				},
			],
		}) as unknown as MetricData
	const collection = (...metrics: MetricData[]) =>
		({
			resource,
			scopeMetrics: [{ scope, metrics }],
		}) as unknown as ResourceMetrics
	const names = (items: ResourceMetrics) =>
		items.scopeMetrics.flatMap((s) =>
			s.metrics.map((m) => m.descriptor.name),
		)

	beforeEach(() => {
		fetchSpy = vi
			.spyOn(globalThis, 'fetch')
			.mockImplementation(async () => new Response('OK'))
		xhrMetrics = vi
			.spyOn(OTLPMetricExporter.prototype, 'export')
			.mockImplementation((_, done) =>
				done({ code: ExportResultCode.SUCCESS }),
			)
	})

	afterEach(() => {
		vi.restoreAllMocks()
	})

	it('exports skipped delta collections separately after the page is visible again', async () => {
		const exporter = new OTLPMetricExporterBrowser({ url: METRICS_URL })
		const big = 'x'.repeat(60 * 1024)
		exporter.setUnloading(true)
		exporter.export(
			collection(
				metric('large-delta', AggregationTemporality.DELTA, big),
				metric('small-delta', AggregationTemporality.DELTA),
				metric(
					'large-cumulative',
					AggregationTemporality.CUMULATIVE,
					big,
				),
			),
			() => {},
		)
		expect(fetchSpy).toHaveBeenCalledTimes(1)
		const sent = await readJson(fetchSpy.mock.calls[0][1].body)
		expect(
			sent.resourceMetrics[0].scopeMetrics[0].metrics.map(
				(m: any) => m.name,
			),
		).toEqual(['small-delta'])

		exporter.setUnloading(false)
		// Sent on restore: an idle page may never produce another collection.
		expect(
			xhrMetrics.mock.calls.map(([items]) => names(items as any)),
		).toEqual([['large-delta']])
		exporter.setUnloading(false)
		exporter.export(
			collection(metric('next', AggregationTemporality.DELTA)),
			() => {},
		)
		expect(
			xhrMetrics.mock.calls.map(([items]) => names(items as any)),
		).toEqual([['large-delta'], ['next']])
	})

	it('offers retained collections to a later exit before the new one', async () => {
		const exporter = new OTLPMetricExporterBrowser({ url: METRICS_URL })
		const transport = (exporter as any)
			.exitTransport as BrowserExitTransport
		exporter.setUnloading(true)
		// Trace traffic already used the allowance for this hidden period.
		const envelope = (name: string) =>
			`{"resourceSpans":[{"scopeSpans":[{"spans":[{"name":"${name}"}]}]}]}`
		transport.send(
			TRACES_URL,
			new TextEncoder().encode(
				envelope('x'.repeat(46 * 1024 - envelope('').length)),
			),
			'spans',
			() => {},
		)
		exporter.export(
			collection(
				metric('first', AggregationTemporality.DELTA, 'd'.repeat(3000)),
			),
			() => {},
		)
		expect(fetchSpy).toHaveBeenCalledTimes(1)
		// A later hidden period, after the earlier keepalive settled.
		await new Promise((resolve) => setTimeout(resolve, 0))
		transport.reset()
		exporter.export(
			collection(metric('second', AggregationTemporality.DELTA)),
			() => {},
		)
		const bodies = await Promise.all(
			fetchSpy.mock.calls
				.slice(1)
				.map(async ([, init]) =>
					(
						await readJson(init.body)
					).resourceMetrics[0].scopeMetrics[0].metrics.map(
						(m: any) => m.name,
					),
				),
		)
		expect(bodies).toEqual([['first'], ['second']])
		expect(xhrMetrics).not.toHaveBeenCalled()
	})

	it('bounds the collections it keeps', () => {
		const exporter = new OTLPMetricExporterBrowser({ url: METRICS_URL })
		exporter.setUnloading(true)
		for (let i = 0; i < 6; i++) {
			exporter.export(
				collection(
					metric(
						`delta-${i}`,
						AggregationTemporality.DELTA,
						'x'.repeat(60 * 1024),
					),
				),
				() => {},
			)
		}
		expect(fetchSpy).not.toHaveBeenCalled()
		exporter.setUnloading(false)
		expect(
			xhrMetrics.mock.calls.map(([items]) => names(items as any)),
		).toEqual([['delta-2'], ['delta-3'], ['delta-4'], ['delta-5']])
	})
})

describe('metric collection per exit signal', () => {
	afterEach(() => {
		vi.restoreAllMocks()
	})

	it('sends deltas recorded after hide at pagehide while the hide request is pending, without repeating them', async () => {
		let settleHide!: (response: Response) => void
		const fetchSpy = vi
			.spyOn(globalThis, 'fetch')
			.mockImplementationOnce(
				() =>
					new Promise<Response>((resolve) => (settleHide = resolve)),
			)
			.mockImplementation(async () => new Response('OK'))
		const transport = new BrowserExitTransport()
		const exporter = new OTLPMetricExporterBrowser(
			{
				url: METRICS_URL,
				temporalityPreference: AggregationTemporalityPreference.DELTA,
			},
			transport,
		)
		const meterProvider = new MeterProvider({
			readers: [
				new PeriodicExportingMetricReader({
					exporter,
					exportIntervalMillis: 600_000,
				}),
			],
		})
		const counter = meterProvider.getMeter('fixture').createCounter('hits')
		const cleanup = registerFlushOnUnload(
			{ setUnloading: () => {} },
			exporter,
			{ setSkipPendingOnFlush: () => {} },
			() => ({ meterProvider }),
			() => transport.reset(),
		)
		try {
			counter.add(2)
			setVisibility('hidden')
			await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1))
			counter.add(5)
			window.dispatchEvent(new Event('pagehide'))
			await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2))
			settleHide(new Response('OK'))
			const totals = await Promise.all(
				fetchSpy.mock.calls.map(async ([, init]) =>
					(
						await readJson((init as RequestInit).body as Blob)
					).resourceMetrics[0].scopeMetrics[0].metrics[0].sum.dataPoints.map(
						(p: any) => Number(p.asDouble ?? p.asInt),
					),
				),
			)
			expect(totals).toEqual([[2], [5]])
		} finally {
			cleanup()
			setVisibility('visible')
			await meterProvider.shutdown().catch(() => {})
		}
	})
})

describe('a tab that stays hidden', () => {
	let fetchSpy: MockInstance

	beforeEach(() => {
		vi.useFakeTimers({
			toFake: [
				'setTimeout',
				'clearTimeout',
				'setInterval',
				'clearInterval',
				'performance',
			],
		})
		fetchSpy = vi
			.spyOn(globalThis, 'fetch')
			.mockImplementation(async () => new Response('OK'))
	})

	afterEach(() => {
		vi.useRealTimers()
		vi.restoreAllMocks()
	})

	const keepaliveSpanNames = () =>
		Promise.all(
			fetchSpy.mock.calls.map(async ([, init]) =>
				(await readJson(init.body)).resourceSpans.flatMap((r: any) =>
					r.scopeSpans.flatMap((s: any) =>
						s.spans.map((x: any) => x.name),
					),
				),
			),
		)

	it('keeps recording and exporting spans at the sparse cadence, in order, without a retry loop', async () => {
		const exporter = new OTLPTraceExporterBrowserWithXhrRetry(
			{ url: TRACES_URL },
			{
				isSamplingEnabled: () => false,
				shouldSample: () => ({ sample: true }),
				setConfig: () => {},
			},
		)
		const xhr = vi.spyOn(OTLPTraceExporter.prototype, 'export')
		const processor = new CustomBatchSpanProcessor(exporter, {
			scheduledDelayMillis: 5000,
		})
		exporter.setUnloading(true)
		processor.setSkipPendingOnFlush(true)
		await processor.forceFlush()

		// About 30 KiB each, so one fits per allowance.
		processor.onEnd(span('first', 1, 10_000))
		processor.onEnd(span('second', 2, 10_000))
		processor.onEnd(span('third', 3, 10_000))
		await vi.advanceTimersByTimeAsync(4999)
		expect(fetchSpy).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(1)
		expect(fetchSpy).toHaveBeenCalledTimes(1)
		// The allowance frees once the request settles, on the next cadence.
		await vi.advanceTimersByTimeAsync(4999)
		expect(fetchSpy).toHaveBeenCalledTimes(1)
		await vi.advanceTimersByTimeAsync(10_001)
		processor.onEnd(span('later', 4))
		await vi.advanceTimersByTimeAsync(60_000)

		expect(await keepaliveSpanNames()).toEqual([
			['first'],
			['second'],
			['third'],
			['later'],
		])
		expect(xhr).not.toHaveBeenCalled()
	})

	it('frees the shared allowance once its keepalive requests settle', async () => {
		const transport = new BrowserExitTransport()
		const body = (name: string) =>
			new TextEncoder().encode(
				JSON.stringify({
					resourceSpans: [{ scopeSpans: [{ spans: [{ name }] }] }],
				}),
			)
		const large = 'x'.repeat(40 * 1024)
		let settle!: (response: Response) => void
		fetchSpy.mockImplementationOnce(
			() => new Promise<Response>((resolve) => (settle = resolve)),
		)
		expect(
			transport.send(TRACES_URL, body(large), 'spans', () => {}),
		).toEqual([])
		// Still in flight: no room for a second large body.
		expect(
			transport.send(TRACES_URL, body(large + 'y'), 'spans', () => {}),
		).toBe('all')
		settle(new Response('OK'))
		await vi.advanceTimersByTimeAsync(0)
		expect(
			transport.send(TRACES_URL, body(large + 'z'), 'spans', () => {}),
		).toEqual([])
		expect(fetchSpy).toHaveBeenCalledTimes(2)
	})

	it('holds the allowance until the keepalive response body is done', async () => {
		const transport = new BrowserExitTransport()
		const body = (name: string) =>
			new TextEncoder().encode(
				JSON.stringify({
					resourceSpans: [{ scopeSpans: [{ spans: [{ name }] }] }],
				}),
			)
		const large = 'x'.repeat(40 * 1024)
		let finish!: () => void
		fetchSpy.mockImplementationOnce(async () => {
			const stream = new ReadableStream({
				start(controller) {
					finish = () => controller.close()
				},
			})
			return new Response(stream)
		})
		expect(
			transport.send(TRACES_URL, body(large), 'spans', () => {}),
		).toEqual([])
		// Headers have arrived, but the response body is still open.
		await vi.advanceTimersByTimeAsync(0)
		expect(
			transport.send(TRACES_URL, body(large + 'y'), 'spans', () => {}),
		).toBe('all')
		finish()
		await vi.advanceTimersByTimeAsync(0)
		expect(
			transport.send(TRACES_URL, body(large + 'z'), 'spans', () => {}),
		).toEqual([])
	})

	it('keeps exporting delta metrics while hidden instead of stashing them', async () => {
		const exporter = new OTLPMetricExporterBrowser({
			url: METRICS_URL,
			temporalityPreference: AggregationTemporalityPreference.DELTA,
		})
		const meterProvider = new MeterProvider({
			readers: [
				new PeriodicExportingMetricReader({
					exporter,
					exportIntervalMillis: 30_000,
				}),
			],
		})
		const counter = meterProvider.getMeter('fixture').createCounter('hits')
		exporter.setUnloading(true)
		try {
			for (let minute = 1; minute <= 10; minute++) {
				counter.add(minute, { pad: 'p'.repeat(20_000) })
				await vi.advanceTimersByTimeAsync(30_000)
			}
			const totals = await Promise.all(
				fetchSpy.mock.calls.map(async ([, init]) =>
					(
						await readJson(init.body)
					).resourceMetrics[0].scopeMetrics[0].metrics[0].sum.dataPoints.map(
						(p: any) => Number(p.asDouble ?? p.asInt),
					),
				),
			)
			expect(totals.flat()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
		} finally {
			exporter.setUnloading(false)
			await meterProvider.shutdown().catch(() => {})
		}
	})
})
