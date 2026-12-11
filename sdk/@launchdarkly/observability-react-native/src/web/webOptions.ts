import type { ObserveOptions } from '@launchdarkly/observability'
import type { ReactNativeOptions } from '../api/Options'
import { resolveOptions } from '../client/resolveOptions'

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
