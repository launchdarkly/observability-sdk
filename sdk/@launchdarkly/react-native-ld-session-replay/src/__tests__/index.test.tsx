import { _nativeObservability as native } from '@launchdarkly/observability-react-native';
import {
  afterIdentify,
  configureSessionReplay,
  createSessionReplayPlugin,
  initializeSessionReplay,
  LDClick,
  startSessionReplay,
  stopSessionReplay,
} from '../index';

jest.mock('@launchdarkly/observability-react-native', () => ({
  _nativeObservability: {
    isAvailable: jest.fn(() => true),
    setMobileKey: jest.fn(),
    configureReplay: jest.fn(() => true),
    start: jest.fn().mockResolvedValue({
      nativeVersion: '0.70.2',
      sessionId: 's1',
      alreadyStarted: false,
    }),
    startSessionReplay: jest.fn().mockResolvedValue(undefined),
    stopSessionReplay: jest.fn().mockResolvedValue(undefined),
    identify: jest.fn(),
  },
  // Identity, so assertions see the normalized Flutter-shaped options. The real conversion, which
  // also adds the LDMask / LDUnmask testIDs, is tested in observability-react-native.
  _toWireSessionReplayOptions: (options: unknown) => options,
  _LD_INTERNAL_MASK_TEST_ID: '__LD_INTERNAL_MASK__',
  _LD_INTERNAL_UNMASK_TEST_ID: '__LD_INTERNAL_UNMASK__',
}));

const mocked = native as unknown as Record<string, jest.Mock>;

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  jest.clearAllMocks();
  mocked.isAvailable!.mockReturnValue(true);
});

describe('configureSessionReplay', () => {
  it('rejects if key is empty', async () => {
    await expect(configureSessionReplay('')).rejects.toThrow();
  });

  it('rejects if key is whitespace', async () => {
    await expect(configureSessionReplay('   ')).rejects.toThrow();
  });

  it('rejects when the native module is not linked', async () => {
    mocked.isAvailable!.mockReturnValue(false);
    await expect(configureSessionReplay('mob-key-123')).rejects.toThrow(
      /native module/
    );
    expect(mocked.configureReplay).not.toHaveBeenCalled();
  });

  it('rejects when the native SDK already started without replay options', async () => {
    mocked.configureReplay!.mockReturnValueOnce(false);
    await expect(configureSessionReplay('mob-key-123')).rejects.toThrow(
      /already started/
    );
  });

  it('passes the mobile key and Flutter-shaped options to the native start', async () => {
    await configureSessionReplay('mob-key-123', {
      frameRate: 2,
      scale: 2.5,
      imageQuality: 0.75,
      sampleRate: 0.25,
      captureMode: 'viewHierarchy',
    });
    expect(mocked.setMobileKey).toHaveBeenCalledWith('mob-key-123');
    expect(mocked.configureReplay).toHaveBeenCalledWith(
      expect.objectContaining({
        frameRate: 2,
        scale: 2.5,
        imageQuality: 0.75,
        sampleRate: 0.25,
        captureMode: 'viewHierarchy',
        privacy: expect.objectContaining({
          maskTestIDs: [],
          unmaskTestIDs: [],
        }),
      }),
      {}
    );
  });

  it('passes the user mask lists to the native start', async () => {
    await configureSessionReplay('mob-key-123', {
      maskTestIDs: ['password'],
      unmaskTestIDs: ['safe'],
    });
    expect(mocked.configureReplay).toHaveBeenCalledWith(
      expect.objectContaining({
        privacy: expect.objectContaining({
          maskTestIDs: ['password'],
          unmaskTestIDs: ['safe'],
        }),
      }),
      {}
    );
  });

  it('folds the deprecated flat privacy fields into privacy, nested values winning', async () => {
    await configureSessionReplay('mob-key-123', {
      maskLabels: true,
      maskImages: true,
      minimumAlpha: 0.1,
      privacy: { maskImages: false, maskTestIDs: ['card'] },
      maskTestIDs: ['legacy'],
    });
    expect(mocked.configureReplay).toHaveBeenCalledWith(
      expect.objectContaining({
        privacy: expect.objectContaining({
          maskLabels: true,
          maskImages: false,
          minimumAlpha: 0.1,
          maskTestIDs: ['card', 'legacy'],
        }),
      }),
      {}
    );
  });

  it('uses the deprecated observability fields only as replay-only fallbacks', async () => {
    await configureSessionReplay('mob-key-123', {
      serviceName: 'svc',
      serviceVersion: '2.0.0',
      backendUrl: 'https://backend.example',
      otlpEndpoint: 'https://otlp.example',
    });
    expect(mocked.configureReplay).toHaveBeenCalledWith(expect.anything(), {
      serviceName: 'svc',
      serviceVersion: '2.0.0',
      backendUrl: 'https://backend.example',
      otlpEndpoint: 'https://otlp.example',
    });
  });
});

