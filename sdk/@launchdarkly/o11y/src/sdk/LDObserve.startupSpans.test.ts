import {
	context,
	ROOT_CONTEXT,
	SpanStatusCode,
	trace,
	TraceFlags,
	type Span,
} from '@opentelemetry/api'
import * as api from '@opentelemetry/api'
import { ExportResultCode } from '@opentelemetry/core'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import {
	RandomIdGenerator,
	type ReadableSpan,
	WebTracerProvider,
} from '@opentelemetry/sdk-trace-web'
import { GraphQLError } from 'graphql'
import { ClientError, GraphQLClient } from 'graphql-request'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Observe } from '../plugins/observe'
import type { ObserveOptions } from '../client/types/observe'
import { PublicGraphError } from '../client/graph/generated/schemas'
import { CONTEXT_SCOPE_CONTEXT_KEYS_ATTR } from '../integrations/launchdarkly'
import { LDObserve } from './LDObserve'

const exported: ReadableSpan[] = []

function configure(options?: ObserveOptions, project = 'synthetic-project') {
	const plugin = new Observe({
		manualStart: true,
		recordSpansBeforeStart: true,
		disableConsoleRecording: true,
		enableLongtaskRecording: false,
		enableReportingObserver: false,
		enablePerformanceRecording: false,
		backendUrl: 'https://api.example.test',
		otel: {
			otlpEndpoint: 'https://otel.example.test',
			instrumentations: {
				'@opentelemetry/instrumentation-document-load': false,
				'@opentelemetry/instrumentation-fetch': false,
				'@opentelemetry/instrumentation-xml-http-request': false,
				'@opentelemetry/instrumentation-user-interaction': false,
			},
		},
		...options,
	})
	plugin.getHooks!({
		clientSideId: project,
		sdk: { name: 'synthetic', version: '1' },
	})
	return plugin
}

const samplingResponse = {
	sampling: {
		spans: [{ name: { matchValue: 'sample-out' }, samplingRatio: 0 }],
	},
}
let releaseSampling: (() => void) | undefined

function holdSampling() {
	let reject!: (error: Error) => void
	const request = vi.mocked(GraphQLClient.prototype.request)
	request.mockImplementationOnce(
		() =>
			new Promise((resolve, fail) => {
				releaseSampling = () => resolve(samplingResponse)
				reject = fail
			}),
	)
	return {
		request,
		finish: () => releaseSampling?.(),
		fail: () =>
			reject(
				new ClientError(
					{
						status: 200,
						errors: [
							new GraphQLError(
								PublicGraphError.BillingQuotaExceeded,
							),
						],
					},
					{ query: 'GetSamplingConfig' },
				),
			),
	}
}

function openSpan(name: string): Span {
	return LDObserve.startManualSpan(name, (span) => span)
}

async function flush() {
	// setupBrowserTracing registers the provider through the global API
	// (api.trace.setGlobalTracerProvider) rather than
	// WebTracerProvider.prototype.register, so capture it there.
	const register = vi.mocked(api.trace.setGlobalTracerProvider)
	await (
		register.mock.calls.at(-1)?.[0] as WebTracerProvider | undefined
	)?.forceFlush()
}

