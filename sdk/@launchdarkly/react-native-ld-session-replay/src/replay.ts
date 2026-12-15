import {
  _nativeObservability as nativeObservability,
  _toWireSessionReplayOptions as toWireSessionReplayOptions,
  type LDClientMin,
  type LDPlugin,
} from '@launchdarkly/observability-react-native';
import type {
  LDContext,
  LDPluginEnvironmentMetadata,
  LDPluginMetadata,
} from '@launchdarkly/js-sdk-common';
import type {
  Hook,
  HookMetadata,
  IdentifySeriesContext,
  IdentifySeriesData,
  IdentifySeriesResult,
} from '@launchdarkly/react-native-client-sdk';
import { canonicalKeyFromContext, contextKeysFromContext } from './context';
import {
  fallbackObservabilityOptions,
  normalizeReplayOptions,
  withInternalSentinels,
  type SessionReplayOptions,
} from './options';

// iOS/Android: session replay runs in the native observability SDK that
// @launchdarkly/observability-react-native starts; this package only supplies its options.

const MOBILE_KEY_REQUIRED_MESSAGE =
  'Session replay requires a non-empty mobile key. Provide metadata.sdkKey or metadata.mobileKey when initializing the LaunchDarkly client.';

const NATIVE_MODULE_MISSING_MESSAGE =
  'Session replay needs the LDObservabilityReactNative native module from @launchdarkly/observability-react-native. Rebuild the app after installing it.';

const STARTED_WITHOUT_REPLAY_MESSAGE =
  'The native SDK already started without session replay options. Call configureSessionReplay() before the Observability plugin or LDObserve starts it.';

function configure(options: SessionReplayOptions): boolean {
  return nativeObservability.configureReplay(
    toWireSessionReplayOptions(
      withInternalSentinels(normalizeReplayOptions(options))
    ),
    fallbackObservabilityOptions(options)
  );
}

export function afterIdentify(
  context: LDContext,
  completed: boolean
): Promise<void> {
  nativeObservability.identify(
    contextKeysFromContext(context),
    canonicalKeyFromContext(context),
    completed
  );
  return Promise.resolve();
}

/**
 * Provides the mobile key and replay options for the native start. Call before
 * {@link initializeSessionReplay} or {@link startSessionReplay} when driving session replay by
 * hand instead of through {@link createSessionReplayPlugin}.
 */
export function configureSessionReplay(
  mobileKey: string,
  options: SessionReplayOptions = {}
): Promise<void> {
  const key = typeof mobileKey === 'string' ? mobileKey.trim() : '';
  if (!key) {
    return Promise.reject(new Error(MOBILE_KEY_REQUIRED_MESSAGE));
  }
  if (!nativeObservability.isAvailable()) {
    return Promise.reject(new Error(NATIVE_MODULE_MISSING_MESSAGE));
  }
  nativeObservability.setMobileKey(key);
  if (!configure(options)) {
    return Promise.reject(new Error(STARTED_WITHOUT_REPLAY_MESSAGE));
  }
  return Promise.resolve();
}

/**
 * Starts the native SDK, which starts recording only when the configured `isEnabled` is true.
 *
 * `createSessionReplayPlugin` calls this for you, so reach for it only when driving session
 * replay by hand and you want the configured `isEnabled` respected. To begin recording
 * regardless of it, use {@link startSessionReplay}.
 */
export async function initializeSessionReplay(): Promise<void> {
  await nativeObservability.start();
}

/**
 * Starts recording, starting the native SDK first if needed.
 *
 * Starts regardless of the configured `isEnabled`, which is what makes deferred recording work:
 * configure with `isEnabled: false`, then call this after login or wherever recording should
 * begin. Recording stays on until {@link stopSessionReplay}.
 *
 * `sampleRate` still applies. It is evaluated once per enable cycle, so a session that sampling
 * already excluded stays excluded until `stopSessionReplay()` resets the decision.
 */
export function startSessionReplay(): Promise<void> {
  return nativeObservability.startSessionReplay();
}

export function stopSessionReplay(): Promise<void> {
  return nativeObservability.stopSessionReplay();
}

class SessionReplayHook implements Hook {
  getMetadata(): HookMetadata {
    return { name: 'session-replay-react-native' };
  }

  afterIdentify(
    hookContext: IdentifySeriesContext,
    data: IdentifySeriesData,
    result: IdentifySeriesResult
  ): IdentifySeriesData {
    void afterIdentify(hookContext.context, result.status === 'completed');
    return data;
  }
}

class SessionReplayPluginAdapter implements LDPlugin {
  constructor(private readonly options: SessionReplayOptions = {}) {}

  getMetadata(): LDPluginMetadata {
    return {
      name: 'session-replay-react-native',
    };
  }

  getHooks(_metadata: LDPluginEnvironmentMetadata): Hook[] {
    return [new SessionReplayHook()];
  }

  register(_client: LDClientMin, metadata: LDPluginEnvironmentMetadata): void {
    const sdkKey = metadata.sdkKey || metadata.mobileKey || '';
    // Synchronous, so the options join the single native start that the observability plugin
    // (registered in the same tick) defers by a microtask.
    configureSessionReplay(sdkKey, this.options)
      .then(() => initializeSessionReplay())
      .catch((error) => {
        console.error(
          '[SessionReplay] Failed to initialize session replay:',
          error
        );
      });
  }
}

export function createSessionReplayPlugin(
  options: SessionReplayOptions = {}
): LDPlugin {
  return new SessionReplayPluginAdapter(options);
}
