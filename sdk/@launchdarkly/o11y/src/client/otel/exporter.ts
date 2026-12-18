import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http'
import {
	JsonMetricsSerializer,
	JsonTraceSerializer,
} from '@opentelemetry/otlp-transformer'
import {
	BACKOFF_DELAY_MS,
	BASE_DELAY_MS,
	MAX_PUBLIC_GRAPH_RETRY_ATTEMPTS,
} from '../utils/graph'
import { context } from '@opentelemetry/api'
import {
	ExportResult,
	ExportResultCode,
	suppressTracing,
} from '@opentelemetry/core'
import { ReadableSpan } from '@opentelemetry/sdk-trace-base'
import {
	AggregationTemporality,
	ResourceMetrics,
} from '@opentelemetry/sdk-metrics'
import { ExportSampler } from './sampling/ExportSampler'
import { sampleSpans } from './sampling/sampleSpans'
import { sdkLog } from '../utils/sdkLogger'

export type TraceExporterConfig = ConstructorParameters<
	typeof OTLPTraceExporter
>[0]
export type MetricExporterConfig = ConstructorParameters<
	typeof OTLPMetricExporter
>[0]

// This custom exporter is a temporary workaround for an issue we are having
// with requests stalling in the browser using the sendBeacon API. There is work
// being done to improve this by the OTEL team, but in the meantime we are using
// this custom exporter which will retry failed requests and send the data with
// an XHR request. More info:
// - https://github.com/open-telemetry/opentelemetry-js/issues/3489
// - https://github.com/open-telemetry/opentelemetry-js/blob/cf8edbed43c3e54eadcafe6fc6f39a1d03c89aa7/experimental/packages/otlp-exporter-base/src/platform/browser/OTLPExporterBrowserBase.ts#L51-L52
//
// For unload-triggered flushes (pagehide / visibilitychange: hidden) the XHR
// transport is no good because the browser cancels in-flight XHRs once the
// page starts unloading. In that path we bypass XHR and POST directly with
// `fetch(url, { keepalive: true })`, which the browser keeps alive across the
// navigation. Callers toggle this mode via `setUnloading(true)` before
// invoking forceFlush().

const EXIT_BUDGET_BYTES = 48 * 1024
const METRIC_RESERVE_BYTES = 2 * 1024
// Delta collections that did not fit an exit body, kept for the next export.
const MAX_RETAINED_METRIC_COLLECTIONS = 4

export class BrowserExitTransport {
	private spent = 0
	private traceSpent = 0
	private outstanding = 0

	reset() {
		this.spent = 0
		this.traceSpent = 0
	}

	// The callback settles the records that were dispatched. The return value
	// lists records that were never handed to fetch, so a caller may keep them
	// for a later ordinary export. Dispatched records are never listed: a
	// keepalive request can reach the collector even when its promise rejects.
	send(
		url: string,
		body: Uint8Array | undefined,
		kind: 'spans' | 'metrics',
		callback: (result: ExportResult) => void,
	): ExitUnsent {
		const available =
			EXIT_BUDGET_BYTES - Math.max(this.spent, this.outstanding)
		// Trace gets the first synchronous handoff. Hold room for the
		// asynchronous metric collection even when the trace queue is full.
		const remaining =
			kind === 'spans'
				? Math.min(
						available,
						EXIT_BUDGET_BYTES -
							METRIC_RESERVE_BYTES -
							this.traceSpent,
					)
				: available
		if (!url || !body) {
			callback({
				code: ExportResultCode.FAILED,
				error: new Error('Missing OTLP exit body or URL'),
			})
			return []
		}
		const { packed, skipped } =
			body.byteLength <= remaining
				? { packed: body, skipped: [] }
				: fitExitBody(body, kind, remaining)
		if (!packed) {
			callback({
				code: ExportResultCode.FAILED,
				error: new Error(
					'No OTLP records fit the remaining exit budget',
				),
			})
			return 'all'
		}

		const size = packed.byteLength
		let request: Promise<Response>
		try {
			request = fetch(url, {
				method: 'POST',
				body: new Blob([packed as BlobPart], {
					type: 'application/json',
				}),
				keepalive: true,
				headers: { 'Content-Type': 'application/json' },
				credentials: 'omit',
			})
		} catch (error) {
			// fetch threw before creating a request, so nothing was sent.
			callback({ code: ExportResultCode.FAILED, error: error as Error })
			return 'all'
		}
		this.spent += size
		if (kind === 'spans') {
			this.traceSpent += size
		}
		this.outstanding += size
		const complete = (result: ExportResult) => {
			this.outstanding -= size
			// The browser's keepalive quota counts in-flight bytes. A settled
			// request means the document is still running, so once nothing is
			// in flight a tab that stays hidden gets a fresh allowance.
			if (!this.outstanding) {
				this.spent = this.traceSpent = 0
			}
			callback(result)
		}
		// The keepalive quota is held until the fetch is done, including the
		// response body, so release the allowance only after reading it.
		void request.then(
			(response) => {
				const result: ExportResult = response.ok
					? { code: ExportResultCode.SUCCESS }
					: {
							code: ExportResultCode.FAILED,
							error: new Error(
								`OTLP exit HTTP ${response.status}`,
							),
						}
				return response.arrayBuffer().then(
					() => complete(result),
					() => complete(result),
				)
			},
			(error: Error) =>
				complete({ code: ExportResultCode.FAILED, error }),
		)
		return skipped
	}
}

