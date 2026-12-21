import { Attributes, Context, createContextKey } from '@opentelemetry/api'
import type { LDContext } from '@launchdarkly/js-sdk-common'
import { getContextKeys } from '../constants/featureFlags'

export const CONTEXT_KEYS_ATTRIBUTE_PREFIX = 'context.contextKeys.'
export const EMPTY_CONTEXT_KEYS: Attributes = Object.freeze({})
// Carried to the start/emit processors for operations with an explicit snapshot.
export const contextKeysSnapshot = createContextKey('LaunchDarkly context keys')

export function readContextKeys(
	getContext?: () => LDContext | undefined,
): Attributes {
	const active = getContext?.()
	if (!active) return EMPTY_CONTEXT_KEYS

	return Object.freeze(
		Object.fromEntries(
			Object.entries(getContextKeys(active))
				.filter(([, key]) => typeof key === 'string')
				.map(([kind, key]) => [
					`${CONTEXT_KEYS_ATTRIBUTE_PREFIX}${kind}`,
					key,
				]),
		),
	)
}

export function getContextKeysSnapshot(ctx?: Context): Attributes | undefined {
	return ctx?.getValue(contextKeysSnapshot) as Attributes | undefined
}
