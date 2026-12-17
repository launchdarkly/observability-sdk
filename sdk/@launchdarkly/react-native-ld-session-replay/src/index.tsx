// iOS/Android: replay options join the native observability SDK started by
// @launchdarkly/observability-react-native. Web: `replay.web.ts` and `components.web.tsx`
// delegate to the browser SDK, @launchdarkly/session-replay.
export {
  afterIdentify,
  configureSessionReplay,
  createSessionReplayPlugin,
  initializeSessionReplay,
  startSessionReplay,
  stopSessionReplay,
} from './replay';
export { LDClick, LDMask, LDUnmask } from './components';
export type { LDClickProps, LDMaskProps } from './components';
export type { SessionReplayOptions } from './options';
export type { PrivacyOptions } from '@launchdarkly/observability-react-native';
