import {
	Hook,
	ReactNativeLDClient,
	LDPluginEnvironmentMetadata,
	LDPluginMetadata,
} from '@launchdarkly/react-native-client-sdk'

// Plugin interface types for React Native LaunchDarkly SDK integration
// getContext stays optional so existing callers and plugins that pass a
// minimal client remain type-compatible; telemetry is then explicitly
// unattributed. The React Native LDClient always provides it.
export interface LDClientMin {
	getContext?: ReactNativeLDClient['getContext']
}

export interface LDPlugin {
	getMetadata(): LDPluginMetadata
	register(
		client: LDClientMin,
		environmentMetadata: LDPluginEnvironmentMetadata,
	): void
	getHooks?(metadata: LDPluginEnvironmentMetadata): Hook[]
}
