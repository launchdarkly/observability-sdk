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
import { ExportResult, ExportResultCode } from '@opentelemetry/core'
import { ReadableSpan } from '@opentelemetry/sdk-trace-base'
import { ResourceMetrics } from '@opentelemetry/sdk-metrics'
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

export class BrowserExitTransport {
	private spent = 0
	private traceSpent = 0
	private outstanding = 0

	reset() {
		this.spent = 0
		this.traceSpent = 0
	}

	send(
		url: string,
		body: Uint8Array | undefined,
		kind: 'spans' | 'metrics',
		callback: (result: ExportResult) => void,
	) {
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
			return
		}
		const packed =
			body.byteLength <= remaining
				? body
				: fitExitBody(body, kind, remaining)
		if (!packed) {
			callback({
				code: ExportResultCode.FAILED,
				error: new Error(
					'No OTLP records fit the remaining exit budget',
				),
			})
			return
		}

		const size = packed.byteLength
		this.spent += size
		if (kind === 'spans') {
			this.traceSpent += size
		}
		this.outstanding += size
		const complete = (result: ExportResult) => {
			this.outstanding -= size
			callback(result)
		}
		try {
			void fetch(url, {
				method: 'POST',
				body: new Blob([packed as BlobPart], {
					type: 'application/json',
				}),
				keepalive: true,
				headers: { 'Content-Type': 'application/json' },
				credentials: 'omit',
			}).then(
				(response) =>
					complete(
						response.ok
							? { code: ExportResultCode.SUCCESS }
							: {
									code: ExportResultCode.FAILED,
									error: new Error(
										`OTLP exit HTTP ${response.status}`,
									),
								},
					),
				(error: Error) =>
					complete({ code: ExportResultCode.FAILED, error }),
			)
		} catch (error) {
			complete({ code: ExportResultCode.FAILED, error: error as Error })
		}
	}
}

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
	if (limit <= prefix.length + 2) {
		return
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
	let skipped = 0
	const startArray = (fields: Record<string, unknown>, key: string) => {
		const json = JSON.stringify(fields)
		return json.slice(0, -1) + (json === '{}' ? '' : ',') + `"${key}":[`
	}
	for (const { [scopeKey]: scopes, ...resource } of resources) {
		const resourceStart = startArray(resource, scopeKey)
		let resourceCost =
			encoder.encode(resourceStart).byteLength +
			2 +
			Number(!!packedResources.length)
		const packedScopes: string[] = []
		for (const { [kind]: records, ...scope } of scopes ?? []) {
			const scopeStart = startArray(scope, kind)
			let scopeCost =
				encoder.encode(scopeStart).byteLength +
				2 +
				Number(!!packedScopes.length)
			const packedRecords: string[] = []
			for (const record of records ?? []) {
				const json = JSON.stringify(record)
				const cost =
					encoder.encode(json).byteLength +
					Number(!!packedRecords.length)
				if (cost + scopeCost + resourceCost > remaining) {
					skipped++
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
	if (skipped) {
		sdkLog(
			'debug',
			`OTLP exit skipped ${skipped} ${kind} that exceeded the remaining byte budget`,
		)
	}
	if (packedResources.length) {
		const packed = encoder.encode(prefix + packedResources.join(',') + ']}')
		if (packed.byteLength <= limit) {
			return packed
		}
	}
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

	export(
		items: ReadableSpan[],
		resultCallback: (result: ExportResult) => void,
	) {
		const sampledItems = sampleSpans(items, this.sampler)
		// Sampling removed all items and there is nothing to export.
		if (sampledItems.length === 0) {
			return resultCallback({ code: ExportResultCode.SUCCESS })
		}

		if (this.unloading) {
			this.exitTransport.send(
				this.url,
				JsonTraceSerializer.serializeRequest(sampledItems),
				'spans',
				resultCallback,
			)
			return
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
		this.unloading = unloading
	}

	export(
		items: ResourceMetrics,
		resultCallback: (result: ExportResult) => void,
	) {
		if (this.unloading) {
			this.exitTransport.send(
				this.url,
				JsonMetricsSerializer.serializeRequest(items),
				'metrics',
				resultCallback,
			)
			return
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
