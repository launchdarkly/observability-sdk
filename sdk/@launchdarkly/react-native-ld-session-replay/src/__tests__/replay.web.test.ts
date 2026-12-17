import { _webBackendUrl } from '@launchdarkly/observability-react-native';
import WebRecord, { LDRecord } from '@launchdarkly/session-replay';
import {
  configureSessionReplay,
  createSessionReplayPlugin,
} from '../replay.web';

jest.mock('@launchdarkly/session-replay', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    getHooks: jest.fn(() => []),
    register: jest.fn(),
  })),
  LDRecord: { start: jest.fn(), stop: jest.fn() },
}));

jest.mock('@launchdarkly/observability-react-native', () => ({
  _webBackendUrl: jest.fn(),
  _toWebRecordOptions: (_options: unknown, backendUrl?: string) =>
    backendUrl ? { backendUrl } : {},
}));

const webBackendUrl = _webBackendUrl as jest.Mock;
const recorder = WebRecord as unknown as jest.Mock;
const metadata = { sdk: { name: 'test', version: '' }, sdkKey: 'mob-key' };

beforeEach(() => {
  jest.clearAllMocks();
  webBackendUrl.mockReturnValue(undefined);
});

describe('web session replay backend', () => {
  it('reads the Observability backend when the client initializes plugins, not at creation', () => {
    const plugin = createSessionReplayPlugin();
    // The Observability plugin is often created after the replay plugin.
    webBackendUrl.mockReturnValue('https://pub.staging.example.com');

    plugin.getHooks?.(metadata as any);

    expect(recorder).toHaveBeenCalledTimes(1);
    expect(recorder).toHaveBeenCalledWith({
      backendUrl: 'https://pub.staging.example.com',
    });
  });

  it('prefers the Observability backend over the deprecated replay backendUrl', () => {
    webBackendUrl.mockReturnValue('https://pub.staging.example.com');
    createSessionReplayPlugin({
      backendUrl: 'https://pub.old.example.com',
    }).getHooks?.(metadata as any);

    expect(recorder).toHaveBeenCalledWith({
      backendUrl: 'https://pub.staging.example.com',
    });
  });

  it('uses the deprecated replay backendUrl without observability', () => {
    createSessionReplayPlugin({
      backendUrl: 'https://pub.old.example.com',
    }).getHooks?.(metadata as any);

    expect(recorder).toHaveBeenCalledWith({
      backendUrl: 'https://pub.old.example.com',
    });
  });
});

describe('configureSessionReplay', () => {
  // `configureSessionReplay` keeps module state, so each test loads a fresh copy.
  function freshReplay(): typeof import('../replay.web') {
    let replay!: typeof import('../replay.web');
    jest.isolateModules(() => {
      replay = require('../replay.web');
    });
    return replay;
  }

  it('reads the Observability backend when replay starts, not when configured', async () => {
    const replay = freshReplay();
    await replay.configureSessionReplay('mob-key');
    expect(recorder).not.toHaveBeenCalled();

    // The Observability plugin is created after configureSessionReplay.
    webBackendUrl.mockReturnValue('https://pub.staging.example.com');
    await replay.initializeSessionReplay();

    expect(recorder).toHaveBeenCalledTimes(1);
    expect(recorder).toHaveBeenCalledWith({
      backendUrl: 'https://pub.staging.example.com',
      manualStart: true,
    });
    expect(LDRecord.start).toHaveBeenCalledTimes(1);
  });

  it('boots the recorder once across starts', async () => {
    const replay = freshReplay();
    await replay.configureSessionReplay('mob-key', { isEnabled: false });
    await replay.initializeSessionReplay();
    expect(recorder).not.toHaveBeenCalled();
    expect(LDRecord.start).not.toHaveBeenCalled();

    await replay.startSessionReplay();
    await replay.stopSessionReplay();
    await replay.startSessionReplay();

    expect(recorder).toHaveBeenCalledTimes(1);
    expect(LDRecord.start).toHaveBeenCalledTimes(2);
  });

  it('still rejects an empty mobile key', async () => {
    await expect(configureSessionReplay(' ')).rejects.toThrow(
      'non-empty mobile key'
    );
  });
});
