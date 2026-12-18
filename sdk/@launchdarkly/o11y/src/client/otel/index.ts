import * as api from '@opentelemetry/api'
import { getHttpSpanName } from './http-span-name'
import { Attributes, Context, Span } from '@opentelemetry/api'
import {
	CompositePropagator,
	W3CBaggagePropagator,
	W3CTraceContextPropagator,
} from '@opentelemetry/core'
import {
	Instrumentation,
	registerInstrumentations,
} from '@opentelemetry/instrumentation'
import { DocumentLoadInstrumentation } from '@opentelemetry/instrumentation-document-load'
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch'
import { XMLHttpRequestInstrumentation } from '@opentelemetry/instrumentation-xml-http-request'
import { Resource } from '@opentelemetry/resources'
import {
	BatchSpanProcessor,
	type BufferConfig,
	ConsoleSpanExporter,
	PropagateTraceHeaderCorsUrls,
	ReadableSpan,
	SimpleSpanProcessor,
	Span as SDKSpan,
	type SpanExporter,
	StackContextManager,
	WebTracerProvider,
} from '@opentelemetry/sdk-trace-web'
import * as SemanticAttributes from '@opentelemetry/semantic-conventions'
import { parseGraphQLOperation } from '@launchdarkly/observability-shared'
import { getResponseBody } from '../listeners/network-listener/utils/fetch-listener'
import {
	DEFAULT_URL_BLOCKLIST,
	safeParseUrl,
	sanitizeHeaders,
	sanitizeUrl,
} from '../listeners/network-listener/utils/network-sanitizer'
import {
	buildLocationHostPattern,
	shouldNetworkRequestBeRecorded,
	shouldNetworkRequestBeTraced,
} from '../listeners/network-listener/utils/utils'
import type { RequestResponsePair } from '../listeners/network-listener/utils/models'
import {
	BrowserXHR,
	getBodyThatShouldBeRecorded,
} from '../listeners/network-listener/utils/xhr-listener'
import {
	HttpSpanRequest,
	NetworkRecordingOptions,
	OtelInstrumentatonOptions,
	OtelOptions,
} from '../types/client'
import { AggregationTemporalityPreference } from '@opentelemetry/exporter-metrics-otlp-http'
import {
	OTLPMetricExporterBrowser,
	OTLPTraceExporterBrowserWithXhrRetry,
	TraceExporterConfig,
} from './exporter'
import { UserInteractionInstrumentation } from './user-interaction'
import { installXhrRequestCapture } from './xhr-request-capture'
import {
	getCapturedRequestBody,
	installFetchRequestBodyCapture,
	normalizeHeaders,
	normalizeRequestBody,
} from './request-body'
import { LocationChangeInstrumentation } from './location-change'
import {
	MeterProvider,
	PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics'
import { IntegrationClient } from '../../integrations'
import { LD_METRIC_NAME_DOCUMENT_LOAD } from '../../integrations/launchdarkly'
import version from '../../version'

import { ExportSampler } from './sampling/ExportSampler'
import {
	getPersistentSessionSecureID,
	getPreviousSessionSecureID,
	touchSession,
} from '../utils/sessionStorage/highlightSession'
import { isSdkDebugLogging, sdkLog } from '../utils/sdkLogger'
import { ProductAnalyticsEvents } from '../types/observe'
import type { SanitizeUrlFn } from '../types/types'
import { recordedUrl } from '../utils/recorded-url'

export type Callback = (span?: Span) => any

export type BrowserTracingConfig = {
	projectId: string | number
	sessionSecureId: string
	otlpEndpoint: string
	backendUrl?: string
	environment?: string
	networkRecordingOptions?: NetworkRecordingOptions
	serviceName?: string
	serviceVersion?: string
	tracingOrigins?: boolean | (string | RegExp)[]
	urlBlocklist?: string[]
	instrumentations?: OtelInstrumentatonOptions
	getIntegrations?: () => IntegrationClient[]
	productAnalyticsEvents?: ProductAnalyticsEvents
	getLDContextKeyAttributes?: () => Attributes | undefined
	getGlobalAttributes?: () => Attributes
	onHttpRequestSpan?: OtelOptions['onHttpRequestSpan']
	httpSpanNameIncludesPath?: boolean
	sanitizeUrl?: SanitizeUrlFn
}

let providers: {
	tracerProvider?: WebTracerProvider
	meterProvider?: MeterProvider
} = {}
let otelConfig: BrowserTracingConfig | undefined
let unloadListenerCleanup: (() => void) | undefined
let xhrRequestCaptureCleanup: (() => void) | undefined
let fetchRequestBodyCaptureCleanup: (() => void) | undefined

const RECORD_ATTRIBUTE = 'highlight.record'
const SESSION_ID_ATTRIBUTE = 'highlight.session_id'
const PREVIOUS_SESSION_ID_ATTRIBUTE = 'session.previous_id'

// Shared map to coordinate async response body reads between the
// FetchInstrumentation's applyCustomAttributesOnSpan callback and
// CustomBatchSpanProcessor.onEnd(). The callback starts the async
// work (cloning + reading the response body) and stores a promise
// here; the span processor awaits it before exporting the span.
const pendingResponseAttributes = new Map<string, Promise<void>>()
const spanKey = (span: {
	spanContext(): { traceId: string; spanId: string }
}) => `${span.spanContext().traceId}:${span.spanContext().spanId}`
// Names the span `METHOD /templated/path` unless disabled. Runs before the
// app hook so `onHttpRequestSpan` can still override the name.
export const applyDefaultHttpSpanName = (
	enabled: boolean | undefined,
	span: Span,
	fallback?: { method?: string; url?: string },
) => {
	if (enabled === false) {
		return
	}
	try {
		const attributes =
			(span as unknown as Partial<ReadableSpan>).attributes ?? {}
		const method =
			attributes[SemanticAttributes.SEMATTRS_HTTP_METHOD] ??
			fallback?.method
		const url =
			attributes[SemanticAttributes.SEMATTRS_HTTP_URL] ??
			attributes['url.full'] ??
			fallback?.url
		if (!url) {
			return
		}
		const name = getHttpSpanName(
			method ? String(method) : undefined,
			recordedUrl(String(url), otelConfig?.sanitizeUrl),
		)
		if (name) {
			span.updateName(name)
		}
	} catch (e) {
		console.warn('failed to set default http span name', e)
	}
}

// Runs the app-supplied span hook. Request details come from the attributes
// the OTel instrumentations set at span start: the fetch callback only gets a
// `Request | RequestInit` (no url), and the XHR callback only the XHR.
export const applyHttpRequestSpanHook = (
	hook: OtelOptions['onHttpRequestSpan'],
	type: HttpSpanRequest['type'],
	span: Span,
	fallback?: { method?: string; url?: string },
) => {
	if (!hook) {
		return
	}
	try {
		const attributes =
			(span as unknown as Partial<ReadableSpan>).attributes ?? {}
		const method =
			attributes[SemanticAttributes.SEMATTRS_HTTP_METHOD] ??
			fallback?.method ??
			''
		const url =
			attributes[SemanticAttributes.SEMATTRS_HTTP_URL] ??
			fallback?.url ??
			''
		hook(span, {
			type,
			method: String(method).toUpperCase(),
			url: String(url),
		})
	} catch (e) {
		console.warn('onHttpRequestSpan threw an error', e)
	}
}

export const LOG_SPAN_NAME = 'launchdarkly.js.log'

export const ATTR_EXCEPTION_ID = 'launchdarkly.exception.id'
export const ATTR_SAMPLING_RATIO = 'launchdarkly.sampling.ratio'
export const ATTR_LOG_SEVERITY = 'log.severity'
export const ATTR_LOG_MESSAGE = 'log.message'

export const setupBrowserTracing = (
	config: BrowserTracingConfig,
	sampler: ExportSampler,
) => {
	if (providers.tracerProvider || providers.meterProvider) {
		sdkLog('warn', 'OTEL already initialized. Skipping...')
		return
	}
	otelConfig = config

	// OpenTelemetry's own diagnostics (export failures reported through the
	// global error handler, instrumentation warnings) are silent unless a diag
	// logger is registered. In debug mode route them through the SDK logger so
	// they are visible on the console but never recorded as customer logs.
	if (isSdkDebugLogging()) {
		api.diag.setLogger(
			{
				verbose: (...args) => sdkLog('debug', ...args),
				debug: (...args) => sdkLog('debug', ...args),
				info: (...args) => sdkLog('info', ...args),
				warn: (...args) => sdkLog('warn', ...args),
				error: (...args) => sdkLog('error', ...args),
			},
			api.DiagLogLevel.WARN,
		)
	}

	const backendUrl =
		config.backendUrl ||
		import.meta.env.REACT_APP_PUBLIC_GRAPH_URI ||
		'https://pub.highlight.io'

	const urlBlocklist = [
		...(config.networkRecordingOptions?.urlBlocklist ?? []),
		...DEFAULT_URL_BLOCKLIST,
	]
	// The SDK's own OTLP exports and replay uploads: their bodies must never be
	// stashed or recorded. Compared case-insensitively as substrings, like the
	// rest of the blocklist.
	const ownEndpoints = [backendUrl, config.otlpEndpoint]
		.filter((u): u is string => !!u)
		.map((u) => u.toLowerCase())
	const isDebug = import.meta.env.DEBUG === 'true'
	const environment = config.environment ?? 'production'

	const exporterOptions: TraceExporterConfig = {
		url: config.otlpEndpoint + '/v1/traces',
		concurrencyLimit: 10,
		timeoutMillis: 30_000,
		// Using any because we were getting an error importing CompressionAlgorithm
		// from @opentelemetry/otlp-exporter-base.
		compression: 'gzip' as any,
		keepAlive: true,
		httpAgentOptions: {
			timeout: 60_000,
			keepAlive: true,
		},
	}
	const exporter = new OTLPTraceExporterBrowserWithXhrRetry(
		exporterOptions,
		sampler,
	)

	// https://opentelemetry.io/docs/specs/otel/logs/sdk/
	const spanProcessor = new CustomBatchSpanProcessor(
		exporter,
		{
			maxExportBatchSize: 1024, // Default value from SDK is 512
			maxQueueSize: 2048, // Default value from SDK is 2048
			exportTimeoutMillis: exporterOptions.timeoutMillis, // Default value from SDK is 30_000
			scheduledDelayMillis: 5_000, // OTEL default; shorter window reduces data lost to page unload
		},
		() => [
			config.getLDContextKeyAttributes?.(),
			config.getGlobalAttributes?.(),
		],
		config.sanitizeUrl,
	)

	const resource = new Resource({
		[SemanticAttributes.ATTR_SERVICE_NAME]:
			config.serviceName ?? 'highlight-browser',
		[SemanticAttributes.ATTR_SERVICE_VERSION]: config.serviceVersion,
		'deployment.environment.name': environment,
		'highlight.project_id': config.projectId,
		[SemanticAttributes.ATTR_USER_AGENT_ORIGINAL]: navigator.userAgent,
		'browser.language': navigator.language,
		// Must differ from highlight.run's legacy '@highlight-run/observability':
		// the backend gates LD event forwarding on that name plus its version.
		'telemetry.distro.name': '@launchdarkly/o11y',
		'telemetry.distro.version': version,
	})

	providers.tracerProvider = new WebTracerProvider({
		resource,
		mergeResourceWithDefaults: true,
		spanProcessors: isDebug
			? [
					new SimpleSpanProcessor(new ConsoleSpanExporter()),
					spanProcessor,
				]
			: [spanProcessor],
	})
	api.trace.setGlobalTracerProvider(providers.tracerProvider)

	const meterExporter = createMetricExporter(
		exporterOptions,
		config.otlpEndpoint + '/v1/metrics',
	)
	const reader = new PeriodicExportingMetricReader({
		exporter: meterExporter,
		exportIntervalMillis: exporterOptions.timeoutMillis,
		exportTimeoutMillis: exporterOptions.timeoutMillis,
	})

	providers.meterProvider = new MeterProvider({ resource, readers: [reader] })
	api.metrics.setGlobalMeterProvider(providers.meterProvider)

	// TODO: allow passing in custom instrumentations/configurations
	let instrumentations: Instrumentation[] = []

	const documentLoadConfig =
		config.instrumentations?.[
			'@opentelemetry/instrumentation-document-load'
		]
	if (documentLoadConfig !== false) {
		instrumentations.push(
			new DocumentLoadInstrumentation({
				applyCustomAttributesOnSpan: {
					documentLoad: assignDocumentDurations,
					documentFetch: assignDocumentDurations,
					resourceFetch: assignResourceFetchDurations,
				},
			}),
		)
	}

	const userInteractionConfig =
		config.instrumentations?.[
			'@opentelemetry/instrumentation-user-interaction'
		]
	if (userInteractionConfig !== false) {
		instrumentations.push(
			new UserInteractionInstrumentation({
				productAnalyticsEvents: config.productAnalyticsEvents,
				sanitizeUrl: config.sanitizeUrl,
			}),
		)
	}

	if (config.productAnalyticsEvents?.pageViews !== false) {
		instrumentations.push(
			new LocationChangeInstrumentation({
				sanitizeUrl: config.sanitizeUrl,
			}),
		)
	}

	if (config.networkRecordingOptions?.enabled) {
		const fetchInstrumentationConfig =
			config.instrumentations?.['@opentelemetry/instrumentation-fetch']
		if (fetchInstrumentationConfig !== false) {
			const fetchInstrumentation = new FetchInstrumentation({
				propagateTraceHeaderCorsUrls: getCorsUrlsPattern(
					config.tracingOrigins,
				),
				applyCustomAttributesOnSpan: (span, request, response) => {
					// Runs first so the app can rename the span even when
					// recording is skipped for it below. The span has not
					// ended yet, so updateName still applies.
					applyDefaultHttpSpanName(
						config.httpSpanNameIncludesPath,
						span,
						{ method: (request as RequestInit).method },
					)
					applyHttpRequestSpanHook(
						config.onHttpRequestSpan,
						'fetch',
						span,
						{ method: (request as RequestInit).method },
					)
					if (!(span as any).attributes) {
						return
					}
					const readableSpan = span as unknown as ReadableSpan
					if (readableSpan.attributes[RECORD_ATTRIBUTE] === false) {
						return
					}

					// `request` is the RequestInit, or the Request object itself
					// when the app called fetch(new Request(...)). A Request's
					// body is a stream the network layer has already consumed,
					// so it comes from the copy installFetchRequestBodyCapture
					// stashed when the call went through window.fetch.
					const isRequestObject =
						typeof Request !== 'undefined' &&
						request instanceof Request
					const capturedRequestBody = isRequestObject
						? getCapturedRequestBody(request as Request)
						: undefined

					enhanceSpanWithHttpRequestAttributes(
						span,
						isRequestObject
							? undefined
							: (request as RequestInit).body,
						request.headers,
						config.networkRecordingOptions,
					)

					const applyCapturedRequestBody = async () => {
						const body = await capturedRequestBody
						if (body !== undefined) {
							applyCapturedRequestBodyAttributes(
								span,
								body,
								request.headers,
								config.networkRecordingOptions,
							)
						}
					}

					// Runs the user's requestResponseSanitizer over what is on
					// the span right now. Returns false when it asked for the
					// span not to be recorded, so callers can stop early.
					const runSanitizer = () => {
						if (
							config.networkRecordingOptions
								?.requestResponseSanitizer
						) {
							applyRequestResponseSanitizer(
								span,
								config.networkRecordingOptions
									.requestResponseSanitizer,
							)
						}
						return (
							(
								readableSpan.attributes as Record<
									string,
									unknown
								>
							)[RECORD_ATTRIBUTE] !== false
						)
					}

					if (!(response instanceof Response)) {
						span.setAttributes({
							'http.response.error': response.message,
							[SemanticAttributes.ATTR_HTTP_RESPONSE_STATUS_CODE]:
								response.status,
						})
						// A failed fetch still carries request headers and
						// body, so it gets the same sanitizer passes as a
						// successful one: now, and again once the captured
						// Request body has been attached.
						if (!runSanitizer()) {
							return
						}
						if (capturedRequestBody) {
							pendingResponseAttributes.set(
								spanKey(span),
								applyCapturedRequestBody().then(() => {
									runSanitizer()
								}),
							)
						}
						return
					}

					// Run sanitizer synchronously for request attributes
					// before the async body read, so changes are visible
					// even if span.end() fires before the promise resolves.
					// If it returned null (RECORD_ATTRIBUTE=false), skip the
					// async body read to avoid a memory leak.
					if (!runSanitizer()) {
						return
					}

					if (config.networkRecordingOptions?.recordHeadersAndBody) {
						// Start async response body reading and store the
						// promise. CustomBatchSpanProcessor.onEnd() will await
						// it before exporting the span.
						const promise = (async () => {
							await applyCapturedRequestBody()
							const responseBody = await getResponseBody(
								response,
								config.networkRecordingOptions
									?.bodyKeysToRecord,
								config.networkRecordingOptions
									?.networkBodyKeysToRedact,
							)
							const responseHeaders = Object.fromEntries(
								response.headers.entries(),
							)
							const sanitizedResponseHeaders = sanitizeHeaders(
								config.networkRecordingOptions
									?.networkHeadersToRedact ?? [],
								responseHeaders,
								config.networkRecordingOptions
									?.headerKeysToRecord,
							)
							const headerAttributes =
								convertHeadersToOtelAttributes(
									sanitizedResponseHeaders,
									'http.response.header',
								)
							Object.assign(
								(span as unknown as ReadableSpan).attributes,
								{
									'http.response.body': responseBody,
									...headerAttributes,
								},
							)

							// Re-run sanitizer now that the request body and
							// response body/headers are on the span.
							runSanitizer()
						})()
						pendingResponseAttributes.set(spanKey(span), promise)
					}
				},
			})

			instrumentations.push(fetchInstrumentation)
		}

		const xmlInstrumentationConfig =
			config.instrumentations?.[
				'@opentelemetry/instrumentation-xml-http-request'
			]
		if (xmlInstrumentationConfig !== false) {
			instrumentations.push(
				new XMLHttpRequestInstrumentation({
					propagateTraceHeaderCorsUrls: getCorsUrlsPattern(
						config.tracingOrigins,
					),
					applyCustomAttributesOnSpan: (span, xhr) => {
						const browserXhr = xhr as BrowserXHR
						applyDefaultHttpSpanName(
							config.httpSpanNameIncludesPath,
							span,
							{
								method: browserXhr._method,
								url: browserXhr._url,
							},
						)
						applyHttpRequestSpanHook(
							config.onHttpRequestSpan,
							'xhr',
							span,
							{
								method: browserXhr._method,
								url: browserXhr._url,
							},
						)
						if (!(span as any).attributes) {
							return
						}
						const readableSpan = span as unknown as ReadableSpan
						if (
							readableSpan.attributes[RECORD_ATTRIBUTE] === false
						) {
							return
						}

						enhanceSpanWithHttpRequestAttributes(
							span,
							browserXhr._body,
							browserXhr._requestHeaders as Headers,
							config.networkRecordingOptions,
						)

						if (
							config.networkRecordingOptions?.recordHeadersAndBody
						) {
							let responseBody = ''
							if (
								xhr.responseType === '' ||
								xhr.responseType === 'text'
							) {
								responseBody = getBodyThatShouldBeRecorded(
									xhr.responseText,
									config.networkRecordingOptions
										?.networkBodyKeysToRedact,
									config.networkRecordingOptions
										?.bodyKeysToRecord,
									undefined,
								)
							}

							const responseHeaders = parseXhrResponseHeaders(
								xhr.getAllResponseHeaders(),
							)

							enhanceSpanWithHttpResponseAttributes(
								span,
								responseHeaders,
								responseBody,
								config.networkRecordingOptions,
							)
						}

						if (
							config.networkRecordingOptions
								?.requestResponseSanitizer
						) {
							applyRequestResponseSanitizer(
								span,
								config.networkRecordingOptions
									.requestResponseSanitizer,
							)
						}
					},
				}),
			)
		}
	}

	registerInstrumentations({ instrumentations })

	if (
		config.networkRecordingOptions?.enabled &&
		config.networkRecordingOptions.recordHeadersAndBody &&
		config.instrumentations?.[
			'@opentelemetry/instrumentation-xml-http-request'
		] !== false
	) {
		// The XHR hook above reads `_body` / `_requestHeaders` off the XHR
		// instance. Stash them ourselves rather than relying on the session
		// replay XHRListener, which is only present when the SessionReplay
		// plugin also has recordHeadersAndBody set.
		//
		// Installed after registerInstrumentations so it sits on top of the
		// OTel XHR wrapper: shutdown() can then restore it cleanly, and a
		// later re-init still finds the OTel wrapper (which enable() knows
		// how to unwrap) rather than ours.
		xhrRequestCaptureCleanup?.()
		xhrRequestCaptureCleanup = installXhrRequestCapture([
			...urlBlocklist,
			...ownEndpoints,
		])
	}

	if (
		config.networkRecordingOptions?.enabled &&
		config.networkRecordingOptions.recordHeadersAndBody &&
		config.instrumentations?.['@opentelemetry/instrumentation-fetch'] !==
			false
	) {
		// Same placement rationale as the XHR capture above.
		fetchRequestBodyCaptureCleanup?.()
		fetchRequestBodyCaptureCleanup = installFetchRequestBodyCapture([
			...urlBlocklist,
			...ownEndpoints,
		])
	}

	const contextManager = new StackContextManager()
	contextManager.enable()

	// Not `tracerProvider.register()`: it would set the global tracer provider a second time,
	// which @opentelemetry/api rejects with "Attempted duplicate registration of API: trace".
	api.context.setGlobalContextManager(contextManager)
	api.propagation.setGlobalPropagator(
		new CompositePropagator({
			propagators: [
				new W3CBaggagePropagator(),
				new CustomTraceContextPropagator({
					backendUrl,
					otlpEndpoint: config.otlpEndpoint,
					tracingOrigins: config.tracingOrigins,
					urlBlocklist,
				}),
			],
		}),
	)

	unloadListenerCleanup = registerFlushOnUnload(
		exporter,
		meterExporter,
		spanProcessor,
		() => providers,
	)

	return providers
}

type FlushableExporter = { setUnloading: (unloading: boolean) => void }
type FlushableProvider = { forceFlush: () => Promise<void> }
type FlushableSpanProcessor = {
	setSkipPendingOnFlush: (skip: boolean) => void
}

// Flush pending spans/metrics when the page is about to be unloaded.
// Uses visibilitychange and pagehide (not beforeunload) per web.dev guidance:
// beforeunload is unreliable on mobile and blocks the bfcache, while
// visibilitychange: hidden covers client-side navigations (including SPA
// fetch-triggered redirects) and iOS Safari tab switches.
// The exporter's unloading flag routes the flush through
// `fetch({ keepalive: true })`, which survives the navigation; XHR does not.
// Setting skipPendingOnFlush on the span processor prevents forceFlush from
// awaiting in-flight response-body reads — those won't finish before the page
// freezes, and spans without body attributes are still worth keeping.
// Counters and histograms are exported as deltas: each export carries only the
// increments recorded since the previous one. A page load is a short-lived
// stream, so cumulative totals would leave the backend nothing but a baseline
// point for most series. Up-down counters stay cumulative and gauges are
// unaffected, per the OTel DELTA preference.
export const createMetricExporter = (
	exporterOptions: TraceExporterConfig,
	url: string,
) =>
	new OTLPMetricExporterBrowser({
		...exporterOptions,
		url,
		temporalityPreference: AggregationTemporalityPreference.DELTA,
	})

export const registerFlushOnUnload = (
	traceExporter: FlushableExporter,
	metricExporter: FlushableExporter,
	spanProcessor: FlushableSpanProcessor,
	getProviders: () => {
		tracerProvider?: FlushableProvider
		meterProvider?: FlushableProvider
	},
): (() => void) => {
	if (typeof document === 'undefined' || typeof window === 'undefined') {
		return () => {}
	}

	const flush = () => {
		traceExporter.setUnloading(true)
		metricExporter.setUnloading(true)
		spanProcessor.setSkipPendingOnFlush(true)
		const current = getProviders()
		// Fire and forget: the browser will not wait for these promises, but
		// keepalive fetches remain in flight after the page unloads.
		void current.tracerProvider?.forceFlush().catch(() => {})
		void current.meterProvider?.forceFlush().catch(() => {})
	}

	const onVisibilityChange = () => {
		if (document.visibilityState === 'hidden') {
			flush()
		} else if (document.visibilityState === 'visible') {
			// Restored from bfcache (or tab refocused) — resume normal XHR
			// exports so retries work against backpressure.
			traceExporter.setUnloading(false)
			metricExporter.setUnloading(false)
			spanProcessor.setSkipPendingOnFlush(false)
		}
	}

	const onPageHide = () => flush()

	document.addEventListener('visibilitychange', onVisibilityChange)
	window.addEventListener('pagehide', onPageHide)

	return () => {
		document.removeEventListener('visibilitychange', onVisibilityChange)
		window.removeEventListener('pagehide', onPageHide)
	}
}

/**
 * Stamps the session identifiers on a starting span: the current session's
 * ID always, and `session.previous_id` when this page load created a new
 * session in place of an expired one, so the two can be linked in analysis.
 */
export const setSessionSpanAttributes = (span: api.Span): void => {
	span.setAttribute(SESSION_ID_ATTRIBUTE, getPersistentSessionSecureID())
	const previousSessionSecureID = getPreviousSessionSecureID()
	if (previousSessionSecureID) {
		span.setAttribute(
			PREVIOUS_SESSION_ID_ATTRIBUTE,
			previousSessionSecureID,
		)
	}
}

const URL_SPAN_ATTRIBUTES = new Set([
	'url.full',
	'http.url',
	'http.target',
	'url.path',
	'url.query',
	'event.url',
	'page_view.url',
	'page_view.previous_url',
])

const isUrlSpanAttribute = (key: string): boolean =>
	URL_SPAN_ATTRIBUTES.has(key) ||
	(/^(location|document(?:-load)?|page_view)\./i.test(key) &&
		/(url|href|location|path|query|hash|referrer)/i.test(key))

const rewriteStackTraceUrls = (
	stackTrace: string,
	sanitize: (url: string) => string,
): string =>
	stackTrace.replace(/https?:\/\/[^\s)]+|\/[^\s()]+:\d+:\d+/g, (token) => {
		const lineColumn = token.match(/:\d+:\d+$/)?.[0] ?? ''
		const url = lineColumn ? token.slice(0, -lineColumn.length) : token
		return `${sanitize(url)}${lineColumn}`
	})

