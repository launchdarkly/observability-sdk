# LaunchDarkly React Native Observability Plugin

[![NPM][o11y-sdk-npm-badge]][o11y-sdk-npm-link]
[![Actions Status][o11y-sdk-ci-badge]][o11y-sdk-ci]
[![NPM][o11y-sdk-dm-badge]][o11y-sdk-npm-link]
[![NPM][o11y-sdk-dt-badge]][o11y-sdk-npm-link]
[![Documentation](https://img.shields.io/static/v1?label=GitHub+Pages&message=API+reference&color=00add8)][o11y-docs-link]

**NB: APIs are subject to change until a 1.x version is released.**

## Installation

### Basic Installation

```bash
npm install @launchdarkly/observability-react-native
# or
yarn add @launchdarkly/observability-react-native
```

### iOS

CocoaPods trunk is read-only, so the LaunchDarkly iOS SDK is installed from its
[Swift package](https://github.com/launchdarkly/swift-launchdarkly-observability) rather than
as a pod. The `LDObservabilityReactNative` pod declares the package with React Native's
`spm_dependency`, so `pod install` adds it to the Pods project and Xcode resolves it on the
next build. This needs:

- React Native 0.75 or later.
- Xcode 26 or later. Xcode 16 links the Swift package into the app twice and fails with
  `duplicate symbol` errors.
- `react_native_post_install(installer, ...)` in your Podfile's `post_install` block. The
  React Native template and Expo prebuild already include it.

Static libraries (the default), `use_frameworks! :linkage => :static` and
`use_frameworks! :linkage => :dynamic` are all supported. You can ignore React Native's
`[SPM] WARNING!!! ... with static linking, this might cause linker errors` message during
`pod install`: the pod builds into the shared products directory so the package links
without duplicate module maps.

## Usage

```typescript
import { LDClient } from '@launchdarkly/react-native-client-sdk';
import { Observability } from '@launchdarkly/observability-react-native';

const client = new LDClient(
  mobileKey,
  user,
  {
    // ... other options
  },
  [
    new Observability({
      serviceName: 'my-react-native-app',
      serviceVersion: '1.0.0',
    })
  ]
);
```

### How telemetry is delivered

The SDK picks its pipeline by platform, like the LaunchDarkly Flutter SDK:

- **iOS and Android.** The package ships a native module that starts the LaunchDarkly iOS and
  Android observability SDKs. Spans you create in JavaScript are batched and handed to the
  native SDK. Logs, metrics, errors, `track` events, screen views and clicks are handed over too.
  The native SDK owns the session, sampling, buffering and delivery. It also records app launch,
  app lifecycle, and taps. The module works on both the New Architecture (TurboModules) and the
  Legacy Architecture (bridge).
- **Web (react-native-web).** The `browser` / `.web` entry point delegates to the browser SDK,
  `@launchdarkly/observability`.
- **No native module** (for example Expo Go, or a native start failure). The SDK falls back to
  exporting OTLP directly from JavaScript.

Session replay (`@launchdarkly/session-replay-react-native`) uses the same native module, so
registering both plugins starts one native SDK.

### Options

The options match the Flutter SDK's `ObservabilityOptions`:

```typescript
import {
  Observability,
  ObservabilityLogLevel,
} from '@launchdarkly/observability-react-native';

new Observability({
  serviceName: 'my-react-native-app',
  serviceVersion: '1.0.0',
  attributes: { team: 'mobile' },
  contextFriendlyName: (context) => context.email,
  logsApiLevel: ObservabilityLogLevel.warn,
  traces: { includeErrors: true, includeSpans: true },
  metricsEnabled: true,
  analytics: { taps: true, views: true, trackEvents: true, appLifecycle: true, appLaunch: true },
  instrumentation: { launchTimes: true, crashReporting: false },
});
```

The earlier option names still work but are deprecated:

| Deprecated | Use instead |
| --- | --- |
| `resourceAttributes` | `attributes` |
| `sessionTimeout` | `sessionBackgroundTimeout` |
| `disableErrorTracking: true` | `traces: { includeErrors: false }` |
| `disableTraces: true` | `traces: { includeSpans: false }` |

`disableLogs` and `disableMetrics` have been removed. They are ignored if passed, so logs and
metrics stay on: use `logsApiLevel: ObservabilityLogLevel.none` and `metricsEnabled: false`
instead.

### Keeping undelivered telemetry on disk

On iOS and Android the native SDK can store logs, traces and metrics it hasn't delivered yet, and
send them at the next launch. That way they survive a crash, the app being killed, or losing the
network. Persistence is off by default; turn it on with `persistence`:

```typescript
new Observability({
  // Stores up to 5 MB. Events past the cap are still delivered, from memory only.
  persistence: { maxBytes: 5_000_000 },
});
```

JavaScript hands spans to the native SDK in batches, so a span still waiting in a JavaScript batch
when the app dies is lost. Session replay is not stored. The option is ignored on web and when the
SDK falls back to exporting from JavaScript (no native module, for example in Expo Go).

### Logs, exceptions, screen views and clicks

```typescript
import { LDObserve, LogSeverity } from '@launchdarkly/observability-react-native';

LDObserve.recordLog('Checkout failed', {
  severity: LogSeverity.error,
  properties: { cartId: 'cart-7' },
});

LDObserve.recordException(error, { properties: { screen: 'checkout' } });

LDObserve.trackScreenView('Checkout', { screenClass: 'CheckoutScreen' });

LDObserve.trackClick({ id: 'checkout.pay_button', x: 120, y: 640 });
```

`recordLog(message, level, attributes)` and `recordError(error)` keep working. `LDObserve.nativeVersion`
returns the version of the native SDK. On web it is an empty string. `LDObserve.shutdown()` stops the
SDK and flushes pending telemetry.

`await LDObserve.flush()` exports pending telemetry without waiting for the next export interval. On
web, and when the SDK falls back to exporting from JavaScript, it resolves once the export requests
finish. On iOS and Android it hands the telemetry to the native SDK and asks it to send right away,
but resolves without waiting for the upload. On iOS the native SDK can only send early when session
replay is enabled.

### Without a LaunchDarkly client

`initStandalone` starts observability (and optionally session replay) without a feature flag client:

```typescript
await LDObserve.initStandalone('YOUR_MOBILE_KEY', {
  observability: { serviceName: 'my-react-native-app' },
  replay: { isEnabled: true },
});
```

On web, standalone session replay runs in the browser SDK, `@launchdarkly/session-replay`, which is
installed with this package.

### Attributes on all telemetry

Use `setAttributes` to tag every span, log, error and metric recorded after the
call with values known only at runtime, including network spans and flag
evaluation spans the SDK records automatically. `removeAttributes` (or a `null`
value) stops adding a key:

```typescript
import { LDObserve } from '@launchdarkly/observability-react-native';

LDObserve.setAttributes({ utm_campaign: 'spring_promo', utm_source: 'email' });

// Later:
LDObserve.removeAttributes(['utm_campaign']);
```

Attributes are kept in memory for the current app process only and are never
persisted, so set them again after the app restarts. Attributes passed to an
individual call take precedence, and keys in the SDK's own namespaces
(`highlight.*`, `context.contextKeys.*`, `launchdarkly.*`, `session.*`) are
ignored. Attributes are also added to metrics, where each distinct value creates
a new series, so avoid high-cardinality values such as user ids.

### Feature flag evaluation spans

By default, the plugin emits a `feature_flag` exposure span for each LaunchDarkly
flag evaluation. Identical evaluations (same flag key, value, variation, reason,
and context) within a **5-minute** window are deduplicated so frequent re-evals
do not flood traces. The window resets on `identify`. Value or context changes
still emit a new span immediately.

```typescript
new Observability({
  // Default is 5 minutes (300_000). Set to 0 to emit every evaluation.
  flagExposureDedupeWindowMillis: 300_000,
});
```

### Manual tracing

Use the `LDObserve` singleton to create spans by hand. `withSpan` runs your
callback inside a span and ends it automatically — even across `await`s, where
React Native only tracks the active context synchronously. Use `scope.child` to
parent nested spans off the captured context:

```typescript
import { LDObserve } from '@launchdarkly/observability-react-native';

await LDObserve.withSpan('LoadProducts', async (scope) => {
  scope.span.setAttribute('source', 'api');

  // `scope.child` parents off LoadProducts even after the await above.
  const products = await scope.child('FetchFromApi', async (fetchScope) => {
    const response = await fetch('https://api.example.com/products');
    fetchScope.span.setAttribute('http.status_code', response.status);
    return response.json();
  });

  scope.span.setAttribute('product_count', products.length);
});
```

### Using the OpenTelemetry API directly

If you prefer to follow the standard [OpenTelemetry JS](https://opentelemetry.io/docs/languages/js/)
documentation, or you need to hand a `Tracer` to a third-party library,
`LDObserve.getTracer()` returns an [`LDTracer`](https://launchdarkly.github.io/observability-sdk/sdk/@launchdarkly/observability-react-native/interfaces/LDTracer.html)
— a standard OpenTelemetry [`Tracer`](https://open-telemetry.github.io/opentelemetry-js/interfaces/_opentelemetry_api.Tracer.html)
plus the async-safe `withSpan` helper. It is wired to the same exporter and
sampler as the rest of the SDK. It is always safe to call — before the SDK
finishes initializing (or when `traces: { includeSpans: false }` is set) it returns a no-op tracer.

```typescript
import { LDObserve } from '@launchdarkly/observability-react-native';

const tracer = LDObserve.getTracer();

// Standard OpenTelemetry API
const span = tracer.startSpan('checkout');
span.setAttribute('cart.id', 'cart-7');
span.end();

// Async-safe nested spans (React Native) — same helper as LDObserve.withSpan
await tracer.withSpan('LoadProducts', async (scope) => {
  const products = await scope.child('FetchFromApi', async (fetchScope) => {
    const response = await fetch('https://api.example.com/products');
    fetchScope.span.setAttribute('http.status_code', response.status);
    return response.json();
  });
  scope.span.setAttribute('product_count', products.length);
});
```

> **Context propagation in React Native.** React Native tracks the active span
> only synchronously (there is no `AsyncLocalStorage`), so it is not restored
> after an `await`. Use `tracer.withSpan` / `scope.child` (or
> `LDObserve.withSpan`) for nested async work. See the
> [Tracing Guide](guides/tracing.md) for details.

## Upgrading from 0.22.x and earlier

Earlier versions exported everything from JavaScript. This version starts the native iOS and
Android SDKs, so:

- **Rebuild the app.** The package now contains a native module. Run `pod install` and rebuild the
  iOS and Android apps; a JavaScript reload doesn't load it. It needs React Native 0.75 or later
  (previously 0.70) and Xcode 26 or later, see [iOS](#ios). Without the native module, for example
  in Expo Go, the SDK exports from JavaScript as before.
- **Option names.** Your existing options keep working. Deprecated names are listed under
  [Options](#options) with their replacements.
- **`serviceVersion` default.** On iOS and Android it now defaults to the app's version
  (`CFBundleShortVersionString` on iOS, `versionName` on Android) instead of `'1.0.0'`. Web and the
  JavaScript fallback still default to `'1.0.0'`. Set `serviceVersion` if your dashboards filter on
  the old value.
- **Sessions.** On iOS and Android the native SDK owns the session and starts a new one after the
  app has been in the background for `sessionBackgroundTimeout`. `sessionTimeout` is used as that
  value when `sessionBackgroundTimeout` is unset.
- **`stop()` vs `shutdown()`.** `LDObserve.stop()` stops only the JavaScript side; on iOS and
  Android the native SDK keeps recording app lifecycle, taps and session replay. To stop
  everything, call `LDObserve.shutdown()`. It can't be restarted in the same app process.
- **Session replay.** Update `@launchdarkly/session-replay-react-native` at the same time; it now
  runs in this package's native module. See its
  [upgrade notes](../react-native-ld-session-replay/README.md#upgrading-from-025x-and-earlier).

## Guides

- [Tracing Guide](guides/tracing.md) — a cookbook of common tracing patterns (spans, nested operations, error handling, correlated logs, and end-to-end mobile-to-backend traces).

## About LaunchDarkly

- LaunchDarkly Observability provides a way to collect and send errors, logs, traces to LaunchDarkly. Correlate latency or exceptions with your releases to safely ship code.
- LaunchDarkly is a continuous delivery platform that provides feature flags as a service and allows developers to iterate quickly and safely. We allow you to easily flag your features and manage them from the LaunchDarkly dashboard. With LaunchDarkly, you can:
    - Roll out a new feature to a subset of your users (like a group of users who opt-in to a beta tester group), gathering feedback and bug reports from real-world use cases.
    - Gradually roll out a feature to an increasing percentage of users, and track the effect that the feature has on key metrics (for instance, how likely is a user to complete a purchase if they have feature A versus feature B?).
    - Turn off a feature that you realize is causing performance problems in production, without needing to re-deploy, or even restart the application with a changed configuration file.
    - Grant access to certain features based on user attributes, like payment plan (eg: users on the 'gold' plan get access to more features than users in the 'silver' plan).
    - Disable parts of your application to facilitate maintenance, without taking everything offline.
- LaunchDarkly provides feature flag SDKs for a wide variety of languages and technologies. Read [our documentation](https://docs.launchdarkly.com/sdk) for a complete list.
- Explore LaunchDarkly
    - [launchdarkly.com](https://www.launchdarkly.com/ 'LaunchDarkly Main Website') for more information
    - [docs.launchdarkly.com](https://docs.launchdarkly.com/ 'LaunchDarkly Documentation') for our documentation and SDK reference guides
    - [apidocs.launchdarkly.com](https://apidocs.launchdarkly.com/ 'LaunchDarkly API Documentation') for our API documentation
    - [blog.launchdarkly.com](https://blog.launchdarkly.com/ 'LaunchDarkly Blog Documentation') for the latest product updates

[o11y-sdk-ci-badge]: https://github.com/launchdarkly/observability-sdk/actions/workflows/turbo.yml/badge.svg
[o11y-sdk-ci]: https://github.com/launchdarkly/observability-sdk/actions/workflows/turbo.yml
[o11y-sdk-npm-badge]: https://img.shields.io/npm/v/@launchdarkly/observability-react-native.svg?style=flat-square
[o11y-sdk-npm-link]: https://www.npmjs.com/package/@launchdarkly/observability-react-native
[o11y-sdk-dm-badge]: https://img.shields.io/npm/dm/@launchdarkly/observability-react-native.svg?style=flat-square
[o11y-sdk-dt-badge]: https://img.shields.io/npm/dt/@launchdarkly/observability-react-native.svg?style=flat-square
[o11y-docs-link]: https://launchdarkly.github.io/observability-sdk/sdk/@launchdarkly/observability-react-native/
