import type { LDContext } from '@launchdarkly/js-sdk-common';

// Mirrors escapeKey() in LDObserveContext.kt (observability-android)
function escapeContextKey(key: string): string {
  return key.replace(/%/g, '%25').replace(/:/g, '%3A');
}

// Mirrors SessionReplayHook.afterIdentify() in SessionReplayHook.kt (observability-android)
export function contextKeysFromContext(
  context: LDContext
): Record<string, string> {
  const keys: Record<string, string> = {};
  if (!('kind' in context)) {
    // Legacy LDUser — no 'kind' field, implicitly 'user'
    keys.user = context.key;
    return keys;
  }
  if (context.kind === 'multi') {
    for (const [kindName, value] of Object.entries(context)) {
      if (kindName !== 'kind' && typeof value === 'object' && value !== null) {
        keys[kindName] = (value as { key: string }).key;
      }
    }
    return keys;
  }
  keys[context.kind] = context.key as string;
  return keys;
}

// Mirrors LDObserveContext.fullyQualifiedKey in LDObserveContext.kt (observability-android)
export function canonicalKeyFromContext(context: LDContext): string {
  if (!('kind' in context)) {
    // Legacy LDUser
    return context.key;
  }
  if (context.kind === 'multi') {
    const entries: Array<[string, string]> = [];
    for (const [kindName, value] of Object.entries(context)) {
      if (kindName !== 'kind' && typeof value === 'object' && value !== null) {
        entries.push([kindName, (value as { key: string }).key]);
      }
    }
    // Sort by kind name only, matching LDObserveContext.fullyQualifiedKey in (observability-android)
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return entries.map(([k, v]) => `${k}:${escapeContextKey(v)}`).join(':');
  }
  if (context.kind === 'user') {
    return context.key;
  }
  return `${context.kind}:${escapeContextKey(context.key as string)}`;
}
