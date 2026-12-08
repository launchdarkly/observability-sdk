import WebRecord, { LDRecord } from '@launchdarkly/session-replay';
import {
  _toWebRecordOptions as toWebRecordOptions,
  type LDClientMin,
  type LDPlugin,
} from '@launchdarkly/observability-react-native';
import type {
  LDContext,
  LDPluginEnvironmentMetadata,
  LDPluginMetadata,
} from '@launchdarkly/js-sdk-common';
import type { Hook } from '@launchdarkly/react-native-client-sdk';
import { normalizeReplayOptions, type SessionReplayOptions } from './options';

// Web (react-native-web): session replay is the browser SDK, `@launchdarkly/session-replay`.

const MOBILE_KEY_REQUIRED_MESSAGE =
  'Session replay requires a non-empty mobile key. Provide metadata.sdkKey or metadata.mobileKey when initializing the LaunchDarkly client.';

let configured: { isEnabled: boolean } | undefined;

/** The browser SDK reads identifies through its own client hooks. */
export function afterIdentify(
  _context: LDContext,
  _completed: boolean
): Promise<void> {
  return Promise.resolve();
}

/**
 * Boots the browser session replay SDK without a LaunchDarkly client. Recording starts with
 * {@link initializeSessionReplay} (when `isEnabled`) or {@link startSessionReplay}.
 */
export function configureSessionReplay(
  mobileKey: string,
  options: SessionReplayOptions = {}
): Promise<void> {
  const key = typeof mobileKey === 'string' ? mobileKey.trim() : '';
  if (!key) {
    return Promise.reject(new Error(MOBILE_KEY_REQUIRED_MESSAGE));
  }
  if (configured) return Promise.resolve();
  const replay = normalizeReplayOptions(options);
  configured = { isEnabled: replay.isEnabled !== false };
  new WebRecord({
    ...toWebRecordOptions(replay),
    manualStart: true,
  }).getHooks?.({
    sdk: { name: '@launchdarkly/session-replay-react-native', version: '' },
    sdkKey: key,
  } as any);
  return Promise.resolve();
}

export async function initializeSessionReplay(): Promise<void> {
  if (configured?.isEnabled) {
    await LDRecord.start();
  }
}

export async function startSessionReplay(): Promise<void> {
  await LDRecord.start();
}

export async function stopSessionReplay(): Promise<void> {
  await LDRecord.stop();
}

class SessionReplayPluginAdapter implements LDPlugin {
  private readonly web: InstanceType<typeof WebRecord>;

  constructor(options: SessionReplayOptions = {}) {
    this.web = new WebRecord(
      toWebRecordOptions(normalizeReplayOptions(options))
    );
  }

  getMetadata(): LDPluginMetadata {
    return {
      name: 'session-replay-react-native',
    };
  }

  // The browser plugin initializes here, before `register`, from the metadata credential.
  getHooks(metadata: LDPluginEnvironmentMetadata): Hook[] {
    return (this.web.getHooks?.(metadata as any) ?? []) as unknown as Hook[];
  }

  register(client: LDClientMin, metadata: LDPluginEnvironmentMetadata): void {
    this.web.register(client as any, metadata as any);
  }
}

export function createSessionReplayPlugin(
  options: SessionReplayOptions = {}
): LDPlugin {
  return new SessionReplayPluginAdapter(options);
}
