import type { Spec } from './NativeLDObservabilityReactNative'

export type NativeBridge = Spec

/** There is no native module on web; the web build delegates to `@launchdarkly/observability`. */
export function getNativeBridge(): NativeBridge | null {
	return null
}

export function _setNativeBridgeForTesting(
	_bridge: NativeBridge | null | undefined,
): void {}