describe('afterIdentify', () => {
  const expectIdentify = (
    keys: Record<string, string>,
    canonicalKey: string,
    completed: boolean
  ) =>
    expect(mocked.identify).toHaveBeenCalledWith(keys, canonicalKey, completed);

  it('passes kind and key for a single-kind context', async () => {
    await afterIdentify({ kind: 'user', key: 'abc' }, true);
    expectIdentify({ user: 'abc' }, 'abc', true);
  });

  it('uses kind:key canonical key for non-user single-kind context', async () => {
    await afterIdentify({ kind: 'org', key: 'acme' }, true);
    expectIdentify({ org: 'acme' }, 'org:acme', true);
  });

  it('escapes colons and percent signs in keys', async () => {
    await afterIdentify({ kind: 'org', key: 'a:b%c' }, true);
    expectIdentify({ org: 'a:b%c' }, 'org:a%3Ab%25c', true);
  });

  it('passes all sub-context kind/key pairs for a multi-kind context', async () => {
    await afterIdentify(
      { kind: 'multi', org: { key: 'acme' }, user: { key: 'abc' } },
      true
    );
    expectIdentify({ org: 'acme', user: 'abc' }, 'org:acme:user:abc', true);
  });

  it('sorts by kind name, not by kind:key string', async () => {
    await afterIdentify(
      { 'kind': 'multi', 'org-team': { key: 'eng' }, 'org': { key: 'acme' } },
      true
    );
    expectIdentify(
      { 'org-team': 'eng', 'org': 'acme' },
      'org:acme:org-team:eng',
      true
    );
  });

  it('handles legacy LDUser with implicit user kind', async () => {
    await afterIdentify({ key: 'legacy-user' }, true);
    expectIdentify({ user: 'legacy-user' }, 'legacy-user', true);
  });

  it('passes completed=false through', async () => {
    await afterIdentify({ kind: 'user', key: 'abc' }, false);
    expectIdentify({ user: 'abc' }, 'abc', false);
  });
});

describe('LDClick', () => {
  it('carries the id to the native view via nativeID', () => {
    const element = LDClick({ id: 'checkout_button', children: null }) as any;
    expect(element.props.nativeID).toBe('checkout_button');
  });

  it('disables view flattening so the tag survives to native', () => {
    const element = LDClick({ id: 'checkout_button', children: null }) as any;
    expect(element.props.collapsable).toBe(false);
  });
});

describe('SessionReplayPluginAdapter', () => {
  const metadata = {
    sdk: { name: 'test', version: '0.0.0' },
    mobileKey: 'mob-key-123',
  };

  it('returns a hook from getHooks', () => {
    const hooks = createSessionReplayPlugin().getHooks!(metadata);
    expect(hooks).toHaveLength(1);
    expect(hooks[0]!.getMetadata().name).toBe('session-replay-react-native');
  });

  it('hook afterIdentify forwards the context to native', () => {
    const [hook] = createSessionReplayPlugin().getHooks!(metadata);
    hook!.afterIdentify!(
      { context: { kind: 'user', key: 'abc' } },
      {},
      { status: 'completed' }
    );
    expect(mocked.identify).toHaveBeenCalledWith({ user: 'abc' }, 'abc', true);
  });

  it('hook afterIdentify passes completed=false for shed status', () => {
    const [hook] = createSessionReplayPlugin().getHooks!(metadata);
    hook!.afterIdentify!(
      { context: { kind: 'user', key: 'abc' } },
      {},
      { status: 'shed' }
    );
    expect(mocked.identify).toHaveBeenCalledWith({ user: 'abc' }, 'abc', false);
  });

  it('configures replay synchronously on register, then starts the native SDK', async () => {
    const plugin = createSessionReplayPlugin({ frameRate: 4, sampleRate: 0.5 });
    plugin.register({}, metadata);

    // Synchronous, so the options join the single native start deferred by the observability plugin.
    expect(mocked.configureReplay).toHaveBeenCalledWith(
      expect.objectContaining({ frameRate: 4, sampleRate: 0.5 }),
      {}
    );

    await flushAsync();

    // The auto-start honors the configured isEnabled; startSessionReplay would force recording on.
    expect(mocked.start).toHaveBeenCalled();
    expect(mocked.startSessionReplay).not.toHaveBeenCalled();
  });

  it('does not force recording on when registered with isEnabled false', async () => {
    createSessionReplayPlugin({ isEnabled: false }).register({}, metadata);
    await flushAsync();

    expect(mocked.configureReplay).toHaveBeenCalledWith(
      expect.objectContaining({ isEnabled: false }),
      {}
    );
    expect(mocked.startSessionReplay).not.toHaveBeenCalled();
  });

  it('does nothing without a mobile key', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    createSessionReplayPlugin().register({}, { sdk: metadata.sdk });
    await flushAsync();

    expect(mocked.configureReplay).not.toHaveBeenCalled();
    expect(mocked.start).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('manual control', () => {
  it('initializeSessionReplay starts the native SDK', async () => {
    await initializeSessionReplay();
    expect(mocked.start).toHaveBeenCalledTimes(1);
  });

  it('startSessionReplay starts recording without re-sending options', async () => {
    await startSessionReplay();
    expect(mocked.startSessionReplay).toHaveBeenCalledTimes(1);
    expect(mocked.configureReplay).not.toHaveBeenCalled();
  });

  it('stopSessionReplay stops recording', async () => {
    await stopSessionReplay();
    expect(mocked.stopSessionReplay).toHaveBeenCalledTimes(1);
  });
});
