import {
	Hook,
	ReactNativeLDClient,
	LDPluginEnvironmentMetadata,
	LDPluginMetadata,
} from '@launchdarkly/react-native-client-sdk'

// Plugin interface types for React Native LaunchDarkly SDK integration
export type LDClientMin = Pick<ReactNativeLDClient, 'getContext'>

export interface LDPlugin {
	getMetadata(): LDPluginMetadata
	register(
		client: LDClientMin,
		environmentMetadata: LDPluginEnvironmentMetadata,
	): void
	getHooks?(metadata: LDPluginEnvironmentMetadata): Hook[]
}