const rewriteUrlSpanAttributes = (
	span: ReadableSpan,
	hostSanitizer?: SanitizeUrlFn,
) => {
	if (!hostSanitizer) return

	try {
		const attributes = span.attributes as Record<string, unknown>
		const sanitizedValues = new Map<string, string>()
		const sanitize = (value: string) => {
			const cached = sanitizedValues.get(value)
			if (cached !== undefined) return cached
			const sanitized = recordedUrl(value, hostSanitizer)
			sanitizedValues.set(value, sanitized)
			return sanitized
		}
		const updates: Record<string, unknown> = {}

		for (const [key, value] of Object.entries(attributes)) {
			if (isUrlSpanAttribute(key) && typeof value === 'string') {
				updates[key] = sanitize(value)
			}
		}

		for (const event of span.events) {
			const eventAttributes = event.attributes
			for (const key of ['exception.stacktrace', 'code.stacktrace']) {
				const stackTrace = eventAttributes?.[key]
				if (eventAttributes && typeof stackTrace === 'string') {
					Object.assign(eventAttributes, {
						[key]: rewriteStackTraceUrls(stackTrace, sanitize),
					})
				}
			}
		}

		const sourceKey = [
			'url.full',
			'http.url',
			'http.target',
			'event.url',
			'page_view.url',
		].find((key) => typeof attributes[key] === 'string')
		const rawSource = sourceKey
			? String(attributes[sourceKey])
			: `${String(attributes['url.path'] ?? '')}${String(attributes['url.query'] ?? '')}`
		const sanitizedSource = rawSource ? sanitize(rawSource) : undefined
		let parsed: URL | undefined
		if (sanitizedSource) {
			try {
				parsed = safeParseUrl(sanitizedSource)
			} catch {
				parsed = undefined
			}
		}

		if (attributes['url.path'] !== undefined) {
			updates['url.path'] = parsed
				? parsed.pathname
				: sanitize(String(attributes['url.path']))
		}
		if (attributes['url.query'] !== undefined) {
			updates['url.query'] = parsed
				? parsed.search
				: sanitize(String(attributes['url.query']))
		}

		const queryParamKeys = Object.keys(attributes).filter(
			(key) =>
				key.startsWith('url.query_params.') ||
				key === 'url.query_params',
		)
		for (const key of queryParamKeys) {
			delete attributes[key]
		}
		const queryAttributes = parsed
			? convertSearchParamsToOtelAttributes(
					parsed.searchParams,
					'url.query_params',
				)
			: {}

		// Span attributes cannot be changed with setAttribute after end.
		Object.assign(attributes, updates, queryAttributes)
	} catch {
		return
	}
}

