import type { Attributes, AttributeValue, HrTime } from '@opentelemetry/api'
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base'
import type { AnalyticsOptions } from '../api/ObservabilityOptions'
import { LogSeverity } from '../api/ObservabilityOptions'
import type { ReactNativeOptions } from '../api/Options'
import type {
	PrivacyOptions,
	SessionReplayCaptureMode,
	SessionReplayOptions,
} from '../api/SessionReplayOptions'
import type { InstrumentationManagerOptions } from '../client/resolveOptions'
import { DEFAULT_UPLOAD_INTERVAL_MILLIS } from '../constants/telemetry'

/** Wire shapes sent to the native module; see `NativeLDObservabilityReactNative.ts`. */
export type WireObservabilityOptions = {
	isEnabled: boolean
	serviceName: string
	serviceVersion?: string
	otlpEndpoint: string
	backendUrl: string
	contextFriendlyName?: string
	attributes: Record<string, AttributeValue>
	customHeaders: Record<string, string>
	sessionBackgroundTimeoutMillis?: number
	logsApiLevel: number
	debug: boolean
	metricsEnabled: boolean
	traces: { includeErrors: boolean; includeSpans: boolean }
	analytics: Required<AnalyticsOptions>
	instrumentation: { launchTimes: boolean; crashReporting: boolean }
	persistence: { isEnabled: boolean; maxBytes?: number }
	uploadIntervalMillis: number
}

export type WireSessionReplayOptions = {
	isEnabled: boolean
	serviceName?: string
	sampleRate: number
	captureMode: SessionReplayCaptureMode
	frameRate: number
	scale: number
	imageQuality: number
	privacy: Required<PrivacyOptions>
}

export type WireSpan = {
	name: string
	traceId: string
	spanId: string
	parentSpanId: string
	startTimeSeconds: number
	endTimeSeconds: number
	statusCode: number
	attributes: Attributes
	events: Array<{ name: string; attributes: Attributes }>
}

const INVALID_SPAN_ID = '0000000000000000'

export function toWireObservabilityOptions(
	options: ReactNativeOptions,
	resolved: InstrumentationManagerOptions,
	extraAttributes: Attributes,
): WireObservabilityOptions {
	// Only explicitly configured customHeaders: the native SDK adds its own project header.
	const sessionBackgroundTimeout =
		options.sessionBackgroundTimeout ?? options.sessionTimeout
	return {
		isEnabled: options.isEnabled ?? true,
		serviceName: resolved.serviceName,
		// Unset keeps the native default, the host app's version.
		...(options.serviceVersion
			? { serviceVersion: options.serviceVersion }
			: {}),
		otlpEndpoint: resolved.otlpEndpoint,
		backendUrl: resolved.backendUrl,
		...(typeof options.contextFriendlyName === 'string'
			? { contextFriendlyName: options.contextFriendlyName }
			: {}),
		attributes: compactAttributes({
			...extraAttributes,
			...resolved.resourceAttributes,
		}),
		customHeaders: { ...(options.customHeaders ?? {}) },
		...(sessionBackgroundTimeout !== undefined
			? { sessionBackgroundTimeoutMillis: sessionBackgroundTimeout }
			: {}),
		logsApiLevel: resolved.logsApiLevel ?? LogSeverity.trace,
		debug: resolved.debug,
		metricsEnabled: !resolved.disableMetrics,
		traces: {
			includeErrors: !resolved.disableErrorTracking,
			includeSpans: !resolved.disableTraces,
		},
		analytics: {
			taps: options.analytics?.taps ?? true,
			views: options.analytics?.views ?? true,
			trackEvents: options.analytics?.trackEvents ?? true,
			appLifecycle: options.analytics?.appLifecycle ?? true,
			appLaunch: options.analytics?.appLaunch ?? true,
		},
		instrumentation: {
			launchTimes: options.instrumentation?.launchTimes ?? true,
			crashReporting: options.instrumentation?.crashReporting ?? false,
		},
		persistence: {
			isEnabled: options.persistence
				? (options.persistence.isEnabled ?? true)
				: false,
			// Unset keeps the native default, 5 MB.
			...(options.persistence?.maxBytes !== undefined
				? { maxBytes: options.persistence.maxBytes }
				: {}),
		},
		// React Native's own default (5 s), not the native one (1.5 s), so upgraded apps keep their cadence.
		uploadIntervalMillis:
			resolved.uploadIntervalMillis > 0
				? resolved.uploadIntervalMillis
				: DEFAULT_UPLOAD_INTERVAL_MILLIS,
	}
}

