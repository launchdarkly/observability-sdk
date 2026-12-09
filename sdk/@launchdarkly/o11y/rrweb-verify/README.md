# rrweb verifier

A repeatable, real-browser regression check for the `rrweb` git submodule.
It builds the SDK wrappers and loads the actual `@launchdarkly/session-replay`
bundle, records a deterministic synthetic session through the production
`Record` plugin (`RecordSDK.start()` -> `rrweb.record()`), decodes the SDK's
compressed upload payload, and replays the events with the `Replayer` built
from the same submodule SHA. The published `highlight.run` compatibility
bundle exercises the legacy `H.init` path; the `@launchdarkly/o11y` and
`@launchdarkly/observability` browser artifacts are also build-checked.

## Run

From the repository root:

```sh
yarn test:rrweb
```

Turborepo builds the SDK and its rrweb workspace dependencies first, then runs
the verifier. It needs a Chromium/Chrome binary; set `RRWEB_VERIFY_CHROME` (or
`PUPPETEER_EXECUTABLE_PATH`) if one is not found automatically. No external
network service is used: a local server serves the fixture and stands in for
the LaunchDarkly backend.

Useful variants:

```sh
# Re-record the committed baseline after an intentional re-baseline. The
# fixture is only replaced after strict event and replay assertions pass.
yarn workspace @launchdarkly/o11y test:rrweb --update-baseline

# Replay a previously saved session (JSON or gzipped JSON), no recording.
# Use an absolute path, or a path relative to the directory where yarn was
# invoked. Verifier-saved artifacts carry privacySetting under metadata;
# --replay honors it.
yarn workspace @launchdarkly/o11y test:rrweb --skip-record --replay /absolute/path/to/session.json.gz

# Watch the browser.
yarn workspace @launchdarkly/o11y test:rrweb --headful

# Write artifacts somewhere else (absolute paths avoid workspace-cwd
# ambiguity).
yarn workspace @launchdarkly/o11y test:rrweb --artifacts-dir /absolute/path/to/artifacts

# Require the candidate iframe fixes.
yarn test:rrweb:candidate
# Equivalent environment form:
RRWEB_VERIFY_CANDIDATE_FIXES=1 yarn test:rrweb
```

After changing the submodule pin, run `yarn install` at the repository root
before building if the fork's dependency manifest changed. The rrweb
workspaces use the root lockfile; `yarn install --immutable` should succeed
from a clean checkout.

### CI gate

The Monorepo workflow has an `rrweb` path-filter output for the exact gitlink
path. When the PR diff or a push to `main` changes that path, the `Build Yarn
Turborepo` job runs `yarn test:rrweb:candidate` as the named **Verify rrweb
candidate fixes (strict)** step. The `test:rrweb:candidate` Turbo task is
`cache: false`, so the verifier executes on the checked-out submodule rather
than being skipped as an unchanged build; the verifier's provenance check also
requires the submodule HEAD to equal the superproject gitlink. A verifier
failure fails the job and prevents publishing.

The PR diff is cumulative, so later pushes to a PR that still changes the pin
run the gate again. A diff that leaves the gitlink unchanged skips the verifier
step. The same path detection is used for normal pushes to `main`.

### Baseline behavior versus candidate fixes

The default `yarn test:rrweb` run is the reusable current-pin check. It passes
when the verifier itself is healthy and reports `BASELINE ISSUE` for behavior
that differs from the candidate fixes. On prior pin
`964641cbbe5b02221046e30a05da41d7fde9e5c2` it reports three known rrweb
behaviors:

1. a same-origin iframe matched by `blockSelector` has its child document
   serialized through an `isAttachIframe` mutation,
2. the same leak occurs when the iframe is matched by the default
   `highlight-block` class while `blockSelector` matches nothing, and
3. three `takeFullSnapshot()` calls after an iframe mutation leave duplicate
   observers, so the next real iframe mutation is emitted more than once.

With candidate pin `de8fcb106c9d2dff3bce7453f3ac26587fe74762`, all three cases
pass in default mode. That exact SHA is both the live `launchdarkly/rrweb#45`
head and the candidate recorded in `artifacts/fork/candidate.md`; it adds the
fork's Vitest 4 console-spy isolation fix to the preceding candidate.

`yarn test:rrweb:candidate` (or `RRWEB_VERIFY_CANDIDATE_FIXES=1`) turns those
iframe expectations into hard assertions. It is intentionally red on the old
pin and passes on the candidate pin. The stylesheet-resync scenarios are
invariants, not baseline-issue reports: they must pass in both modes. All
sessions run even when a candidate assertion fails, and the process exits
nonzero after writing the per-session artifacts.