export class CustomBatchSpanProcessor extends BatchSpanProcessor {
	private _pendingSpans = new Set<Promise<void>>()
	// When set, forceFlush/shutdown return immediately without waiting for
	// in-flight response-body reads. Used on page unload where waiting risks
	// the browser freezing JS before we hand the spans to the transport.
	private _skipPendingOnFlush = false

	setSkipPendingOnFlush(skip: boolean) {
		this._skipPendingOnFlush = skip
	}

	constructor(
		exporter: SpanExporter,
		config?: BufferConfig,
		// Attribute sets stamped on every span as it starts (LD context keys,
		// attributes from `setAttributes`), highest precedence first.
		private readonly _getDefaultAttributes?: () => (
			| Attributes
			| undefined
		)[],
		private readonly _sanitizeUrl?: SanitizeUrlFn,
	) {
		super(exporter, config)
	}

	onStart(span: SDKSpan, parentContext: Context): void {
		setSessionSpanAttributes(span)
		// Applied at start so they reach every span, including the
		// auto-instrumented ones (document load, fetch/XHR, clicks, page
		// views). Only keys not yet set are written, so attributes the span
		// was started with win, and an earlier set wins over a later one.
		for (const attributes of this._getDefaultAttributes?.() ?? []) {
			for (const key in attributes) {
				if (span.attributes[key] === undefined) {
					span.setAttribute(key, attributes[key])
				}
			}
		}
		super.onStart(span, parentContext)
	}

