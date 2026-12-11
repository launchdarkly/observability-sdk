import type { ReactNativeOptions } from '../api/Options'
import type { SessionReplayOptions } from '../api/SessionReplayOptions'
import { nativeObservability } from '../native/NativeObservability'
import { toWireSessionReplayOptions } from '../native/wire'
import { ObservabilityClient } from './ObservabilityClient'

/** Builds the client for `LDObserve.initStandalone`; the native start includes replay options. */
export async function createStandaloneClient(
	mobileKey: string,
	observability: ReactNativeOptions,
	replay: SessionReplayOptions | undefined,
): Promise<ObservabilityClient> {
	if (replay) {
		if (nativeObservability.isAvailable()) {
			nativeObservability.configureReplay(
				toWireSessionReplayOptions(replay),
			)
		} else {
			console.warn(
				'[LDObserve] Session replay needs the native module, which is not linked; replay is disabled.',
			)
		}
	}
	return new ObservabilityClient(mobileKey, observability)
}
