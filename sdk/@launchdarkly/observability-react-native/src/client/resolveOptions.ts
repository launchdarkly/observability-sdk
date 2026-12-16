import {
	DEFAULT_FLAG_EXPOSURE_DEDUPE_MAX_SIZE,
	DEFAULT_FLAG_EXPOSURE_DEDUPE_WINDOW_MILLIS,
} from '@launchdarkly/observability-shared'
import type {
	ObservabilityLogLevel,
	ObservabilityOptions,
} from '../api/ObservabilityOptions'
import { ObservabilityLogLevel as LogLevel } from '../api/ObservabilityOptions'
import type { ReactNativeOptions } from '../api/Options'
import type { LDContext } from '@launchdarkly/js-sdk-common'
import { SESSION_RESUME_THRESHOLD_MS } from '../constants/sessions'
import {
	DEFAULT_MAX_BUFFER_SIZE,
	DEFAULT_UPLOAD_INTERVAL_MILLIS,
} from '../constants/telemetry'
import { DEFAULT_URL_BLOCKLIST } from '../listeners/network-listener/utils/network-sanitizer'

export const DEFAULT_SERVICE_NAME = 'launchdarkly-observability-react-native'
export const DEFAULT_BACKEND_URL =
	'https://pub.observability.app.launchdarkly.com'
export const DEFAULT_OTLP_ENDPOINT =
	'https://otel.observability.app.launchdarkly.com:4318'

type JsPipelineOptions = Omit<ReactNativeOptions, keyof ObservabilityOptions>

/**
 * Options after defaults and deprecated aliases are applied. The legacy `disable*` flags stay the
 * single switch the JS pipeline reads, so they are derived from the Flutter-shaped options too.
 */
export type InstrumentationManagerOptions = Required<JsPipelineOptions> & {
	projectId: string
	serviceName: string
	serviceVersion: string
	backendUrl: string
	otlpEndpoint: string
	customHeaders: Record<string, string>
	contextFriendlyName?: ObservabilityOptions['contextFriendlyName']
	logsApiLevel: ObservabilityLogLevel
	isEnabled: boolean
	disableScreenViews: boolean
	disableClicks: boolean
	// Only the `track` span: native still adds the session replay timeline event.
	disableTrackEvents: boolean
}

export function resolveOptions(
	sdkKey: string,
	options: ReactNativeOptions,
): InstrumentationManagerOptions {
	const disabled = options.isEnabled === false
	const logsApiLevel = disabled
		? LogLevel.none
		: (options.logsApiLevel ??
			(options.disableLogs ? LogLevel.none : LogLevel.trace))
	return {
		projectId: sdkKey,
		serviceName: options.serviceName ?? DEFAULT_SERVICE_NAME,
		backendUrl: options.backendUrl ?? DEFAULT_BACKEND_URL,
		otlpEndpoint: options.otlpEndpoint ?? DEFAULT_OTLP_ENDPOINT,
		serviceVersion: options.serviceVersion ?? '1.0.0',
		resourceAttributes: {
			...(options.resourceAttributes ?? {}),
			...(options.attributes ?? {}),
		},
		customHeaders: {
			// This is a newer method of connecting signals to an LD project.
			// Eventually will eliminate the need for the highlight.project_id attr.
			'X-LaunchDarkly-Project': sdkKey,
			...(options.customHeaders ?? {}),
		},
		sessionTimeout:
			options.sessionBackgroundTimeout ??
			options.sessionTimeout ??
			SESSION_RESUME_THRESHOLD_MS,
		debug: options.debug ?? false,
		disableErrorTracking:
			disabled ||
			options.traces?.includeErrors === false ||
			(options.disableErrorTracking ?? false),
		disableLogs: logsApiLevel === LogLevel.none,
		disableMetrics:
			disabled ||
			options.metricsEnabled === false ||
			(options.disableMetrics ?? false),
		disableTraces:
			disabled ||
			options.traces?.includeSpans === false ||
			(options.disableTraces ?? false),
		logsApiLevel,
		isEnabled: !disabled,
		disableScreenViews: disabled || options.analytics?.views === false,
		disableClicks: disabled || options.analytics?.taps === false,
		disableTrackEvents:
			disabled || options.analytics?.trackEvents === false,
		tracingOrigins: options.tracingOrigins ?? false,
		urlBlocklist: [
			...(options.urlBlocklist ?? []),
			...DEFAULT_URL_BLOCKLIST,
		],
		networkRecording: options.networkRecording ?? {},
		contextFriendlyName: options.contextFriendlyName,
		flagExposureDedupeWindowMillis:
			options.flagExposureDedupeWindowMillis ??
			DEFAULT_FLAG_EXPOSURE_DEDUPE_WINDOW_MILLIS,
		flagExposureDedupeMaxSize:
			options.flagExposureDedupeMaxSize ??
			DEFAULT_FLAG_EXPOSURE_DEDUPE_MAX_SIZE,
		maxBufferSize: options.maxBufferSize ?? DEFAULT_MAX_BUFFER_SIZE,
		uploadIntervalMillis:
			options.uploadIntervalMillis ?? DEFAULT_UPLOAD_INTERVAL_MILLIS,
	}
}

/** Resolves a `contextFriendlyName` option (string or function) for a context. */
export function friendlyNameFor(
	option: ObservabilityOptions['contextFriendlyName'],
	context: LDContext,
): string | undefined {
	if (typeof option === 'function') return option(context)
	return option || undefined
}
