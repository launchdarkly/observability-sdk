# Agent Instructions

This is the iOS native SDK inside the observability-sdk monorepo. The repository
root's `CLAUDE.md` covers the rest of the monorepo; the "Mobile SDKs" section there
lists every SDK that wraps this one.

## Downstream SDKs
The React Native, Flutter and .NET MAUI SDKs wrap this package. When a change touches
public API, defaults, or behavior they rely on, search their iOS bridges for the
symbols you changed and update them in the same change:
- React Native: `sdk/@launchdarkly/react-native-ld-session-replay/ios/`
- Flutter: `sdk/flutter/packages/observability/ios/`
- .NET MAUI: `sdk/@launchdarkly/mobile-dotnet/macios/native/LDObserve/`

The Android SDK (`sdk/@launchdarkly/observability-android`) is the sibling
implementation. Behavior changes here, such as masking rules or session timing,
usually need the matching change there.

## Releases
- This directory is published to `launchdarkly/swift-launchdarkly-observability`, the
  repository Swift Package Manager installs from, by
  `.github/actions/publish-swift-sdk` at the monorepo root. Don't add a `.github`
  directory here; the mirror must not carry workflows.
- CocoaPods is not supported. Trunk stopped accepting new versions on December 2, 2026;
  0.57.2 is the last version there. Don't add podspecs or `LD_COCOAPODS` conditionals.
- release-please bumps `Sources/LaunchDarklyOtel/Version.swift`. Don't edit its version
  by hand.

## Test Commands
- Do not use `swift test` in this repository.
- Use `./test.sh` for test execution.
- If `test.sh` cannot be used, use `xcodebuild test` with an iOS Simulator destination.

## Preferred Usage
- Full run: `./test.sh`
- Test target: `./test.sh --only-testing SessionReplayTests`
- Test suite: `./test.sh --only-testing SessionReplayTests/RRWebEventGeneratorTests`
- Test file: `./test.sh --test-file Tests/SessionReplayTests/SessionReplayEventGeneratorTests.swift`