	onEnd(span: ReadableSpan): void {
		if (span.attributes[RECORD_ATTRIBUTE] === false) {
			return // don't record spans that are marked as not to be recorded
		}

		// Observe-only sessions have no push loop to refresh their
		// `lastPushTime` (RecordSDK._save does it for replay), so exported
		// telemetry counts as session activity here — without it any page
		// load more than SESSION_PUSH_THRESHOLD after the session _start_
		// starts a new session regardless of activity. Unrecorded spans
		// (our own endpoints) must not keep a session alive, so this runs
		// after the check above.
		touchSession()

		// If there is a pending async response body read for this span
		// (started in applyCustomAttributesOnSpan), wait for it to
		// resolve and assign the attributes before exporting.
		const key = spanKey(span)
		const pending = pendingResponseAttributes.get(key)
		if (pending) {
			const completion = pending
				.catch((e) => {
					sdkLog(
						'warn',
						'[CustomBatchSpanProcessor] Failed to capture response body attributes',
						e,
					)
				})
				.finally(() => {
					pendingResponseAttributes.delete(key)
					try {
						// Re-check RECORD_ATTRIBUTE in case the sanitizer
						// returned null and marked the span as not-to-record.
						if (span.attributes[RECORD_ATTRIBUTE] !== false) {
							rewriteUrlSpanAttributes(span, this._sanitizeUrl)
							super.onEnd(span)
						}
					} finally {
						this._pendingSpans.delete(completion)
					}
				})
			this._pendingSpans.add(completion)
			return
		}

		rewriteUrlSpanAttributes(span, this._sanitizeUrl)
		super.onEnd(span)
	}

