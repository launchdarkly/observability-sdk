import WebObserve, {
	LDObserve as WebLDObserve,
} from '@launchdarkly/observability'
import type {
	LDPluginEnvironmentMetadata,
	LDPluginMetadata,
} from '@launchdarkly/js-sdk-common'
import type { Hook } from '@launchdarkly/react-native-client-sdk'
import type { LDClientMin, LDPlugin } from './plugin'
import type { ReactNativeOptions } from '../api/Options'
import { ObservabilityClient } from '../client/ObservabilityClient'
import { resolveOptions } from '../client/resolveOptions'
import { _LDObserve } from '../sdk/LDObserve'
import { toWebObserveOptions } from '../web/webOptions'

type WebPlugin = InstanceType<typeof WebObserve>

/**
 * On web (react-native-web) the plugin delegates to `@launchdarkly/observability`, the browser
 * SDK: it records flag evaluations, identifies, errors, network requests and web vitals, and
 * delivers them itself.
 */
export class Observability implements LDPlugin {
	private readonly web: WebPlugin

	constructor(private readonly _options?: ReactNativeOptions) {
		this.web = new WebObserve(toWebObserveOptions(_options ?? {}))
		const attributes = resolveOptions('', _options ?? {}).resourceAttributes
		if (Object.keys(attributes).length) {
			WebLDObserve.setAttributes(attributes)
		}
	}

	getMetadata(): LDPluginMetadata {
		return {
			name: '@launchdarkly/observability-react-native',
		}
	}

	register(client: LDClientMin, metadata: LDPluginEnvironmentMetadata): void {
		this.web.register(client as any, metadata as any)
		const sdkKey = metadata.sdkKey || metadata.mobileKey || ''
		_LDObserve._init(new ObservabilityClient(sdkKey, this._options || {}))
	}

	// The web plugin initializes its SDK here, before `register`, using the metadata credential.
	getHooks?(metadata: LDPluginEnvironmentMetadata): Hook[] {
		return (this.web.getHooks?.(metadata as any) ?? []) as unknown as Hook[]
	}
}