// A record that was left out of an exit body. `path` indexes the resource,
// scope and record arrays of the OTLP JSON request.
export type ExitSkip = {
	path: readonly [number, number, number]
	record: Record<string, unknown>
}
export type ExitUnsent = 'all' | ExitSkip[]

// Pack complete records into one valid envelope. Each JSON fragment is UTF-8
// measured once, including its share of the resource and scope wrappers.
function fitExitBody(
	body: Uint8Array,
	kind: 'spans' | 'metrics',
	limit: number,
) {
	const resourceKey = kind === 'spans' ? 'resourceSpans' : 'resourceMetrics'
	const scopeKey = kind === 'spans' ? 'scopeSpans' : 'scopeMetrics'
	const prefix = `{"${resourceKey}":[`
	const none = { packed: undefined, skipped: [] as ExitSkip[] }
	if (limit <= prefix.length + 2) {
		return none
	}
	type Scope = Record<string, unknown> &
		Partial<Record<typeof kind, unknown[]>>
	type Resource = Record<string, unknown> &
		Partial<Record<typeof scopeKey, Scope[]>>
	const resources: Resource[] = JSON.parse(new TextDecoder().decode(body))[
		resourceKey
	]
	const encoder = new TextEncoder()
	const packedResources: string[] = []
	let remaining = limit - prefix.length - 2
	const skipped: ExitSkip[] = []
	const startArray = (fields: Record<string, unknown>, key: string) => {
		const json = JSON.stringify(fields)
		return json.slice(0, -1) + (json === '{}' ? '' : ',') + `"${key}":[`
	}
	for (const [
		r,
		{ [scopeKey]: scopes, ...resource },
	] of resources.entries()) {
		const resourceStart = startArray(resource, scopeKey)
		let resourceCost =
			encoder.encode(resourceStart).byteLength +
			2 +
			Number(!!packedResources.length)
		const packedScopes: string[] = []
		for (const [s, { [kind]: records, ...scope }] of (
			scopes ?? []
		).entries()) {
			const scopeStart = startArray(scope, kind)
			let scopeCost =
				encoder.encode(scopeStart).byteLength +
				2 +
				Number(!!packedScopes.length)
			const packedRecords: string[] = []
			for (const [i, record] of (records ?? []).entries()) {
				const json = JSON.stringify(record)
				const cost =
					encoder.encode(json).byteLength +
					Number(!!packedRecords.length)
				if (cost + scopeCost + resourceCost > remaining) {
					skipped.push({
						path: [r, s, i],
						record: record as Record<string, unknown>,
					})
					continue
				}
				remaining -= cost + scopeCost + resourceCost
				scopeCost = resourceCost = 0
				packedRecords.push(json)
			}
			if (packedRecords.length) {
				packedScopes.push(scopeStart + packedRecords.join(',') + ']}')
			}
		}
		if (packedScopes.length) {
			packedResources.push(resourceStart + packedScopes.join(',') + ']}')
		}
	}
	if (skipped.length) {
		sdkLog(
			'debug',
			`OTLP exit deferred ${skipped.length} ${kind} that exceeded the remaining byte budget`,
		)
	}
	if (packedResources.length) {
		const packed = encoder.encode(prefix + packedResources.join(',') + ']}')
		if (packed.byteLength <= limit) {
			return { packed, skipped }
		}
	}
	return none
}

