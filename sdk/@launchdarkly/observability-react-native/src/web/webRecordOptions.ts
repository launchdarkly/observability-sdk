import type { RecordOptions } from '@launchdarkly/session-replay'
import type { SessionReplayOptions } from '../api/SessionReplayOptions'

/** `data-ld-mask` / `data-ld-unmask`, rendered by react-native-web from `dataSet`. */
export const WEB_MASK_SELECTOR = '[data-ld-mask]'

function testIdSelector(ids: string[]): string[] {
	return ids.map((id) => `[data-testid="${id.replace(/["\\]/g, '\\$&')}"]`)
}

/**
 * Maps the React Native session replay options onto the web SDK's `RecordOptions`. Native-only
 * settings (`sampleRate`, `frameRate`, `scale`, `imageQuality`, `minimumAlpha`, `maskWebViews`,
 * `unmaskTestIDs`) have no web equivalent and are ignored.
 */
export function toWebRecordOptions(
	options: SessionReplayOptions,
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