Run output and captured sessions are written to
`sdk/@launchdarkly/o11y/rrweb-verify/.artifacts/` (gitignored). The process
exits nonzero if any assertion fails and writes `failure.json`.

## What is checked

- **Provenance**: the submodule HEAD, superproject gitlink, rrweb package
  version and workspace resolution are recorded. A dirty rrweb tree or a
  gitlink/HEAD mismatch fails unless explicitly allowed.
- **Published browser artifacts**: Turborepo builds `@launchdarkly/o11y`,
  `@launchdarkly/session-replay`, `@launchdarkly/observability`, and
  `highlight.run`. The recording bundles must contain the bundled rrweb
  markers (block/ignore classes and the sequential-id plugin). The
  `@launchdarkly/observability` wrapper is Observe-only and tree-shakes the
  recorder, so it is build-checked rather than used for replay.
- **Recording path**: the built `@launchdarkly/session-replay` UMD is loaded
  in Chromium. The production `Record` plugin path is used for strict and
  control sessions; the published `highlight.run` UMD exercises the legacy
  `H.init` path.
- **Core events**: meta, full snapshot, DOM additions/removals, input events
  and CSSOM `insertRule` events are present.
- **Privacy**: `privacySetting: 'strict'` masks text and input values,
  `blockSelector` removes a blocked element, and a `data-hl-record` override
  remains readable. Synthetic sentinels must not appear anywhere in captured
  events. A `privacySetting: 'none'` control proves the sentinels are
  observable when masking is off, so the privacy assertions cannot pass
  vacuously.
- **Fork contract**: the sequential-id record plugin must give every event a
  contiguous `_sid` starting at 1.
- **SDK serialization boundary**: uploads are captured in the SDK's
  `sendMode: 'local'` path, which calls the same `payloadToBase64` envelope as
  the worker path. The verifier base64-decodes and zlib-decompresses the
  actual `pushSessionEvents` payload before asserting on events.
- **Blocked same-origin iframe**: a real child document loads under an
  iframe matched by `blockSelector`, and a second case matches only the
  default `highlight-block` class (with a deliberately non-matching
  `blockSelector`). The verifier checks whether the child document sentinel
  and `isAttachIframe` mutation were captured and whether they reach replay.
  On the old pin baseline mode reports the known issue; candidate mode
  requires no child serialization, attach mutation, or replayed sentinel.
  Both pass on the candidate pin.
- **Repeated full snapshots**: a same-origin iframe is mutated once, then
  `record.takeFullSnapshot()` runs three times, then the iframe is mutated
  again. The verifier counts mutation events for each real change and checks
  that replay consumes the second change. Baseline mode reports duplicate
  event counts; candidate mode requires exactly one event for the change
  after the snapshots.
- **Fork stylesheet resync**: a synthetic script displaces rrweb's CSSOM
  patch, inserts `.missed` in the middle of a grown sheet, and the verifier
  requires exactly one resync event at index 1 plus the replay order
  `.first`, `.missed`, `.second`, `.third`. A second scenario sets
  `styleSheetResyncInterval: 0`: ordinary CSSOM inserts must still record and
  replay, while the displaced-patch `.missed` insert must not be resynced.
  This complements the existing unit test
  `src/__tests__/record-stylesheet-resync.test.ts`, which runs in the normal
  o11y suite.
- **Replay**: the rrweb `Replayer` built from the same submodule applies the
  captured events; assertions cover the resulting DOM, input value, blocked
  element and inserted CSS rule.
- **Cross-version playback**: `fixtures/baseline-strict-session.json.gz` is a
  saved session recorded on the pin recorded in its metadata. It is replayed
  on every run, so a submodule bump exercises new replay code against an old
  saved session. Do not regenerate it on every bump; use `--update-baseline`
  only when intentionally re-baselining.

## Scope and limitations

- This is not LaunchDarkly's hosted session-player UI. It exercises the
  rrweb record/replay libraries that the player consumes, in a real browser.
- The worker upload transport is not driven end-to-end; the verifier uses the
  SDK's supported `sendMode: 'local'` path to inspect the identical compressed
  payload at the upload boundary. Worker lifecycle/retry behavior is covered
  by the SDK unit tests instead.
- Canvas, cross-origin iframes, shadow DOM, network recording and mobile
  wrappers are out of scope. Same-origin iframe blocking/observer lifecycle
  and CSSOM resync opt-out are covered; iframe navigation/pagehide,
  same-origin to cross-origin transitions, and private listener counts are
  not. Add focused cases when a submodule change touches those paths.
- The duplicate-observer check uses emitted event counts after repeated full
  snapshots as the black-box signal. It does not inspect rrweb's private
  observer/buffer collections or listener counts.
- DOM operations and assertions are deterministic; rrweb's randomized text
  obfuscation and wall-clock timestamps are not asserted exactly.
