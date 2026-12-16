import type { ObserveOptions } from '@launchdarkly/observability'
import { LogSeverity, ObservabilityLogLevel } from '../api/ObservabilityOptions'
import type { ReactNativeOptions } from '../api/Options'
import { resolveOptions } from '../client/resolveOptions'

type ConsoleMethod = NonNullable<
	ObserveOptions['consoleMethodsToRecord']
>[number]

const CONSOLE_METHOD_SEVERITY: Record<ConsoleMethod, LogSeverity> = {
	assert: LogSeverity.error,
	count: LogSeverity.info,
	countReset: LogSeverity.info,
	debug: LogSeverity.debug,
	dir: LogSeverity.info,
	dirxml: LogSeverity.info,
	error: LogSeverity.error,
	group: LogSeverity.info,
	groupCollapsed: LogSeverity.info,
	groupEnd: LogSeverity.info,
	info: LogSeverity.info,
	log: LogSeverity.info,
	table: LogSeverity.info,
	time: LogSeverity.info,
	timeEnd: LogSeverity.info,
	timeLog: LogSeverity.info,
	trace: LogSeverity.trace,
	warn: LogSeverity.warn,
}

/** The browser SDK records console calls as logs; `logsApiLevel` picks which methods. */
function consoleRecording(
	options: ReactNativeOptions,
	level: ObservabilityLogLevel,
): Partial<ObserveOptions> {
	if (level === ObservabilityLogLevel.none) {
		return { disableConsoleRecording: true }
	}
	// Without an explicit level the browser SDK keeps its default of recording every method.
	if (options.logsApiLevel === undefined) return {}
	return {
		consoleMethodsToRecord: (
			Object.keys(CONSOLE_METHOD_SEVERITY) as ConsoleMethod[]
		).filter((method) => CONSOLE_METHOD_SEVERITY[method] >= level),
	}
}

/** Maps the React Native options onto the web SDK's `ObserveOptions`. */
export function toWebObserveOptions(
	options: ReactNativeOptions,
): ObserveOptions {
	const resolved = resolveOptions('', options)
	const friendlyName = options.contextFriendlyName
	const urlBlocklist = options.urlBlocklist
	return {
		serviceName: resolved.serviceName,
		...(options.serviceVersion ? { version: options.serviceVersion } : {}),
		backendUrl: resolved.backendUrl,
		otel: { otlpEndpoint: resolved.otlpEndpoint },
		...(options.tracingOrigins !== undefined
			? { tracingOrigins: options.tracingOrigins }
			: {}),
		...(options.networkRecording || urlBlocklist
			? {
					networkRecording: {
						...(options.networkRecording ?? {}),
						...(urlBlocklist ? { urlBlocklist } : {}),
					},
				}
			: {}),
		debug: resolved.debug,
		...consoleRecording(options, resolved.logsApiLevel),
		...(resolved.disableErrorTracking
			? { enableErrorRecording: false }
			: {}),
		...(resolved.disableMetrics ? { enableMetricsRecording: false } : {}),
		...(friendlyName !== undefined
			? {
					// The browser SDK types contexts with js-client-sdk-common; the shapes match.
					contextFriendlyName: (typeof friendlyName === 'function'
						? friendlyName
						: () => friendlyName) as NonNullable<
						ObserveOptions['contextFriendlyName']
					>,
				}
			: {}),
		productAnalytics: {
			clicks: options.analytics?.taps ?? true,
			pageViews: options.analytics?.views ?? true,
			trackEvents: options.analytics?.trackEvents ?? true,
		},
		...(options.flagExposureDedupeWindowMillis !== undefined
			? {
					flagExposureDedupeWindowMillis:
						options.flagExposureDedupeWindowMillis,
				}
			: {}),
		...(options.flagExposureDedupeMaxSize !== undefined
			? { flagExposureDedupeMaxSize: options.flagExposureDedupeMaxSize }
			: {}),
		// A disabled SDK is attached but never started, so nothing is recorded.
		...(options.isEnabled === false ? { manualStart: true } : {}),
	}
}
