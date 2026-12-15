import WebObserve, {
	LDObserve as WebLDObserve,
} from '@launchdarkly/observability'
import type { ReactNativeOptions } from '../api/Options'
import { resolveOptions } from './resolveOptions'
import type { SessionReplayOptions } from '../api/SessionReplayOptions'
import { toWebObserveOptions } from '../web/webOptions'
import { toWebRecordOptions } from '../web/webRecordOptions'
import { SDK_VERSION } from '../version'
import { ObservabilityClient } from './ObservabilityClient'

/**
 * Web `LDObserve.initStandalone`. The browser plugins initialize from `getHooks`, so they are
 * booted with plugin metadata carrying the credential. Session replay is loaded on demand so apps
 * that never use it don't bundle it.
 */
export async function createStandaloneClient(
	mobileKey: string,
	observability: ReactNativeOptions,
	replay: SessionReplayOptions | undefined,
): Promise<ObservabilityClient> {
	const metadata = {
		sdk: {
			name: '@launchdarkly/observability-react-native',
			version: SDK_VERSION,
		},
		sdkKey: mobileKey,
	} as any
	new WebObserve(toWebObserveOptions(observability)).getHooks?.(metadata)
	const attributes = resolveOptions('', observability).resourceAttributes
	if (Object.keys(attributes).length) {
		WebLDObserve.setAttributes(attributes)
	}
	if (replay) {
		try {
			const { default: WebRecord } =
				await import('@launchdarkly/session-replay')
			new WebRecord(toWebRecordOptions(replay)).getHooks?.(metadata)
		} catch (error) {
			console.warn(
				'[LDObserve] Session replay on web needs @launchdarkly/session-replay; replay is disabled.',
				error,
			)
		}
	}
	return new ObservabilityClient(mobileKey, observability)
}
