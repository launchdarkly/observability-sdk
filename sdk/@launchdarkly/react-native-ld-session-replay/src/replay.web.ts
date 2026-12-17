import WebRecord, { LDRecord } from '@launchdarkly/session-replay';
import {
  _toWebRecordOptions as toWebRecordOptions,
  _webBackendUrl as webBackendUrl,
  type LDClientMin,
  type LDPlugin,
} from '@launchdarkly/observability-react-native';
import type {
  LDContext,
  LDPluginEnvironmentMetadata,
  LDPluginMetadata,
} from '@launchdarkly/js-sdk-common';
import type { Hook } from '@launchdarkly/react-native-client-sdk';
import {
  fallbackObservabilityOptions,
  normalizeReplayOptions,
  type SessionReplayOptions,
} from './options';

// Web (react-native-web): session replay is the browser SDK, `@launchdarkly/session-replay`.

const MOBILE_KEY_REQUIRED_MESSAGE =
  'Session replay requires a non-empty mobile key. Provide metadata.sdkKey or metadata.mobileKey when initializing the LaunchDarkly client.';

let configured:
  | { isEnabled: boolean; key: string; options: SessionReplayOptions }
  | undefined;
let recorderBooted = false;

// Uploads go to the observability backend, like on iOS and Android. The deprecated replay
// `backendUrl` applies only when no observability is configured.
function recordOptions(options: SessionReplayOptions) {
  return toWebRecordOptions(
    normalizeReplayOptions(options),
    webBackendUrl() ?? fallbackObservabilityOptions(options).backendUrl
  );
}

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
  configured = { isEnabled: options.isEnabled !== false, key, options };
  return Promise.resolve();
}

// Booted on the first start, not in configureSessionReplay: the `Observability` plugin, whose
// backend replay uploads to, is often created after configureSessionReplay is called.
function bootConfiguredRecorder(): void {
  if (!configured || recorderBooted) return;
  recorderBooted = true;
  new WebRecord({
    ...recordOptions(configured.options),
    manualStart: true,
  }).getHooks?.({
    sdk: { name: '@launchdarkly/session-replay-react-native', version: '' },
    sdkKey: configured.key,
  } as any);
}

export async function initializeSessionReplay(): Promise<void> {
  if (configured?.isEnabled) {
    bootConfiguredRecorder();
    await LDRecord.start();
  }
}

export async function startSessionReplay(): Promise<void> {
  bootConfiguredRecorder();
  await LDRecord.start();
}

export async function stopSessionReplay(): Promise<void> {
  await LDRecord.stop();
}

class SessionReplayPluginAdapter implements LDPlugin {
  private web?: InstanceType<typeof WebRecord>;

  constructor(private readonly options: SessionReplayOptions = {}) {}

  // Created on first use, not in the constructor: apps often create this plugin before the
  // `Observability` plugin, whose backend it uploads to.
  private recorder(): InstanceType<typeof WebRecord> {
    if (!this.web) {
      this.web = new WebRecord(recordOptions(this.options));
    }
    return this.web;
  }

  getMetadata(): LDPluginMetadata {
    return {
      name: 'session-replay-react-native',
    };
  }

  // The browser plugin initializes here, before `register`, from the metadata credential.
  getHooks(metadata: LDPluginEnvironmentMetadata): Hook[] {
    return (this.recorder().getHooks?.(metadata as any) ??
      []) as unknown as Hook[];
  }

  register(client: LDClientMin, metadata: LDPluginEnvironmentMetadata): void {
    this.recorder().register(client as any, metadata as any);
  }
}

export function createSessionReplayPlugin(
  options: SessionReplayOptions = {}
): LDPlugin {
  return new SessionReplayPluginAdapter(options);
}