describe('configured browser manual-start spans', () => {
	beforeEach(() => {
		exported.length = 0
		vi.spyOn(WebTracerProvider.prototype, 'register')
		vi.spyOn(api.trace, 'setGlobalTracerProvider')
		vi.spyOn(OTLPTraceExporter.prototype, 'export').mockImplementation(
			(spans, done) => {
				exported.push(...spans)
				done({ code: ExportResultCode.SUCCESS })
			},
		)
		vi.spyOn(GraphQLClient.prototype, 'request').mockResolvedValue(
			samplingResponse,
		)
	})

	afterEach(async () => {
		releaseSampling?.()
		releaseSampling = undefined
		await LDObserve.stop()
		context.disable()
		trace.disable()
		vi.useRealTimers()
		vi.restoreAllMocks()
	})

	it('keeps default mode on no-op spans even after plugin configuration', async () => {
		const beforeConfig = vi.fn((span?: Span) => span?.isRecording())
		expect(LDObserve.startSpan('before-config', beforeConfig)).toBe(false)
		configure({ recordSpansBeforeStart: undefined })
		const callback = vi.fn((span?: Span) => span?.isRecording())
		expect(LDObserve.startSpan('default', callback)).toBe(false)
		expect(callback).toHaveBeenCalledOnce()
		await LDObserve.start()
		await flush()
		expect(exported).toEqual([])
		expect(beforeConfig).toHaveBeenCalledOnce()
		expect(callback).toHaveBeenCalledOnce()
	})

	it('preserves IDs, timestamps and parents through the configured exporter', async () => {
		const sampling = holdSampling()
		const xhrOpen = XMLHttpRequest.prototype.open
		configure()
		const ids = new RandomIdGenerator()
		const remote = {
			traceId: ids.generateTraceId(),
			spanId: ids.generateSpanId(),
			traceFlags: TraceFlags.SAMPLED,
			isRemote: true,
		}
		const remoteContext = trace.setSpanContext(ROOT_CONTEXT, remote)
		const start = Date.now() - 100
		let endedId = ''
		const work = vi.fn((parent: Span) => {
			expect(parent.isRecording()).toBe(true)
			const finished = openSpan('finished')
			endedId = finished.spanContext().spanId
			finished.setAttribute('phase', 'early')
			finished.end()
			finished.end()
			return parent
		})
		const live: Span = LDObserve.startManualSpan(
			'live',
			{
				startTime: start,
				links: [{ context: remote }],
			},
			remoteContext,
			work,
		)
		const liveId = live.spanContext().spanId
		const explicit = trace.setSpan(ROOT_CONTEXT, live)
		const asyncWork = vi.fn(async (span: Span | undefined) => {
			span?.addEvent('checkpoint')
			return 'done'
		})
		await expect(
			LDObserve.startSpan('sample-out', asyncWork),
		).resolves.toBe('done')
		expect(asyncWork).toHaveBeenCalledOnce()
		expect(sampling.request).not.toHaveBeenCalled()
		expect(XMLHttpRequest.prototype.open).toBe(xhrOpen)
		expect(WebTracerProvider.prototype.register).not.toHaveBeenCalled()
		expect(exported).toEqual([])

		const started = LDObserve.start()
		await flush()
		expect(exported).toEqual([])
		sampling.finish()
		await started
		await flush()
		expect(exported.map(({ name }) => name)).toEqual(['finished'])

		const post: Span = LDObserve.startManualSpan(
			'post',
			{},
			explicit,
			(span) => span,
		)
		post.end()
		expect(live.isRecording()).toBe(true)
		const oversized = 'x'.repeat(1024)
		live.setAttribute('bounded', new Array<string>(100).fill(oversized))
		live.setStatus({ code: SpanStatusCode.OK }).addEvent('ready')
		live.end(start + 200)
		await flush()

		expect(work).toHaveBeenCalledOnce()
		expect(asyncWork).toHaveBeenCalledOnce()
		expect(live.spanContext().spanId).toBe(liveId)
		expect(exported.map(({ name }) => name)).toEqual([
			'finished',
			'post',
			'live',
		])
		const [finished, child, parent] = exported
		expect(finished.spanContext()).toMatchObject({
			spanId: endedId,
			traceId: remote.traceId,
		})
		expect(finished.parentSpanId).toBe(liveId)
		expect(finished.attributes.phase).toBe('early')
		expect(child.parentSpanId).toBe(liveId)
		expect(parent.spanContext()).toMatchObject({
			spanId: liveId,
			traceId: remote.traceId,
		})
		expect(parent.parentSpanId).toBe(remote.spanId)
		expect(parent.attributes['highlight.session_id']).toBeTruthy()
		expect(parent.resource.attributes['highlight.project_id']).toBe(
			'synthetic-project',
		)
		expect(parent.duration).toEqual([0, 200_000_000])
		expect(parent.links[0].context.spanId).toBe(remote.spanId)
		expect(parent.events.map(({ name }) => name)).toEqual(['ready'])
		expect(parent.status.code).toBe(SpanStatusCode.OK)
		expect(parent.attributes.bounded).toEqual(
			new Array<string>(4).fill('x'.repeat(256)),
		)
	})

	it('discards ended and live handles immediately when stop queues during startup', async () => {
		const sampling = holdSampling()
		configure()
		const live = openSpan('stale-live')
		openSpan('stale-ended').end()
		const started = LDObserve.start()
		const stopped = LDObserve.stop()
		expect(live.isRecording()).toBe(false)
		sampling.finish()
		await Promise.all([started, stopped])
		await LDObserve.start()
		live.end()
		openSpan('fresh').end()
		await flush()
		expect(exported.map(({ name }) => name)).toEqual(['fresh'])
	})

	it('discards pending spans when sampling configuration fails', async () => {
		const sampling = holdSampling()
		configure()
		const live = openSpan('stale-live')
		openSpan('stale-ended').end()
		const started = LDObserve.start()
		sampling.fail()
		await started
		expect(live.isRecording()).toBe(false)
		live.end()
		openSpan('fresh').end()
		await flush()
		expect(exported.map(({ name }) => name)).toEqual(['fresh'])
	})

	it('cancels old generations on identity and plugin configuration changes', async () => {
		const plugin = configure()
		const anonymous = openSpan('anonymous')
		openSpan('anonymous-ended').end()
		plugin.observe?.setLDContextKeyAttributes({ user: 'synthetic-user' })
		expect(anonymous.isRecording()).toBe(false)
		const oldProject: Span = LDObserve.startManualSpan(
			'old-project',
			{},
			trace.setSpan(ROOT_CONTEXT, anonymous),
			(span) => span,
		)
		expect(oldProject.spanContext().traceId).not.toBe(
			anonymous.spanContext().traceId,
		)
		openSpan('old-project-ended').end()
		configure({ recordSpansBeforeStart: false }, 'new-synthetic-project')
		expect(oldProject.isRecording()).toBe(false)
		expect(openSpan('opt-out').isRecording()).toBe(false)
		await LDObserve.start()
		anonymous.end()
		oldProject.end()
		openSpan('fresh').end()
		await flush()
		expect(exported.map(({ name }) => name)).toEqual(['fresh'])
		expect(exported[0].resource.attributes['highlight.project_id']).toBe(
			'new-synthetic-project',
		)
	})

	it('records spans on the existing tracer when a later SDK start gets no new pipeline', async () => {
		configure({ recordSpansBeforeStart: false })
		await LDObserve.start()
		await flush()
		exported.length = 0
		// A replacement plugin attaches a second SDK while the first SDK's
		// tracing is still installed, so setupBrowserTracing returns no
		// pipeline. Spans must still reach the existing tracer.
		configure({ recordSpansBeforeStart: false })
		await LDObserve.start()
		openSpan('second-generation').end()
		await flush()
		expect(exported.map(({ name }) => name)).toEqual(['second-generation'])
	})

	it('records spans made while a restarted start waits for sampling configuration', async () => {
		configure({ recordSpansBeforeStart: false })
		await LDObserve.start()
		await LDObserve.stop()
		const sampling = holdSampling()
		const restarted = LDObserve.start()
		openSpan('restart-window').end()
		sampling.finish()
		await restarted
		await flush()
		expect(exported.map(({ name }) => name)).toEqual(['restart-window'])
	})

	it('applies buffered identity changes before startup spans are promoted', async () => {
		configure()
		const stale = openSpan('stale-identity')
		LDObserve.setLDContextKeyAttributes({ user: 'reidentified-user' })
		// The identity change must cancel the startup generation right away,
		// before start() promotes those spans into the live pipeline.
		expect(stale.isRecording()).toBe(false)
		stale.end()
		await LDObserve.start()
		await flush()
		expect(exported.map(({ name }) => name)).toEqual([])
		openSpan('reidentified').end()
		await flush()
		expect(exported.map(({ name }) => name)).toEqual(['reidentified'])
		expect(
			exported[0].attributes[`${CONTEXT_SCOPE_CONTEXT_KEYS_ATTR}.user`],
		).toBe('reidentified-user')
	})

	it('caps admission before allocation and expires open handles', () => {
		vi.useFakeTimers()
		configure()
		const live = openSpan('live')
		for (let i = 1; i < 64; i++) openSpan('ended').end()
		const callback = vi.fn((span: Span) => span.isRecording())
		expect(LDObserve.startManualSpan('overflow', callback)).toBe(false)
		expect(callback).toHaveBeenCalledOnce()
		vi.advanceTimersByTime(60_000)
		expect(live.isRecording()).toBe(false)
		live.end()
		expect(exported).toEqual([])
	})
})