	override async shutdown(): Promise<void> {
		if (!this._skipPendingOnFlush) {
			await Promise.allSettled(this._pendingSpans)
		}
		return super.shutdown()
	}

	override async forceFlush(): Promise<void> {
		if (!this._skipPendingOnFlush) {
			await Promise.allSettled(this._pendingSpans)
		}
		return super.forceFlush()
	}
}

type CustomTraceContextPropagatorConfig = {
	backendUrl: string
	otlpEndpoint: string
	tracingOrigins: BrowserTracingConfig['tracingOrigins']
	urlBlocklist: string[]
}

class CustomTraceContextPropagator extends W3CTraceContextPropagator {
	private highlightEndpoints: string[]
	private tracingOrigins: BrowserTracingConfig['tracingOrigins']
	private urlBlocklist: string[]

	constructor(config: CustomTraceContextPropagatorConfig) {
		super()

		this.highlightEndpoints = [
			config.backendUrl,
			`${config.otlpEndpoint}/v1/traces`,
			`${config.otlpEndpoint}/v1/logs`,
			`${config.otlpEndpoint}/v1/metrics`,
		]
		this.tracingOrigins = config.tracingOrigins
		this.urlBlocklist = config.urlBlocklist
	}

	inject(
		context: api.Context,
		carrier: unknown,
		setter: api.TextMapSetter,
	): void {
		const span = api.trace.getSpan(context)
		if (!span || !(span as any).attributes) {
			return
		}

		const url = getUrlFromSpan(span as unknown as ReadableSpan)
		if (typeof url === 'string') {
			const shouldRecord = shouldRecordRequest(
				url,
				this.highlightEndpoints,
				this.tracingOrigins,
				this.urlBlocklist,
			)

			if (!shouldRecord) {
				span.setAttribute(RECORD_ATTRIBUTE, false) // used later to avoid additional processing
			}

			const shouldTrace = shouldNetworkRequestBeTraced(
				url,
				this.tracingOrigins ?? [],
				this.urlBlocklist,
			)
			if (!shouldTrace) {
				return // return early to prevent headers from being injected
			}
		}

		super.inject(context, carrier, setter)
	}
}

