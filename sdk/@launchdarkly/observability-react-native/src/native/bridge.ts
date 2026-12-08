import NativeLDObservabilityReactNative, {
	type Spec,
} from './NativeLDObservabilityReactNative'

export type NativeBridge = Spec

let override: NativeBridge | null | undefined

/**
 * The native observability module, or `null` when it is not linked (Expo Go, a JS-only
 * test environment, or an app built before the module was installed).
 */
export function getNativeBridge(): NativeBridge | null {
	if (override !== undefined) return override
	return NativeLDObservabilityReactNative ?? null
}

/** @internal Replaces the native module in tests; `undefined` restores the real one. */
export function _setNativeBridgeForTesting(
	bridge: NativeBridge | null | undefined,
): void {
	override = bridge
}
