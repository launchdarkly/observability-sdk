import { TurboModuleRegistry } from 'react-native'
import type { Spec } from './NativeLDObservabilityReactNative'

export type NativeBridge = Spec

let override: NativeBridge | null | undefined
let nativeModule: NativeBridge | null | undefined

/**
 * The native observability module, or `null` when it is not linked (Expo Go, a JS-only
 * test environment, or an app built before the module was installed).
 *
 * Looked up on first use rather than at import: react-native-web, including Expo's server
 * render, has no `TurboModuleRegistry`.
 */
export function getNativeBridge(): NativeBridge | null {
	if (override !== undefined) return override
	if (nativeModule === undefined) {
		try {
			// Covers the Legacy Architecture too: outside bridgeless mode, TurboModuleRegistry.get()
			// falls back to NativeModules[name] when there is no TurboModule proxy (React Native
			// >= 0.75, this package's minimum). No separate NativeModules lookup is needed.
			nativeModule =
				TurboModuleRegistry?.get<Spec>('LDObservabilityReactNative') ??
				null
		} catch {
			nativeModule = null
		}
	}
	return nativeModule
}

/** @internal Replaces the native module in tests; `undefined` restores the real one. */
export function _setNativeBridgeForTesting(
	bridge: NativeBridge | null | undefined,
): void {
	override = bridge
}
