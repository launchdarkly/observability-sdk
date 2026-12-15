# CLAUDE.md

## Overview

LaunchDarkly Observability SDK monorepo. Contains browser, Node.js, mobile, and backend SDKs for session replay, error monitoring, logging, and distributed tracing. Fork of highlight.io.

**Package manager:** Yarn 4.9.1 (`yarn install`)
**Build system:** Turborepo
**rrweb:** Git submodule at `rrweb/` - run `git submodule update --init --recursive` after clone (the preinstall hook handles this automatically).

## Key Commands

```bash
yarn install              # Install all dependencies
yarn build                # Build all packages (excludes rrweb, nextjs)
yarn build:sdk            # Build only @launchdarkly/* + highlight.run
yarn test                 # Build, lint, enforce-size, then test all packages
yarn format-check         # Check formatting (prettier)
yarn format:all           # Fix formatting
yarn lint                 # Lint all packages
yarn enforce-size         # Check bundle size limits (256KB brotli)
yarn docs                 # Generate TypeDoc documentation
```

### Filtering to specific packages

```bash
yarn turbo run build --filter @launchdarkly/observability
yarn turbo run test --filter @launchdarkly/o11y
yarn turbo run build --filter '@launchdarkly/*'
```

### Publishing (CI-only, runs on main)

```bash
yarn publish              # @launchdarkly/* packages
yarn publish:highlight    # highlight.run + @highlight-run/* packages
```

## Package Structure

### LaunchDarkly SDKs (`sdk/@launchdarkly/`)

| Package | Description |
|---------|-------------|
| `o11y` | Shared browser foundation - session replay + observability. Most browser logic lives here. Published as `@launchdarkly/o11y` and (via a thin wrapper) as `highlight.run`. |
| `observability` | Browser SDK - errors, logs, traces (thin wrapper over `@launchdarkly/o11y`) |
| `session-replay` | Browser SDK - session replay (thin wrapper over `@launchdarkly/o11y`) |
| `observability-shared` | Internal shared types and GraphQL codegen (private) |
| `observability-node` | Node.js SDK |
| `observability-react-native` | React Native SDK; owns the native bridge for observability and session replay, and delegates to `observability` on web |
| `react-native-ld-session-replay` | React Native session replay (JavaScript only; native through `observability-react-native`, web through `session-replay`) |
| `observability-python` | Python SDK |
| `observability-dotnet` | .NET SDK |
| `observability-android` | Android SDK |
| `swift-launchdarkly-observability` | iOS SDK (Swift Package Manager only; CocoaPods ended at 0.57.2), see below |
| `mobile-dotnet` | .NET MAUI SDK, wrapping the Android and iOS SDKs |
| `observability-java` | Java SDK |
| `launchdarkly-java-client` | Client-side Java SDK (desktop): plugin with session replay, and a demo app |

Flutter lives in `sdk/flutter/packages/observability`.

## Mobile SDKs

The Android (`sdk/@launchdarkly/observability-android`) and iOS (`sdk/@launchdarkly/swift-launchdarkly-observability`) SDKs are the native implementations. Three SDKs wrap them through native bridges:

| SDK | iOS bridge | Android bridge |
|-----|------------|----------------|
| React Native (observability and session replay) | `sdk/@launchdarkly/observability-react-native/ios` | `sdk/@launchdarkly/observability-react-native/android` |
| Flutter | `sdk/flutter/packages/observability/ios` | `sdk/flutter/packages/observability/android` |
| .NET MAUI | `sdk/@launchdarkly/mobile-dotnet/macios/native/LDObserve` | `sdk/@launchdarkly/mobile-dotnet/android/native` |

When working on mobile code:

