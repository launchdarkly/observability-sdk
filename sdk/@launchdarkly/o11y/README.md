# @launchdarkly/o11y

Shared browser foundation for LaunchDarkly Observability and Session Replay.

This package holds the implementation that powers:

-   [`@launchdarkly/observability`](https://www.npmjs.com/package/@launchdarkly/observability) — frontend errors, logs, traces, and metrics
-   [`@launchdarkly/session-replay`](https://www.npmjs.com/package/@launchdarkly/session-replay) — session replay recording
-   [`highlight.run`](https://www.npmjs.com/package/highlight.run) — compatibility alias for existing highlight.io users

Most applications should install `@launchdarkly/observability` and/or
`@launchdarkly/session-replay` rather than depending on this package directly.
See the [SDK reference](https://launchdarkly.com/docs/sdk/observability?utm_source=github&utm_medium=sdk_readme&utm_campaign=devrel&utm_term=observability_sdk&utm_content=observability_sdk_readme).

Session replay recording is powered by the
[launchdarkly/rrweb](https://github.com/launchdarkly/rrweb) fork.

### Iframe recording privacy

The recorder keeps the document content of same-origin iframes that match
`blockSelector` or `blockClass` out of recorded events and playback. Repeated
full snapshots no longer duplicate iframe mutation events.