/** testIDs that `<LDMask>` / `<LDUnmask>` from `@launchdarkly/session-replay-react-native` render. */
export const LD_INTERNAL_MASK_TEST_ID = '__LD_INTERNAL_MASK__'
export const LD_INTERNAL_UNMASK_TEST_ID = '__LD_INTERNAL_UNMASK__'

function withSentinel(sentinel: string, ids: string[] | undefined): string[] {
	return [sentinel, ...(ids ?? []).filter((id) => id !== sentinel)]
}

/** Every native replay start goes through here, so `<LDMask>` / `<LDUnmask>` always apply. */
export function toWireSessionReplayOptions(
	options: SessionReplayOptions,
): WireSessionReplayOptions {
	const privacy = options.privacy ?? {}
	return {
		isEnabled: options.isEnabled ?? true,
		...(options.serviceName ? { serviceName: options.serviceName } : {}),
		sampleRate: options.sampleRate ?? 1.0,
		captureMode: options.captureMode ?? 'image',
		frameRate: options.frameRate ?? 1.0,
		scale:
			options.scale !== undefined && options.scale > 0
				? options.scale
				: 1.0,
		imageQuality: options.imageQuality ?? 0.3,
		privacy: {
			maskTextInputs: privacy.maskTextInputs ?? true,
			maskWebViews: privacy.maskWebViews ?? false,
			maskLabels: privacy.maskLabels ?? false,
			maskImages: privacy.maskImages ?? false,
			minimumAlpha: privacy.minimumAlpha ?? 0.02,
			maskTestIDs: withSentinel(
				LD_INTERNAL_MASK_TEST_ID,
				privacy.maskTestIDs,
			),
			unmaskTestIDs: withSentinel(
				LD_INTERNAL_UNMASK_TEST_ID,
				privacy.unmaskTestIDs,
			),
		},
	}
}

function hrTimeToSeconds(time: HrTime): number {
	return time[0] + time[1] / 1e9
}

export function toWireSpan(span: ReadableSpan): WireSpan {
	const context = span.spanContext()
	const parentSpanId = span.parentSpanContext?.spanId
	return {
		name: span.name,
		traceId: context.traceId,
		spanId: context.spanId,
		parentSpanId:
			parentSpanId && parentSpanId !== INVALID_SPAN_ID
				? parentSpanId
				: '',
		startTimeSeconds: hrTimeToSeconds(span.startTime),
		endTimeSeconds: hrTimeToSeconds(span.endTime),
		statusCode: span.status.code,
		attributes: compactAttributes(span.attributes),
		events: span.events.map((event) => ({
			name: event.name,
			attributes: compactAttributes(event.attributes ?? {}),
		})),
	}
}

/** Drops `undefined`/`null` values, which the native bridges cannot carry. */
export function compactAttributes(
	attributes: Attributes,
): Record<string, AttributeValue> {
	const result: Record<string, AttributeValue> = {}
	for (const [key, value] of Object.entries(attributes)) {
		if (value !== undefined && value !== null) {
			result[key] = value
		}
	}
	return result
}

const SEVERITY_BY_LEVEL: Record<string, LogSeverity> = {
	trace: LogSeverity.trace,
	debug: LogSeverity.debug,
	info: LogSeverity.info,
	log: LogSeverity.info,
	warn: LogSeverity.warn,
	warning: LogSeverity.warn,
	error: LogSeverity.error,
	fatal: LogSeverity.fatal,
}

/** Maps a log level name (`'info'`, `'warn'`, ...) or severity number to an OpenTelemetry severity number. */
export function toSeverityNumber(level: string | number | undefined): number {
	if (typeof level === 'number') return level
	return (
		SEVERITY_BY_LEVEL[(level ?? 'info').toLowerCase()] ?? LogSeverity.info
	)
}

const LEVEL_BY_SEVERITY: Array<[number, string]> = [
	[LogSeverity.fatal, 'fatal'],
	[LogSeverity.error, 'error'],
	[LogSeverity.warn, 'warn'],
	[LogSeverity.info, 'info'],
	[LogSeverity.debug, 'debug'],
	[LogSeverity.trace, 'trace'],
]

/** Maps an OpenTelemetry severity number to its level name. */
export function toLevelName(severity: number): string {
	for (const [threshold, name] of LEVEL_BY_SEVERITY) {
		if (severity >= threshold) return name
	}
	return 'trace'
}
