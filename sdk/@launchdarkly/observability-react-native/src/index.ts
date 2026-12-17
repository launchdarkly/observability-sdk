/**
 * This is the API reference for the LaunchDarkly Observability Plugin for React Native.
 *
 * In typical usage you will only need to instantiate the {@link Observability} plugin and pass it to the LaunchDarkly client during initialization.
 *
 * The settings for the observability plugins are defined by the {@link ReactNativeOptions} interface.
 *
 * The {@link LDObserve} singleton is used for manual tracking of events, metrics, and logs.
 * The singleton implements the {@link Observe} interface.
 *
 * # Quick Start
 * ```typescript
 * import {
 *  AutoEnvAttributes,
 *  LDProvider,
 *  ReactNativeLDClient,
 * } from '@launchdarkly/react-native-client-sdk';
 * import { Observability, LDObserve } from '@launchdarkly/observability-react-native'
 *
 * const client = new ReactNativeLDClient(
 *   mobileKey,
 *   AutoEnvAttributes.Enabled,
 *   {
 *      plugins: [
 *        new Observability({
 *          // Error handling is enabled by default for all error types
 *          // Optional configuration:
 *          errorHandling: {
 *            errorSampleRate: 1.0, // Default: 1.0 (capture all errors)
 *            beforeSend: (error, context) => {
 *              // Optional: filter errors before sending
 *              return error
 *            }
 *          }
 *        }),
 *      ]
 *  }
 * )
 * ```
 *
 * @packageDocumentation
 */

// Imported for documentation.
import { ReactNativeOptions } from './api/Options'
import { setupPlatform } from './setupPlatform'

setupPlatform()

export { LDObserve } from './sdk/LDObserve'
export type {
	Observe,
	RecordLogOptions,
	RecordExceptionOptions,
	StandaloneOptions,
} from './api/Observe'
export { Observability } from './plugin/observability'
export type { LDPlugin, LDClientMin } from './plugin/plugin'
export * from './api/index'
export { SDK_VERSION } from './version'

// Internal: shared with @launchdarkly/session-replay-react-native, which feeds its options into
// the same native start. Not part of the public API.
export {
	nativeObservability as _nativeObservability,
	MOBILE_KEY_REQUIRED_MESSAGE as _MOBILE_KEY_REQUIRED_MESSAGE,
} from './native/NativeObservability'
export {
	toWireSessionReplayOptions as _toWireSessionReplayOptions,
	LD_INTERNAL_MASK_TEST_ID as _LD_INTERNAL_MASK_TEST_ID,
	LD_INTERNAL_UNMASK_TEST_ID as _LD_INTERNAL_UNMASK_TEST_ID,
} from './native/wire'
export {
	toWebRecordOptions as _toWebRecordOptions,
	webBackendUrl as _webBackendUrl,
	WEB_MASK_SELECTOR as _WEB_MASK_SELECTOR,
} from './web/webRecordOptions'