export const BROWSER_TRACER_NAME = 'highlight-browser'
export const BROWSER_METER_NAME = BROWSER_TRACER_NAME
export const getTracer = () => {
	return providers.tracerProvider?.getTracer(BROWSER_TRACER_NAME)
}
export const getMeter = () => {
	return providers.meterProvider?.getMeter(BROWSER_METER_NAME)
}

export const getActiveSpan = () => {
	return api.trace.getActiveSpan()
}

export const getActiveSpanContext = () => {
	return api.context.active()
}

/**
 * Exports pending spans (including logs) and metrics; resolves once those exports finish.
 * Never rejects: a failed or timed-out export is logged.
 */
export const flush = async () => {
	const flushProvider = (provider?: { forceFlush(): Promise<void> }) =>
		provider?.forceFlush().catch((error) => {
			sdkLog('warn', 'OTEL flush failed', error)
		})
	await Promise.all([
		flushProvider(providers.tracerProvider),
		flushProvider(providers.meterProvider),
	])
}

export const shutdown = async () => {
	if (unloadListenerCleanup) {
		unloadListenerCleanup()
		unloadListenerCleanup = undefined
	}
	if (xhrRequestCaptureCleanup) {
		xhrRequestCaptureCleanup()
		xhrRequestCaptureCleanup = undefined
	}
	if (fetchRequestBodyCaptureCleanup) {
		fetchRequestBodyCaptureCleanup()
		fetchRequestBodyCaptureCleanup = undefined
	}
	await Promise.allSettled([
		(async () => {
			if (providers.tracerProvider) {
				await providers.tracerProvider.shutdown()
				providers.tracerProvider = undefined
			} else {
				sdkLog(
					'warn',
					'OTEL shutdown called without initialized tracerProvider.',
				)
			}
		})(),
		(async () => {
			if (providers.meterProvider) {
				await providers.meterProvider.shutdown()
				providers.meterProvider = undefined
			} else {
				sdkLog(
					'warn',
					'OTEL shutdown called without initialized meterProvider.',
				)
			}
		})(),
	])
}

const graphQLOperationAttributes = (body: unknown): api.Attributes => {
	const gql = parseGraphQLOperation(body)
	const attributes: api.Attributes = {}
	if (gql?.name) {
		attributes['graphql.operation.name'] = gql.name
	}
	if (gql?.type) {
		attributes['graphql.operation.type'] = gql.type
	}
	return attributes
}

/**
 * Attaches a request body that only became readable after the span's other
 * request attributes were set: the copy `installFetchRequestBodyCapture`
 * stashed for a `fetch(new Request(...))` call. Does for that body what
 * `enhanceSpanWithHttpRequestAttributes` does for an `init.body`: GraphQL
 * operation tags, then the recorded (redacted, size-limited) body. Written
 * with Object.assign because span.setAttribute is a no-op once the span has
 * ended, which it usually has by the time the copy resolves.
 */
export const applyCapturedRequestBodyAttributes = (
	span: api.Span,
	body: string,
	headers: RequestInit['headers'] | undefined,
	networkRecordingOptions?: NetworkRecordingOptions,
) => {
	if (!(span as any).attributes) {
		return
	}
	const attributes = (span as unknown as ReadableSpan).attributes
	Object.assign(attributes, graphQLOperationAttributes(body))
	if (networkRecordingOptions?.recordHeadersAndBody) {
		Object.assign(attributes, {
			'http.request.body': getBodyThatShouldBeRecorded(
				body,
				networkRecordingOptions.networkBodyKeysToRedact,
				networkRecordingOptions.bodyKeysToRecord,
				normalizeHeaders(headers),
			),
		})
	}
}

export const enhanceSpanWithHttpRequestAttributes = (
	span: api.Span,
	body: unknown,
	headers:
		| Headers
		| RequestInit['headers']
		| { [key: string]: string }
		| ReturnType<XMLHttpRequest['getAllResponseHeaders']>
		| undefined,
	networkRecordingOptions?: NetworkRecordingOptions,
) => {
	if (!(span as any).attributes) {
		return
	}
	const readableSpan = span as unknown as ReadableSpan
	const url = getUrlFromSpan(readableSpan)
	const sanitizedUrl = sanitizeUrl(url)
	const sanitizedUrlObject = safeParseUrl(sanitizedUrl)

	// Bodies and headers arrive in many shapes (FormData, URLSearchParams,
	// Blob, ArrayBuffer, Headers instance, tuple array, XHR stash). Reduce
	// them to a string and a plain object; OTel drops non-primitive values.
	const requestBody = normalizeRequestBody(body)
	const requestHeaders = normalizeHeaders(headers)

	// Tag GraphQL requests with operation attributes; the span name is left as
	// the low-cardinality OTel default and the UI formats the display name.
	span.setAttributes(graphQLOperationAttributes(requestBody ?? body))

	span.setAttributes({
		'highlight.type': 'http.request',
		[SemanticAttributes.SEMATTRS_HTTP_URL]: sanitizedUrl, // overwrite with sanitized version
		[SemanticAttributes.ATTR_URL_FULL]: sanitizedUrl,
		[SemanticAttributes.ATTR_URL_PATH]: sanitizedUrlObject.pathname,
		[SemanticAttributes.ATTR_URL_QUERY]: sanitizedUrlObject.search,
	})

	// Emit each query param as its own dotted attribute so the backend's
	// hlog.FormatAttributes handles them as a nested attribute map natively.
	span.setAttributes(
		convertSearchParamsToOtelAttributes(
			sanitizedUrlObject.searchParams,
			'url.query_params',
		),
	)

	if (networkRecordingOptions?.recordHeadersAndBody) {
		if (requestBody !== undefined) {
			span.setAttribute(
				'http.request.body',
				getBodyThatShouldBeRecorded(
					requestBody,
					networkRecordingOptions.networkBodyKeysToRedact,
					networkRecordingOptions.bodyKeysToRecord,
					requestHeaders,
				),
			)
		}

		const sanitizedHeaders = sanitizeHeaders(
			networkRecordingOptions.networkHeadersToRedact ?? [],
			requestHeaders,
			networkRecordingOptions.headerKeysToRecord,
		)

		const headerAttributes = convertHeadersToOtelAttributes(
			sanitizedHeaders,
			'http.request.header',
		)
		span.setAttributes(headerAttributes)
	}
}

export const parseXhrResponseHeaders = (
	headerString: string,
): { [key: string]: string } => {
	const headers: { [key: string]: string } = {}
	if (headerString) {
		headerString
			.trim()
			.split(/[\r\n]+/)
			.forEach((line) => {
				const parts = line.split(': ')
				const header = parts.shift()
				if (header) {
					headers[header] = parts.join(': ')
				}
			})
	}
	return headers
}