const spanKey = (span: ReadableSpan) => {
	const { traceId, spanId } = span.spanContext()
	return `${traceId}:${spanId}`
}

export class OTLPTraceExporterBrowserWithXhrRetry extends OTLPTraceExporter {
	private readonly url: string
	private unloading = false
	private exitGeneration = 0

	constructor(
		config: TraceExporterConfig,
		private readonly sampler: ExportSampler,
		private readonly exitTransport = new BrowserExitTransport(),
	) {
		super({
			...config,
			headers: {}, // a truthy value enables sending with XHR instead of beacon
		})
		this.url = config?.url ?? ''
	}

	setUnloading(unloading: boolean) {
		if (unloading && !this.unloading) {
			this.exitGeneration++
		}
		this.unloading = unloading
	}

	// Spans that passed export sampling and were returned by exportExit
	// unsent. They keep that decision instead of being sampled again.
	private readonly presampled = new WeakSet<ReadableSpan>()

	private sample(items: ReadableSpan[]) {
		const fresh = items.filter((item) => !this.presampled.has(item))
		if (fresh.length === items.length) {
			return sampleSpans(items, this.sampler)
		}
		const kept = new Map(
			sampleSpans(fresh, this.sampler).map((span) => [
				spanKey(span),
				span,
			]),
		)
		return items.flatMap((item) =>
			this.presampled.has(item)
				? [item]
				: (kept.get(spanKey(item)) ?? []),
		)
	}

	// Exit handoff. Returns, in input order, the sampled spans that were not
	// handed to fetch. The callback settles only the dispatched spans.
	exportExit(
		items: ReadableSpan[],
		resultCallback: (result: ExportResult) => void,
	): ReadableSpan[] {
		const sampledItems = this.sample(items)
		if (sampledItems.length === 0) {
			resultCallback({ code: ExportResultCode.SUCCESS })
			return []
		}
		const skipped = this.exitTransport.send(
			this.url,
			JsonTraceSerializer.serializeRequest(sampledItems),
			'spans',
			resultCallback,
		)
		let unsent = sampledItems
		if (skipped !== 'all') {
			const keys = new Set(
				skipped.map(
					({ record }) => `${record.traceId}:${record.spanId}`,
				),
			)
			unsent = sampledItems.filter((span) => keys.has(spanKey(span)))
		}
		for (const span of unsent) {
			this.presampled.add(span)
		}
		return unsent
	}

	export(
		items: ReadableSpan[],
		resultCallback: (result: ExportResult) => void,
	) {
		if (this.unloading) {
			this.exportExit(items, resultCallback)
			return
		}
		const sampledItems = this.sample(items)
		// Sampling removed all items and there is nothing to export.
		if (sampledItems.length === 0) {
			return resultCallback({ code: ExportResultCode.SUCCESS })
		}

		const generation = this.exitGeneration
		let retries = 0
		const retry = (result: ExportResult) => {
			if (result.code === ExportResultCode.SUCCESS) {
				return resultCallback({
					code: ExportResultCode.SUCCESS,
				})
			}
			retries++
			if (
				generation !== this.exitGeneration ||
				retries > MAX_PUBLIC_GRAPH_RETRY_ATTEMPTS
			) {
				return resultCallback({
					code: ExportResultCode.FAILED,
					error: result.error,
				})
			} else {
				new Promise((resolve) =>
					setTimeout(
						resolve,
						BASE_DELAY_MS + BACKOFF_DELAY_MS * Math.pow(2, retries),
					),
				).then(() => {
					if (generation !== this.exitGeneration) {
						resultCallback({
							code: ExportResultCode.FAILED,
							error: result.error,
						})
						return
					}
					super.export(sampledItems, retry)
				})
			}
		}

		super.export(sampledItems, retry)
	}
}

export class OTLPMetricExporterBrowser extends OTLPMetricExporter {
	private readonly url: string
	private unloading = false
	private exitGeneration = 0

