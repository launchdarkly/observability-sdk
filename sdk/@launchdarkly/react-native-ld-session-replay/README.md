# session-replay-react-native

session replay for react native

## Installation

```sh
npm install @launchdarkly/observability-react-native @launchdarkly/session-replay-react-native
```

With Yarn:

```sh
yarn add @launchdarkly/observability-react-native @launchdarkly/session-replay-react-native
```

## Supported React Native versions

The LaunchDarkly session replay plugin for React Native targets React Native
`0.75+`. Both the **New Architecture** and the **Legacy Architecture** (bridge /
`NativeModules`) are supported. The native module registers itself on whichever
architecture the host app uses, so no per-app configuration is required for the
module to load.

iOS builds need Xcode 26 or later; see
[`duplicate symbol` errors](#ios-duplicate-symbol-errors-on-xcode-16).

This package is JavaScript only. On iOS and Android, replay runs in the native module that ships
with `@launchdarkly/observability-react-native`, so that package is a required peer dependency.
Observability and replay share one native SDK and one `session.id`. On web (react-native-web), the
plugin delegates to the browser SDK, `@launchdarkly/session-replay`.

Expo (SDK `51+`) is supported as well — see [Expo](#expo) for setup and version
reporting.

## Usage

Use the session replay plugin with the LaunchDarkly React Native client:

```js
import {
  ReactNativeLDClient,
  AutoEnvAttributes,
} from '@launchdarkly/react-native-client-sdk';
import { createSessionReplayPlugin } from '@launchdarkly/session-replay-react-native';

import { Observability } from '@launchdarkly/observability-react-native';

const sessionReplay = createSessionReplayPlugin({
  isEnabled: true,
  privacy: {
    maskTextInputs: true,
    maskWebViews: true,
    maskLabels: true,
    maskImages: true,
  },
});

const client = new ReactNativeLDClient(
  'YOUR_LAUNCHDARKLY_MOBILE_KEY',
  AutoEnvAttributes.Enabled,
  { plugins: [new Observability({ serviceName: 'my-app' }), sessionReplay] }
);
```

The options match the Flutter SDK's `SessionReplayOptions`. The flat privacy fields
(`maskTextInputs`, `maskLabels`, `maskImages`, `maskWebViews`, `minimumAlpha`, `maskTestIDs`,
`unmaskTestIDs`) still work but are deprecated in favor of `privacy`; when both are set, the
`privacy` value wins.

Or use the imperative API:

```js
import {
  configureSessionReplay,
  startSessionReplay,
  stopSessionReplay,
} from '@launchdarkly/session-replay-react-native';

await configureSessionReplay('YOUR_LAUNCHDARKLY_MOBILE_KEY', {
  isEnabled: true,
});
await startSessionReplay();
// later: await stopSessionReplay();
```

Call `configureSessionReplay()` before the native SDK starts, that is, before the LaunchDarkly
client registers the `Observability` plugin or `LDObserve.initStandalone()` runs. Session replay
can't be added to a native SDK that is already running, so if it started without replay options the
promise rejects. If replay was already configured, a later call resolves but its options are ignored.
To record only later (for example after consent), configure session replay up front with
`isEnabled: false`, as in [Delaying recording](#delaying-recording).

## Delaying recording

`isEnabled` controls whether recording starts as soon as session replay initializes. Set it to
`false` to initialize without recording — native observability still starts, so signals such as
`click` spans keep flowing — and call `startSessionReplay()` when recording should begin, for
example after login:

```js
const plugin = createSessionReplayPlugin({ isEnabled: false });

// later, wherever recording should begin:
await startSessionReplay();
```

`startSessionReplay()` starts recording regardless of the configured `isEnabled`, and needs no
`configureSessionReplay()` call first. `stopSessionReplay()` is the only thing that stops it, and a
`startSessionReplay()` afterwards resumes.

Two things to know:

- **`sampleRate` still applies.** It is evaluated once per enable cycle, so a session that sampling
  already excluded stays excluded until `stopSessionReplay()` resets the decision.
- **Recording outlives a JS reload.** The native instance lives in the host process, so a soft/OTA
  reload that re-runs your plugin setup will not stop a recording that an earlier
  `startSessionReplay()` began. Call `stopSessionReplay()` if you need it off.

## Custom endpoints

By default observability and session replay report to LaunchDarkly's production
endpoints. To target a different environment (for example staging or a proxy),
set `otlpEndpoint` and/or `backendUrl` on the `Observability` plugin:

```js
new Observability({
  otlpEndpoint: 'https://otel.observability.app.launchdarkly.com:4318',
  backendUrl: 'https://pub.observability.app.launchdarkly.com',
});
```

`backendUrl` drives the session replay upload endpoint as well, so setting it
routes both observability and session replay to the same environment.

`otlpEndpoint`, `backendUrl` and `serviceVersion` on `createSessionReplayPlugin`
are deprecated. They apply only when no `Observability` plugin is registered.

## Capture and sampling options

These options control how often frames are captured, at what resolution and JPEG
quality, and whether this session is selected for recording. `frameRate`, `scale`,
`imageQuality` and `sampleRate` apply on **iOS and Android** only, and `captureMode` on **iOS** only. On web, see
[Web (react-native-web)](#web-react-native-web).

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `isEnabled` | `boolean` | `true` | Whether recording starts as soon as session replay initializes. `false` still initializes native session replay and observability; call `startSessionReplay()` to begin recording later. See [Delaying recording](#delaying-recording). |
| `captureMode` | `'image' \| 'viewHierarchy'` | `'image'` | **iOS only.** `'image'` records screenshots. `'viewHierarchy'` records the native views themselves and sends only what changes; text your privacy options leave visible is stored as readable text, and content that only exists as pixels shows as a placeholder. Android always records screenshots. |
| `frameRate` | `number` | `1.0` | Target capture rate in frames per second. |
| `scale` | `number` | `1.0` | Capture/export resolution multiplier (`1.0` = 1x / 160 DPI, `2.0` = 2x, etc.). Non-positive values are treated as `1.0`. |
| `imageQuality` | `number` | `0.3` | JPEG encoding quality of exported frames (`0.0` = lowest quality / smallest payload, `1.0` = highest quality / largest payload). Values outside that range are clamped by the native SDK. |
| `sampleRate` | `number` | `1.0` | Probability from `0.0` to `1.0` that replay starts when recording is turned on, whether by `isEnabled` or by `startSessionReplay()`. `0.0` never records; `1.0` always records. Evaluated once per enable cycle and reset when replay is stopped. |

```js
const plugin = createSessionReplayPlugin({
  isEnabled: true,
  frameRate: 2.0,
  scale: 1.0,
  imageQuality: 0.2,
  sampleRate: 0.25, // record roughly 25% of sessions
});
```

When a session is sampled out, `isEnabled` may stay `true` but no frames, interactions,
or identify payloads are exported for that enable cycle — matching native iOS and Android
behavior.

## Web (react-native-web)

On web, the plugin and `configureSessionReplay()` use the browser SDK,
`@launchdarkly/session-replay`, which records the page's DOM rather than screenshots. Uploads go
to the `backendUrl` of the `Observability` plugin.

- `isEnabled`, `startSessionReplay()` and `stopSessionReplay()` work as on iOS and Android.
- `sampleRate` is ignored: every session is recorded while recording is on. To sample on web,
  decide in your app whether to call `startSessionReplay()`, with `isEnabled: false`.
- `captureMode`, `frameRate`, `scale` and `imageQuality` are ignored; they configure native capture.
- Masking: `maskTextInputs`, `maskLabels`, `maskImages`, `maskTestIDs` and `<LDMask>` apply.
  `maskWebViews`, `minimumAlpha`, `unmaskTestIDs` and `<LDUnmask>` have no web equivalent and are
  ignored.

## Automatically captured lifecycle events

Registering the plugin initializes the native session replay / observability layer,
which auto-instruments **app lifecycle** on both iOS and Android. No extra wiring is
required — these spans are emitted alongside your other telemetry:

| Span | When | Notes |
| --- | --- | --- |
| `app_launch` | The native app **process** launches. | Carries `event.launch_type` (`relaunch` / `install` / `update`). This is a native process launch, distinct from a JS / OTA reload (see `app_reload` below). |
| `app_foreground` | The app enters the foreground (including resume from background). | `event.lifecycle_state = foreground`. |
| `app_background` | The app enters the background. | `event.lifecycle_state = background`. |

In addition, when the JavaScript runtime reloads **while the native process stays
alive** (a React Native soft reload or an OTA bundle reload) and the previous session
is still within the resume window, the observability SDK emits an `app_reload` span so
the session stays stitched together across the reload. A full cold start (the process
was terminated and relaunched, i.e. `app_launch` above) always begins a **new** session
rather than resuming the previous one.

See the [event taxonomy](../../../analytics-taxonomy.md) for the full `event.*` payload
of each event.

## Expo

Expo SDK `51+` is supported. Session replay runs in the **native module** shipped by
`@launchdarkly/observability-react-native`, so it does not run in **Expo Go** — use an
[Expo development build](https://docs.expo.dev/develop/development-builds/introduction/)
(`expo-dev-client`) or a standalone build from EAS Build / `expo prebuild`.

### Passing version information

On iOS and Android, `serviceVersion` defaults to the app's version
(`CFBundleShortVersionString` on iOS, `versionName` on Android), the same version users see in the
app store listing. Development and EAS builds need no setup. On web, and when observability falls
back to exporting from JavaScript (for example in Expo Go), it defaults to `'1.0.0'`.

To report the same version everywhere, read it with
[`expo-application`](https://docs.expo.dev/versions/latest/sdk/application/) and set it as
`serviceVersion` on the observability plugin:

```tsx
import * as Application from 'expo-application';
import { createSessionReplayPlugin } from '@launchdarkly/session-replay-react-native';
import { Observability } from '@launchdarkly/observability-react-native';

const serviceVersion =
  Application.nativeApplicationVersion ?? '1.0.0';

const observability = new Observability({
  serviceName: 'my-expo-app',
  serviceVersion,
});

const sessionReplay = createSessionReplayPlugin({ isEnabled: true });
```

`Application.nativeApplicationVersion` maps to the same `CFBundleShortVersionString` / `versionName`
values the native default uses.

### Over-the-air (OTA) updates

If you ship over-the-air updates with
[Expo Updates](https://docs.expo.dev/versions/latest/sdk/updates/), the native app
version stays fixed across updates, so pass the update identifiers as extra
`attributes` on the observability plugin to tell builds apart:

```tsx
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';

const observability = new Observability({
  serviceName: 'my-expo-app',
  serviceVersion: Application.nativeApplicationVersion ?? '1.0.0',
  attributes: {
    'ota.update_id': Updates.updateId ?? 'embedded',
    'ota.runtime_version': Updates.runtimeVersion ?? undefined,
  },
});
```

`Updates.updateId` identifies the running OTA bundle (`null` — shown here as
`'embedded'` — when the app runs the bundle shipped with the binary), and
`Updates.runtimeVersion` is the native-compatibility gate for OTA delivery.

## Masking sensitive content

### How the SDK decides what to mask

For each view, the SDK evaluates these rules in order and stops at the first that applies:

1. **Explicit masking (highest priority)**: is this view — or any of its ancestors — explicitly masked (wrapped in `<LDMask>`, or `testID` matched by `maskTestIDs`)?
   - **Yes**: the view is **masked**. This overrides everything below.
2. **Explicit unmasking**: is this view — or any of its ancestors — explicitly unmasked (wrapped in `<LDUnmask>`, or `testID` matched by `unmaskTestIDs`)?
   - **Yes**: the view is **unmasked**.
3. **Global configuration**: does the global privacy config (`maskTextInputs`, `maskLabels`, `maskImages`, `maskWebViews`, `minimumAlpha`) apply to this view?
   - **Yes**: the view follows the global config.

When two rules conflict at the same level, **masking wins over unmasking**.

### Global toggles by component type

Set on the plugin config; each affects every instance of that RN component across the app.

```ts
createSessionReplayPlugin({
  privacy: {
    maskTextInputs: true, // default — masks every <TextInput>
    maskLabels: false, // when true, masks every <Text>
    maskImages: false, // when true, masks every <Image>
    maskWebViews: false, // when true, masks every <WebView>
    minimumAlpha: 0.02, // mask views below this opacity (0.0–1.0); default 0.02
  },
});
```

### By `testID`

Name specific views to mask or unmask. Match is exact string equality — `'password'` matches `<View testID="password" />` but not `<View testID="password_field" />`.

```ts
createSessionReplayPlugin({
  privacy: {
    maskTestIDs: ['password', 'ssn'],
    unmaskTestIDs: ['greeting'],
  },
});
```

### Wrapper components

Redact a subtree without giving it a `testID`.

```tsx
import { LDMask, LDUnmask } from '@launchdarkly/session-replay-react-native';

<LDMask>
  <Text>account balance: $1,234</Text>
</LDMask>;

<LDUnmask>
  <Text>safe even when maskLabels is on</Text>
</LDUnmask>;
```

`<LDMask>` propagates to descendants and beats any `<LDUnmask>` further down the tree — once a subtree is wrapped in `<LDMask>`, nothing inside it can opt back in.

## Identifying tapped elements

Taps are captured natively and reported as `click` events. To reliably identify an element in
product analytics — regardless of layout, visible text, or A/B copy — give it a stable id.

Wrap it in `<LDClick>`:

```tsx
import { LDClick } from '@launchdarkly/session-replay-react-native';

<LDClick id="checkout.pay_button">
  <Button title="Pay" onPress={pay} />
</LDClick>;
```

`<LDClick>` reports the given `id` as `event.id` on the `click` event. A tap on any descendant
resolves to the nearest enclosing `<LDClick>` id, so wrapping a composite control tags the whole
thing. It also survives React Native view flattening and works with components that don't otherwise
expose a native view.

For a single element such as a `Button`, you can skip the wrapper and set React Native's built-in
`nativeID` prop directly:

```tsx
<Button title="Pay" nativeID="checkout.pay_button" onPress={pay} />
```

`nativeID` is carried to the native view by React Native itself (no extra setup), and the native SDK
reads it as `event.id`. Use `<LDClick>` when you instead want to tag a whole subtree, an element that
may be flattened away, or a component that doesn't forward `nativeID`.

The click id is a dedicated channel: unlike `testID`, it is not overloaded with e2e testing and is
never stripped by session-replay privacy masking. When an element also has a `testID`, the click id
(`<LDClick>` or `nativeID`) takes precedence for `event.id`.

## Upgrading from 0.25.x and earlier

Session replay now runs in the native module of `@launchdarkly/observability-react-native` instead
of its own, so observability and replay share one native SDK and one `session.id`.

- **Update both packages together.** This version needs `@launchdarkly/observability-react-native`
  0.23.0 or later.
- **Rebuild the app.** This package no longer ships native code. Run `pod install` and do a clean
  build. If your Podfile names the old `SessionReplayReactNative` pod (for example to set
  `:modular_headers`), remove it, or rename it to `LDObservabilityReactNative`. iOS builds need
  Xcode 26 or later.
- **Configure replay before the native SDK starts.** Passing `createSessionReplayPlugin()` in the
  client's `plugins` list handles this. If you call `configureSessionReplay()` yourself, call it
  before the client registers the `Observability` plugin or `LDObserve.initStandalone()` runs;
  afterwards it rejects. See [Usage](#usage).
- **`sessionId` is ignored.** The native SDK owns the session.
- **Option names.** The flat privacy fields (`maskTextInputs`, `maskLabels`, `maskImages`,
  `maskWebViews`, `minimumAlpha`, `maskTestIDs`, `unmaskTestIDs`) still work, but are deprecated in
  favor of `privacy`. `serviceVersion`, `otlpEndpoint` and `backendUrl` belong on the
  `Observability` plugin; here they apply only when no `Observability` plugin is registered.

## Troubleshooting

### Android: `generateCodegenArtifactsFromSchema` fails with `Cannot read properties of undefined (reading 'map')`

This crash originates inside React Native's own codegen
(`GenerateModuleJniCpp.js`), not in this package, and it indicates a **codegen
version mismatch in your app's dependency tree**: an older `@react-native/codegen`
parser produces a schema using the legacy `spec.properties` field, while the
generator from your app's React Native version reads `spec.methods`, so it
iterates `undefined`.

It is not caused by this module's spec (the spec generates cleanly on a single,
consistent codegen version). To fix it, deduplicate `@react-native/codegen` so a
single version — matching your app's React Native — is used for both parsing and
generation. For example, with Yarn:

```sh
yarn why @react-native/codegen   # find the duplicate/older copy
yarn dedupe @react-native/codegen
```

or pin a single version via a `resolutions` / `overrides` entry that matches your
React Native release, then reinstall and clean the Android build.

### iOS: `'LDObservabilityReactNative-Swift.h' file not found`

The native module (in `@launchdarkly/observability-react-native`) mixes Swift and
Objective-C++, so the pod must define a Clang module
for the Swift interop header to be generated. The podspec sets `DEFINES_MODULE`,
and the import is guarded with `__has_include` to work under both framework and
static-library linking. If you still hit this on an older toolchain, enable
modular headers for the pod in your `Podfile`:

```ruby
pod 'LDObservabilityReactNative', :modular_headers => true
# or, app-wide:
use_frameworks! :linkage => :static
```

### iOS: `Unable to find module dependency: 'LaunchDarklyObservability'`

The LaunchDarkly iOS SDK is a Swift package that the `LDObservabilityReactNative` pod adds
during `react_native_post_install`. Make sure your Podfile's `post_install` block calls
`react_native_post_install(installer, ...)`, run `pod install` again, and let Xcode finish
resolving packages (**File > Packages > Resolve Package Versions**) before building.

### iOS: `redefinition of module 'SessionReplayC'`

The pod avoids this by building into the shared products directory during `pod install`. If you
see it, make sure no later `post_install` step resets `CONFIGURATION_BUILD_DIR` for the
`LDObservabilityReactNative` target, then run `pod install` and clean the build folder.

### iOS: `duplicate symbol` errors on Xcode 16

Xcode 16 links the LaunchDarkly Swift package both into the `LDObservabilityReactNative` static
library and directly into the app, so linking fails with thousands of `duplicate symbol` errors
(for example in `<App>.debug.dylib`). Build with Xcode 26 or later; App Store uploads already
require it.

## Contributing

- [Development workflow](CONTRIBUTING.md#development-workflow)
- [Sending a pull request](CONTRIBUTING.md#sending-a-pull-request)
- [Code of conduct](CODE_OF_CONDUCT.md)

## License

MIT

---

Made with [create-react-native-library](https://github.com/callstack/react-native-builder-bob)