/**
 * Converts headers object to OpenTelemetry semantic convention format.
 * Headers are set as individual attributes with the pattern:
 * - http.request.header.<lowercase-name>: value (or [value1, value2] if multiple)
 * - http.response.header.<lowercase-name>: value (or [value1, value2] if multiple)
 *
 * According to OTel spec, header values should be arrays when they contain
 * comma-separated values. Single values remain as strings for simpler querying.
 *
 * @param headers - Object with header key-value pairs
 * @param prefix - Either 'http.request.header' or 'http.response.header'
 * @returns Object with OTel semantic convention attribute names
 */
export const convertHeadersToOtelAttributes = (
	headers: { [key: string]: string },
	prefix: 'http.request.header' | 'http.response.header',
): { [key: string]: string | string[] } => {
	const attributes: { [key: string]: string | string[] } = {}

	Object.entries(headers).forEach(([key, value]) => {
		const normalizedKey = key.toLowerCase().replace(/_/g, '-')
		const attributeName = `${prefix}.${normalizedKey}`
		const values = splitHeaderValue(normalizedKey, value)

		// Handle duplicate header keys (same header appearing multiple times)
		if (attributes[attributeName]) {
			const existing = attributes[attributeName]

			if (Array.isArray(existing)) {
				attributes[attributeName] = [...existing, ...values]
			} else {
				attributes[attributeName] = [existing, ...values]
			}
		} else {
			attributes[attributeName] = values.length === 1 ? values[0] : values
		}
	})

	return attributes
}

/**
 * Converts URL query params to OpenTelemetry attributes with dotted keys.
 * Each param becomes its own attribute (`<prefix>.<name>`), so the backend's
 * `hlog.FormatAttributes` flattens them natively into a nested attribute map
 * without needing to JSON-parse a stringified blob.
 *
 * Repeated keys (`?foo=1&foo=2`) become array-valued attributes — single
 * values stay as strings to keep simple equality queries working.
 */
export const convertSearchParamsToOtelAttributes = (
	searchParams: URLSearchParams,
	prefix: string,
): { [key: string]: string | string[] } => {
	const attributes: { [key: string]: string | string[] } = {}

	for (const [key, value] of searchParams.entries()) {
		const attributeName = `${prefix}.${key}`
		const existing = attributes[attributeName]
		if (existing === undefined) {
			attributes[attributeName] = value
		} else if (Array.isArray(existing)) {
			existing.push(value)
		} else {
			attributes[attributeName] = [existing, value]
		}
	}

	return attributes
}

/**
 * HTTP headers that are explicitly defined as comma-separated lists
 * per RFC 7231 and related specifications. Only these headers should
 * be split by comma. Other headers (especially date headers like
 * Date, Last-Modified, Expires) contain commas as part of their value
 * and should NOT be split.
 *
 * @see https://www.rfc-editor.org/rfc/rfc7231
 * @see https://www.rfc-editor.org/rfc/rfc7230#section-3.2.6
 */
const COMMA_SEPARATED_HEADERS = new Set([
	'accept',
	'accept-charset',
	'accept-encoding',
	'accept-language',
	'accept-ranges',
	'allow',
	'cache-control',
	'connection',
	'content-encoding',
	'content-language',
	'expect',
	'if-match',
	'if-none-match',
	'pragma',
	'proxy-authenticate',
	'te',
	'trailer',
	'transfer-encoding',
	'upgrade',
	'vary',
	'via',
	'warning',
	'www-authenticate',
	'access-control-allow-headers',
	'access-control-allow-methods',
	'access-control-expose-headers',
	'access-control-request-headers',
])

/**
 * Splits a header value by commas if the header is defined as comma-separated.
 * Headers like Date, Last-Modified, Expires contain commas in RFC 7231 date
 * format (e.g., "Mon, 01 Jan 2024 12:00:00 GMT") and should NOT be split.
 *
 * @param headerName - The lowercase header name
 * @param value - The header value string
 * @returns Array of values (single element for non-comma-separated headers)
 */
export const splitHeaderValue = (
	headerName: string,
	value: string,
): string[] => {
	// Only split headers that are explicitly defined as comma-separated lists
	if (!COMMA_SEPARATED_HEADERS.has(headerName)) {
		return [value]
	}

	// Split by comma and trim whitespace from each value
	return value
		.split(',')
		.map((v) => v.trim())
		.filter((v) => v.length > 0)
}

const enhanceSpanWithHttpResponseAttributes = (
	span: api.Span,
	responseHeaders: { [key: string]: string },
	responseBody: string,
	networkRecordingOptions: NetworkRecordingOptions,
) => {
	span.setAttribute('http.response.body', responseBody)

	const sanitizedResponseHeaders = sanitizeHeaders(
		networkRecordingOptions.networkHeadersToRedact ?? [],
		responseHeaders,
		networkRecordingOptions.headerKeysToRecord,
	)

	const headerAttributes = convertHeadersToOtelAttributes(
		sanitizedResponseHeaders,
		'http.response.header',
	)
	span.setAttributes(headerAttributes)
}

/**
 * Runs the user-provided requestResponseSanitizer on span attributes,
 * matching the behavior of the session replay network listener path.
 * If the sanitizer returns null, marks the span as not-to-record.
 */
const applyRequestResponseSanitizer = (
	span: api.Span,
	sanitizer: NonNullable<NetworkRecordingOptions['requestResponseSanitizer']>,
) => {
	const readableSpan = span as unknown as ReadableSpan
	const attrs = readableSpan.attributes

	// Reconstruct headers from otel span attributes
	const requestHeaders: Record<string, string> = {}
	const responseHeaders: Record<string, string> = {}
	for (const [key, value] of Object.entries(attrs)) {
		if (key.startsWith('http.request.header.')) {
			requestHeaders[key.slice('http.request.header.'.length)] =
				String(value)
		}
		if (key.startsWith('http.response.header.')) {
			responseHeaders[key.slice('http.response.header.'.length)] =
				String(value)
		}
	}

	const url =
		(attrs[SemanticAttributes.ATTR_URL_FULL] as string) ??
		(attrs[SemanticAttributes.SEMATTRS_HTTP_URL] as string) ??
		''

	let pair: RequestResponsePair = {
		request: {
			sessionSecureID: '',
			id: '',
			url,
			verb:
				((attrs['http.request.method'] ??
					attrs[
						SemanticAttributes.SEMATTRS_HTTP_METHOD
					]) as string) ?? 'GET',
			headers: requestHeaders,
			body: (attrs['http.request.body'] as string) ?? '',
		},
		response: {
			status: Number(
				attrs[SemanticAttributes.ATTR_HTTP_RESPONSE_STATUS_CODE] ??
					attrs[SemanticAttributes.SEMATTRS_HTTP_STATUS_CODE] ??
					0,
			),
			headers: responseHeaders,
			body: (attrs['http.response.body'] as string) ?? '',
		},
		urlBlocked: false,
	}

	// JSON.parse bodies so the user sees objects (matches session replay behavior)
	let stringifyRequestBody = true
	try {
		pair.request.body = JSON.parse(pair.request.body)
	} catch {
		stringifyRequestBody = false
	}
	let stringifyResponseBody = true
	try {
		pair.response.body = JSON.parse(pair.response.body)
	} catch {
		stringifyResponseBody = false
	}

	let sanitized: RequestResponsePair | null
	try {
		sanitized = sanitizer(pair)
	} catch {
		return // sanitizer threw, keep original attributes
	}

	if (!sanitized) {
		// Use Object.assign because span.setAttribute is a no-op
		// on ended spans (the async promise runs after span.end()).
		Object.assign((span as unknown as ReadableSpan).attributes, {
			[RECORD_ATTRIBUTE]: false,
		})
		return
	}

	// Stringify back if we parsed earlier
	if (stringifyRequestBody && sanitized.request?.body) {
		sanitized.request.body = JSON.stringify(sanitized.request.body)
	}
	if (stringifyResponseBody && sanitized.response?.body) {
		sanitized.response.body = JSON.stringify(sanitized.response.body)
	}

	// Write back sanitized values via Object.assign because
	// span.setAttribute is a no-op on ended spans.
	Object.assign((span as unknown as ReadableSpan).attributes, {
		'http.request.body': sanitized.request.body ?? '',
		'http.response.body': sanitized.response.body ?? '',
	})
}

