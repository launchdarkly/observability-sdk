import type { RecordOptions } from '@launchdarkly/session-replay'
import type { SessionReplayOptions } from '../api/SessionReplayOptions'

/** `data-ld-mask` / `data-ld-unmask`, rendered by react-native-web from `dataSet`. */
export const WEB_MASK_SELECTOR = '[data-ld-mask]'

// The backend the web `Observability` plugin or `initStandalone` reports to. Session replay
// uploads there too, so both plugins target the same environment.
let observabilityBackendUrl: string | undefined

export function setWebBackendUrl(backendUrl: string): void {
	observabilityBackendUrl = backendUrl
}

/** The observability backend, or `undefined` when no web observability is configured. */
export function webBackendUrl(): string | undefined {
	return observabilityBackendUrl
}

function testIdSelector(ids: string[]): string[] {
	return ids.map((id) => `[data-testid="${id.replace(/["\\]/g, '\\$&')}"]`)
}

/**
 * Maps the React Native session replay options onto the web SDK's `RecordOptions`. Native-only
 * settings (`sampleRate`, `captureMode`, `frameRate`, `scale`, `imageQuality`, `minimumAlpha`,
 * `maskWebViews`, `unmaskTestIDs`) have no web equivalent and are ignored.
 * @param backendUrl Where replay uploads; unset keeps the web SDK's default.
 */
export function toWebRecordOptions(
	options: SessionReplayOptions,
	backendUrl?: string,
): RecordOptions {
	const privacy = options.privacy ?? {}
	const maskTextInputs = privacy.maskTextInputs ?? true
	const blockSelectors = [
		WEB_MASK_SELECTOR,
		...testIdSelector(privacy.maskTestIDs ?? []),
		...(privacy.maskImages ? ['img'] : []),
	]
	return {
		...(options.serviceName ? { serviceName: options.serviceName } : {}),
		...(backendUrl ? { backendUrl } : {}),
		privacySetting: privacy.maskLabels
			? 'strict'
			: maskTextInputs
				? 'default'
				: 'none',
		maskAllInputs: maskTextInputs,
		blockSelector: blockSelectors.join(', '),
		// A disabled recorder is attached but only starts on `startSessionReplay()`.
		...(options.isEnabled === false ? { manualStart: true } : {}),
	}
}
