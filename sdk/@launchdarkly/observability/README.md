# LaunchDarkly JavaScript Observability SDK for Browsers

[![NPM][o11y-sdk-npm-badge]][o11y-sdk-npm-link]
[![Actions Status][o11y-sdk-ci-badge]][o11y-sdk-ci]
[![NPM][o11y-sdk-dm-badge]][o11y-sdk-npm-link]
[![NPM][o11y-sdk-dt-badge]][o11y-sdk-npm-link]

**NB: APIs are subject to change until a 1.x version is released.**

## Install

Install the package

```shell
# npm
npm i @launchdarkly/observability

# yarn
yarn add @launchdarkly/observability
```

Update your web app entrypoint.

```tsx
import { initialize } from 'launchdarkly-js-client-sdk'
import Observability, { LDObserve } from '@launchdarkly/observability'

const client = init3(
	'<CLIENT_SIDE_ID>',
	{ key: 'authenticated-user@example.com' },
	{
		// Not including plugins at all would be equivalent to the current LaunchDarkly SDK.
		plugins: [
			new Observability({
				networkRecording: {
					enabled: true,
					recordHeadersAndBody: true,
				},
			}),
		],
	},
)
```

## Getting started

Refer to the [SDK documentation](https://docs.launchdarkly.com/sdk/client-side/javascript#getting-started) for instructions on getting started with using the SDK.

## Recording browser spans before a manual start

If your application already authorizes telemetry collection and uses
`manualStart` to delay SDK startup, configure the browser plugin with
`new Observability({ manualStart: true, recordSpansBeforeStart: true })`.
Leave the option off when `start()` marks the point at which collection is
authorized.

After the plugin attaches, `LDObserve.startSpan` and
`LDObserve.startManualSpan` run their callbacks immediately with recording
spans. Spans created before the plugin attaches are no-ops and cannot be
recovered. IDs, timestamps, and parent links are assigned at capture. For
parentage across an async boundary, pass an explicit OpenTelemetry context
such as `trace.setSpan(context.active(), span)` to the next span call.

The SDK keeps a bounded in-memory set of startup spans for up to 60 seconds
and hands them to its normal batching and sampling pipeline after successful
startup. An open startup span joins the pipeline when it ends within that
window. Stop, startup failure, or a change in identity, session, or plugin
configuration can discard deferred spans. Reloading or leaving the page can
lose any startup spans still in memory.

The pre-start context provides parentage for span calls. It does not connect
outgoing requests on its own. The option does not patch fetch or XHR early or
inject request headers. The sampled flag on a recording span does not
guarantee export.

## Adding attributes to all telemetry

Use `LDObserve.setAttributes` to tag everything recorded afterwards with values known only after start-up, such as the campaign that brought the user in. The attributes are added to every span (including document load, fetch/XHR, click and page view spans), log, error and metric.

```ts
LDObserve.setAttributes({ utm_campaign: 'spring_promo', utm_source: 'email' })

// Later: stop sending a key. A `null` value in setAttributes does the same.
LDObserve.removeAttributes(['utm_campaign'])
```

- Attributes are kept in memory for the current page load only. They are never persisted, so after a full page load, call `setAttributes` again (persist the values yourself if you need them to survive the load; see [Keeping campaign data across a full page load](#keeping-campaign-data-across-a-full-page-load)).
- UTM query parameters are captured this way automatically; see [Capturing UTM and other query parameters](#capturing-utm-and-other-query-parameters).
- Calls made before the SDK initializes are applied once it does.
- Attributes passed to an individual call (log metadata, span or metric attributes) take precedence. Keys in the namespaces the SDK sets itself (`highlight.*`, `launchdarkly.*`, `session.*`, `context.contextKeys.*`) are ignored.
- Values can be strings, numbers, booleans or arrays of those.
- Every attribute is also added to metrics, so an attribute with many distinct values creates as many metric series.

LaunchDarkly context keys from `identify` (`context.contextKeys.<kind>`) are added to every span in the same way.

### Capturing UTM and other query parameters

By default, the SDK reads the UTM parameters (`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`) from the page URL and adds the ones that are present as attributes, exactly as if you had passed them to `setAttributes`. A visitor landing on `/?utm_campaign=spring&utm_source=email&other=x` gets `utm_campaign: 'spring'` and `utm_source: 'email'` on every span (including document load, page view and fetch/XHR spans), log, error and metric for the rest of the page load, even after SPA navigation drops the query string from the URL. `other` is not captured.

```ts
new Observability({
	// Replace the default list. A trailing `*` matches a prefix, e.g. 'utm_*'.
	captureQueryParams: ['utm_source', 'utm_campaign', 'gclid'],
})

new Observability({ captureQueryParams: false }) // turn capture off ([] does the same)
```

- Only the listed keys are captured. Other query parameters, which may hold personal data such as emails or tokens, are never recorded this way. The default list contains UTM parameters only, so check any key you add.
- The URL is read when the SDK initializes (with `manualStart`, too: the values are on telemetry recorded before and after `start()`). Each attribute is named after its parameter.
- Last touch: when an SPA navigation lands on a URL with any listed parameter (for example `/promo?utm_campaign=fall`), the captured values are replaced by that URL's values and previously captured keys it lacks are removed, so the attributes always describe one landing. The page view span of that navigation already carries the new values; spans started earlier keep theirs. A navigation without listed parameters keeps the current values.
- Values you set with `setAttributes` win: capture never replaces or removes a key your app set. `removeAttributes(['utm_campaign'])` removes a captured value (a later landing with `utm_campaign` captures it again). Keys in the SDK's own namespaces are ignored.
- Values are kept in memory for the current page load only; nothing is written to storage or cookies. A later full page load captures again from its own URL.

#### Keeping campaign data across a full page load

If the landing page redirects (for example through a sign-in provider) or the user reloads, the next page load has no UTM parameters. To keep them for the rest of the browser tab's life, store them yourself and set them again on loads whose URL has none:

```ts
const KEY = 'utm-attributes'
const names = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']
const params = new URLSearchParams(window.location.search)
const fromUrl = Object.fromEntries(
	names.filter((n) => params.get(n)).map((n) => [n, params.get(n)!]),
)
if (Object.keys(fromUrl).length) {
	// The SDK captures these itself; just remember them.
	sessionStorage.setItem(KEY, JSON.stringify(fromUrl))
} else {
	// Safe to call before the SDK initializes; it is applied once it does.
	LDObserve.setAttributes(JSON.parse(sessionStorage.getItem(KEY) ?? '{}'))
}
```

Values set this way are your app's, so a later SPA landing with new UTM parameters does not replace them. SPA landings are not stored by this snippet.

### Landing referrer

By default, when the page was opened from another site, the SDK adds `landing.referrer` to all telemetry for the page load: the `document.referrer` URL with its query string, fragment and credentials stripped (origin and path only, e.g. `https://www.google.com/search`), so tokens or personal data in the referring URL are not recorded. A same-origin or empty referrer sets nothing, and the value is not updated on SPA navigation. Turn it off with `captureReferrer: false`.

## Feature flag evaluation spans

By default, the plugin emits a `feature_flag` exposure span for each LaunchDarkly flag evaluation. Identical evaluations (same flag key, value, variation, reason, and context) within a **5-minute** window are deduplicated so React re-renders and other hot-path re-evals do not flood traces. The window resets on `identify`. Value or context changes still emit a new span immediately.

```ts
new Observability({
	// Default is 5 minutes (300_000). Set to 0 to emit every evaluation.
	flagExposureDedupeWindowMillis: 300_000,
})

// Stop emitting evaluation spans entirely (other telemetry stays on):
new Observability({ enableFlagEvaluationSpans: false })
```

## Session continuity

A session continues across full page loads on the same origin until it has been idle for 15 minutes; a full page load on a different origin starts a new session.

When a full page load starts a new session instead of continuing the stored one (for example, because it has been idle past the timeout), the new session's telemetry carries `session.previous_id`: the ID of the session it replaced. Use it to chain related sessions in analysis, for example to join events before and after a long idle gap.

Session storage options:

- `sessionCookie: true` — also store the session in a cookie (expiring 15 minutes after it is last written). This can help with cookie-consent compliance.
- `sessionCookieDomain: 'example.com'` — set the session cookie's `Domain` attribute so the session can be continued across your subdomains (e.g. `app.example.com` and `checkout.example.com`). Requires `sessionCookie: true`. By default, the cookie is scoped to the exact host that created it.
- `storageMode: 'sessionStorage'` — keep the session in `sessionStorage` instead of `localStorage`, so each tab has its own session and closing the tab ends it.

### Continuing a session across domains

Storage is per-origin, so a flow that moves a user from one of your domains to another (for example from a landing site, through a hosted identity provider, to your app on a different domain) starts a new session on the second domain. To link the two, generate a `sessionKey` on the first domain, pass it to the SDK there, carry it through the redirect (for example in the OAuth `state` parameter), and pass the same value to the SDK on the second domain. When no unexpired session exists yet, the SDK derives the session ID from the `sessionKey`, so both domains report the same session.

```ts
// First domain, before redirecting:
const sessionKey = crypto.randomUUID()
new Observability({ sessionKey })

// Second domain, after reading the key back from the OAuth `state`:
new Observability({ sessionKey: keyFromState })
```

Only pass keys you generate and control: anyone who knows a `sessionKey` can continue that session.

The `@launchdarkly/session-replay` SDK accepts the same options.

## Verifying SDK build provenance with the SLSA framework

LaunchDarkly uses the [SLSA framework](https://slsa.dev/spec/v1.0/about) (Supply-chain Levels for Software Artifacts) to help developers make their supply chain more secure by ensuring the authenticity and build integrity of our published SDK packages. To learn more, see the [provenance guide](PROVENANCE.md).

## About LaunchDarkly

- LaunchDarkly Observability provies a way to collect and send errors, logs, traces to LaunchDarkly. Correlate latency or exceptions with your releases to safely ship code.
- LaunchDarkly is a continuous delivery platform that provides feature flags as a service and allows developers to iterate quickly and safely. We allow you to easily flag your features and manage them from the LaunchDarkly dashboard. With LaunchDarkly, you can:
    - Roll out a new feature to a subset of your users (like a group of users who opt-in to a beta tester group), gathering feedback and bug reports from real-world use cases.
    - Gradually roll out a feature to an increasing percentage of users, and track the effect that the feature has on key metrics (for instance, how likely is a user to complete a purchase if they have feature A versus feature B?).
    - Turn off a feature that you realize is causing performance problems in production, without needing to re-deploy, or even restart the application with a changed configuration file.
    - Grant access to certain features based on user attributes, like payment plan (eg: users on the ‘gold’ plan get access to more features than users in the ‘silver’ plan).
    - Disable parts of your application to facilitate maintenance, without taking everything offline.
- LaunchDarkly provides feature flag SDKs for a wide variety of languages and technologies. Read [our documentation](https://docs.launchdarkly.com/sdk) for a complete list.
- Explore LaunchDarkly
    - [launchdarkly.com](https://www.launchdarkly.com/ 'LaunchDarkly Main Website') for more information
    - [docs.launchdarkly.com](https://docs.launchdarkly.com/ 'LaunchDarkly Documentation') for our documentation and SDK reference guides
    - [apidocs.launchdarkly.com](https://apidocs.launchdarkly.com/ 'LaunchDarkly API Documentation') for our API documentation
    - [blog.launchdarkly.com](https://blog.launchdarkly.com/ 'LaunchDarkly Blog Documentation') for the latest product updates

[o11y-sdk-ci-badge]: https://github.com/launchdarkly/observability-sdk/actions/workflows/turbo.yml/badge.svg
[o11y-sdk-ci]: https://github.com/launchdarkly/observability-sdk/actions/workflows/turbo.yml
[o11y-sdk-npm-badge]: https://img.shields.io/npm/v/@launchdarkly/observability.svg?style=flat-square
[o11y-sdk-npm-link]: https://www.npmjs.com/package/@launchdarkly/observability
[o11y-sdk-dm-badge]: https://img.shields.io/npm/dm/@launchdarkly/observability.svg?style=flat-square
[o11y-sdk-dt-badge]: https://img.shields.io/npm/dt/@launchdarkly/observability.svg?style=flat-square