const shouldRecordRequest = (
	url: string,
	highlightEndpoints: string[],
	tracingOrigins: BrowserTracingConfig['tracingOrigins'],
	urlBlocklist: string[],
) => {
	const shouldRecordHeaderAndBody = !urlBlocklist?.some((blockedUrl) =>
		url.toLowerCase().includes(blockedUrl),
	)
	if (!shouldRecordHeaderAndBody) {
		return false
	}

	return shouldNetworkRequestBeRecorded(
		url,
		highlightEndpoints,
		tracingOrigins,
	)
}

const assignDocumentDurations = (span: api.Span) => {
	if (!(span as any).events) {
		return
	}
	const readableSpan = span as unknown as ReadableSpan
	const events = readableSpan.events

	const durations_ns = {
		unload: calculateDuration('unloadEventStart', 'unloadEventEnd', events),
		dom_interactive: calculateDuration(
			'fetchStart',
			'domInteractive',
			events,
		),
		dom_content_loaded: calculateDuration(
			'domContentLoadedEventStart',
			'domContentLoadedEventEnd',
			events,
		),
		dom_complete: calculateDuration('fetchStart', 'domComplete', events),
		load_event: calculateDuration('loadEventStart', 'loadEventEnd', events),
		document_load: calculateDuration('fetchStart', 'loadEventEnd', events),
		first_paint: calculateDuration('fetchStart', 'firstPaint', events),
		first_contentful_paint: calculateDuration(
			'fetchStart',
			'firstContentfulPaint',
			events,
		),
		domain_lookup: calculateDuration(
			'domainLookupStart',
			'domainLookupEnd',
			events,
		),
		connect: calculateDuration('connectStart', 'connectEnd', events),
		request: calculateDuration('requestStart', 'requestEnd', events),
		response: calculateDuration('responseStart', 'responseEnd', events),
	}
	const integrations = otelConfig?.getIntegrations?.() ?? []
	if (durations_ns.document_load !== undefined) {
		for (const _integration of integrations) {
			_integration.recordGauge(otelConfig?.sessionSecureId ?? '', {
				name: LD_METRIC_NAME_DOCUMENT_LOAD,
				value: durations_ns.document_load / 1e6,
			})
		}
	}

	Object.entries(durations_ns).forEach(([key, value]) => {
		if (value !== undefined) {
			span.setAttribute(`timings.${key}.ns`, value)
			span.setAttribute(
				`timings.${key}.readable`,
				humanizeDuration(value),
			)
		}
	})
}

type TimeEvent = {
	name: string
	time: [number, number] // seconds since epoch, nano seconds
}

function calculateDuration(
	startEventName: string,
	endEventName: string,
	events: TimeEvent[],
) {
	const startEvent = events.find((e) => e.name === startEventName)
	const endEvent = events.find((e) => e.name === endEventName)

	if (!startEvent || !endEvent) {
		return undefined
	}

	const startNs = startEvent.time[0] * 1e9 + startEvent.time[1]
	const endNs = endEvent.time[0] * 1e9 + endEvent.time[1]
	return endNs - startNs
}

export const assignResourceFetchDurations = (
	span: api.Span,
	resource: PerformanceResourceTiming,
) => {
	// The backend tells API calls from static assets by this, and otherwise
	// has to guess from the file extension.
	if (resource.initiatorType) {
		span.setAttribute('initiator_type', resource.initiatorType)
	}

	const durations = {
		domain_lookup:
			(resource.domainLookupEnd - resource.domainLookupStart) * 1e6,
		connect: (resource.connectEnd - resource.connectStart) * 1e6,
		request: (resource.responseEnd - resource.requestStart) * 1e6,
		response: (resource.responseEnd - resource.responseStart) * 1e6,
	}

	Object.entries(durations).forEach(([key, value]) => {
		span.setAttribute(`timings.${key}.ns`, value)
		span.setAttribute(`timings.${key}.readable`, humanizeDuration(value))
	})
}

// Transform a raw value to a human readable string with nanosecond precision.
// Use the highest unit that results in a value greater than 1.
const humanizeDuration = (nanoseconds: number): string => {
	const microsecond = 1000
	const millisecond = microsecond * 1000
	const second = millisecond * 1000
	const minute = second * 60
	const hour = minute * 60

	if (nanoseconds >= hour) {
		const hours = nanoseconds / hour
		return `${Number(hours.toFixed(1))}h`
	} else if (nanoseconds >= minute) {
		const minutes = nanoseconds / minute
		return `${Number(minutes.toFixed(1))}m`
	} else if (nanoseconds >= second) {
		const seconds = nanoseconds / second
		return `${Number(seconds.toFixed(1))}s`
	} else if (nanoseconds >= millisecond) {
		const milliseconds = nanoseconds / millisecond
		return `${Number(milliseconds.toFixed(1))}ms`
	} else if (nanoseconds >= microsecond) {
		const microseconds = nanoseconds / microsecond
		return `${Number(microseconds.toFixed(1))}µs`
	} else {
		return `${Number(nanoseconds.toFixed(1))}ns`
	}
}

export const getCorsUrlsPattern = (
	tracingOrigins: BrowserTracingConfig['tracingOrigins'],
): PropagateTraceHeaderCorsUrls => {
	if (tracingOrigins === true) {
		return [
			/localhost/,
			/^\//,
			buildLocationHostPattern(window.location.host),
		]
	} else if (Array.isArray(tracingOrigins)) {
		return tracingOrigins.map((pattern) =>
			typeof pattern === 'string' ? new RegExp(pattern) : pattern,
		)
	}

	return /^$/ // Match nothing if tracingOrigins is false or undefined
}

const getUrlFromSpan = (span: ReadableSpan) => {
	if (span.attributes[SemanticAttributes.ATTR_URL_FULL]) {
		return span.attributes[SemanticAttributes.ATTR_URL_FULL] as string
	}

	return span.attributes[SemanticAttributes.SEMATTRS_HTTP_URL] as string
}
