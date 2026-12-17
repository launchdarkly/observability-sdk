import { _webBackendUrl } from '@launchdarkly/observability-react-native';
import WebRecord from '@launchdarkly/session-replay';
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

  it('routes configureSessionReplay to the Observability backend', async () => {
    webBackendUrl.mockReturnValue('https://pub.staging.example.com');
    await configureSessionReplay('mob-key');

    expect(recorder).toHaveBeenCalledWith({
      backendUrl: 'https://pub.staging.example.com',
      manualStart: true,
    });
  });
});