- A change to a native SDK's public API, defaults, or behavior needs a search of the bridges for the changed symbols, and the bridges updated in the same change.
- A wrapper bug whose cause is in a native SDK gets fixed in the native SDK, not worked around in the bridge.
- iOS and Android should behave the same; a behavior change in one usually needs the matching change in the other.
- Published wrappers depend on released native versions, pinned in `LDObservabilityReactNative.podspec` (a Swift package requirement through React Native's `spm_dependency`, since CocoaPods trunk is read-only), Flutter's `launchdarkly_flutter_observability.podspec` and `ios/launchdarkly_flutter_observability/Package.swift` (these two must agree), and the Android Gradle files. Bump the pins after the native release ships.
- To build a wrapper against the in-repo iOS SDK instead of the released one, set `LD_USE_LOCAL_NATIVE=1` (Flutter, and the React Native `example-legacy` Podfile). The .NET MAUI bridge always builds against the in-repo SDK.

### iOS SDK

- Tests run on an iOS Simulator through `./test.sh` in the SDK directory, not `swift test`; see its `AGENTS.md`. It isn't part of the Yarn/Turborepo build. CI is `.github/workflows/swift-observability.yml`.
- Swift Package Manager needs `Package.swift` at a repository root and plain semver tags, so releases are published to [swift-launchdarkly-observability](https://github.com/launchdarkly/swift-launchdarkly-observability), a read-only mirror of the SDK directory, by `.github/actions/publish-swift-sdk`. Customers install from the mirror; changes are made here.

### Core packages

| Package | Description |
|---------|-------------|
| `sdk/@launchdarkly/o11y` | Core browser library - session replay + observability. Most logic lives here. |
| `sdk/highlight-run` | `highlight.run` compatibility alias - thin re-export wrapper over `@launchdarkly/o11y`, still published for existing highlight.io users |
| `rrweb/` | Forked session replay recording library (git submodule, ~15 sub-packages) |
| `go/` | Go observability SDK |

### Key source files in @launchdarkly/o11y (`sdk/@launchdarkly/o11y`)

- `src/index.tsx` - Public API, `H` global singleton
- `src/sdk/record.ts` - `RecordSDK` class (session replay recording logic)
- `src/sdk/LDRecord.ts` - `LDRecord` global singleton (LaunchDarkly entry point)
- `src/client/index.tsx` - `Highlight` class (underlying implementation)
- `src/client/workers/highlight-client-worker.ts` - Web Worker for async data upload
- `src/client/types/record.ts` - `RecordOptions` type definition
- `src/client/types/iframe.ts` - Cross-origin iframe protocol types
- `src/client/constants/sessions.ts` - Timing constants (`FIRST_SEND_FREQUENCY`, etc.)
- `src/plugins/record.ts` - LaunchDarkly plugin interface (`LDPlugin`)

### Default backend URL

The SDK sends data to `https://pub.observability.app.launchdarkly.com` by default. Configurable via `backendUrl` option.

## Code Style

**Prettier config** (`.prettierrc`): Tabs, no semicolons, single quotes, trailing commas, 80 char width.

**Pre-commit hook** (husky): Runs `pretty-quick --staged` automatically.

**TypeScript**: Strict mode. All browser SDKs build with Vite (ESM + UMD). Node SDKs use rollup or tsc.

**Bundle size**: All browser packages enforce 256KB brotli limit via `size-limit`. Check with `yarn enforce-size`.

## CI Pipeline

The main workflow is `.github/workflows/turbo.yml` (runs on push to main and PRs):
1. `yarn install`
2. `yarn dedupe --check`
3. `yarn format-check`
4. `yarn test` (which runs build -> lint -> enforce-size -> test)
5. On main: publishes to npm

Other workflows handle language-specific SDKs (Go, Python, .NET, Android, Swift, Java, Ruby, Rust, Elixir) and E2E tests.

Releases are managed by `release-please` - version bumps happen automatically via PR.

## E2E Tests

### Framework examples (`e2e/`)

Example apps for testing SDK integrations: React, Next.js, Angular, Express, NestJS, Remix, Hono, Cloudflare Worker, React Native, Go, Python, .NET, Ruby, and more.

```bash
# Run via docker compose
cd e2e
docker compose build sdk && docker compose build base
docker compose build <example> && docker compose up <example>

# Run specific frameworks via turbo
yarn e2e:nextjs
yarn e2e:express
yarn e2e:cloudflare
```

### Pytest E2E (`e2e/tests/`)

Python-based tests that start apps, make requests, and validate data appears in the backend via GraphQL queries. Uses `app_runner.py` for lifecycle management with health check polling.

```bash
cd e2e/tests
poetry install
poetry run python src/app_runner.py <example>
poetry run pytest
```

**Run tests:**
```bash
# Diagnose live customer URLs (headed browser, slow-mo for observation)
yarn test:live

# Run local reproduction tests (headless, uses local Express servers on :3001/:3002)
yarn test:local

# Run everything
yarn test
```