	constructor(
		config?: MetricExporterConfig,
		private readonly exitTransport = new BrowserExitTransport(),
	) {
		super({
			...config,
			headers: {},
		})
		this.url = config?.url ?? ''
	}

	setUnloading(unloading: boolean) {
		if (unloading && !this.unloading) {
			this.exitGeneration++
		}
		const restored = this.unloading && !unloading
		this.unloading = unloading
		// The periodic reader skips export for an empty collection, so an
		// idle page would otherwise hold retained deltas indefinitely.
		if (restored && this.retained.length) {
			const ignore = () => {}
			context.with(suppressTracing(context.active()), () => {
				for (const batch of this.retained.splice(0)) {
					this.exportWithRetry(batch, ignore)
				}
			})
		}
	}

	// Delta collections, or the part of one, that an exit body left out.
	// Collection already reset their accumulators, so this is their only copy.
	private retained: ResourceMetrics[] = []

	private retain(items: ResourceMetrics, skipped: ExitUnsent) {
		const keep =
			skipped === 'all'
				? undefined
				: new Set(skipped.map(({ path: [, s, m] }) => `${s}:${m}`))
		const scopeMetrics = items.scopeMetrics
			.map((scope, s) => ({
				...scope,
				// A later cumulative or gauge collection supersedes the
				// skipped point, so only deltas are worth keeping.
				metrics: scope.metrics.filter(
					(metric, m) =>
						metric.aggregationTemporality ===
							AggregationTemporality.DELTA &&
						(!keep || keep.has(`${s}:${m}`)),
				),
			}))
			.filter((scope) => scope.metrics.length)
		if (!scopeMetrics.length) {
			return
		}
		this.retained.push({ resource: items.resource, scopeMetrics })
		const dropped = this.retained.length - MAX_RETAINED_METRIC_COLLECTIONS
		if (dropped > 0) {
			this.retained.splice(0, dropped)
			sdkLog(
				'debug',
				`Dropped ${dropped} retained metric collections over the limit`,
			)
		}
	}

	export(
		items: ResourceMetrics,
		resultCallback: (result: ExportResult) => void,
	) {
		// Older retained collections go first, each as its own request so
		// delta points for one stream never share an envelope.
		const earlier = this.retained.splice(0)
		const ignore = () => {}
		if (this.unloading) {
			for (const batch of [...earlier, items]) {
				this.retain(
					batch,
					this.exitTransport.send(
						this.url,
						JsonMetricsSerializer.serializeRequest(batch),
						'metrics',
						batch === items ? resultCallback : ignore,
					),
				)
			}
			return
		}
		for (const batch of earlier) {
			this.exportWithRetry(batch, ignore)
		}
		this.exportWithRetry(items, resultCallback)
	}

	private exportWithRetry(
		items: ResourceMetrics,
		resultCallback: (result: ExportResult) => void,
	) {
		const generation = this.exitGeneration
		let retries = 0
		const retry = (result: ExportResult) => {
			if (result.code === ExportResultCode.SUCCESS) {
				return resultCallback({
					code: ExportResultCode.SUCCESS,
				})
			}
			retries++
			// Export failures are the SDK's problem, not the application's:
			// surface them only in debug mode, and never as recorded logs.
			if (
				generation !== this.exitGeneration ||
				retries > MAX_PUBLIC_GRAPH_RETRY_ATTEMPTS
			) {
				sdkLog(
					'error',
					`[@launchdarkly/observability] failed to export OTeL metrics: ${result.error?.message}`,
					result.error,
				)
				return resultCallback({
					code: ExportResultCode.FAILED,
					error: result.error,
				})
			} else {
				new Promise((resolve) =>
					setTimeout(
						resolve,
						BASE_DELAY_MS + BACKOFF_DELAY_MS * Math.pow(2, retries),
					),
				).then(() => {
					if (generation !== this.exitGeneration) {
						resultCallback({
							code: ExportResultCode.FAILED,
							error: result.error,
						})
						return
					}
					sdkLog(
						'warn',
						`[@launchdarkly/observability] retry ${retries}, failed to export OTeL metrics: ${result.error?.message}`,
						result.error,
					)
					super.export(items, retry)
				})
			}
		}

		super.export(items, retry)
	}
}
