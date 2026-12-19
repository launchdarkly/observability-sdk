# Changelog

## [1.12.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.11.0...o11y-1.12.0) (2026-12-18)


### Features

* **o11y:** add context attribute allowlist for Session Replay ([#964](https://github.com/launchdarkly/observability-sdk/issues/964)) ([68a801a](https://github.com/launchdarkly/observability-sdk/commit/68a801aac19619e450f61bc91027c4ae8d5a1c20))

## [1.11.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.10.0...o11y-1.11.0) (2026-12-17)


### Features

* **o11y:** add enableErrorRecording and enableMetricsRecording options ([#961](https://github.com/launchdarkly/observability-sdk/issues/961)) ([560b335](https://github.com/launchdarkly/observability-sdk/commit/560b33568387a91239a51162d469a3f96bc10e8c))
* **o11y:** add LDObserve.flush() and LDObserve.getSessionId() ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))
* **react-native:** add recordException, trackScreenView, trackClick, shutdown, initStandalone and nativeVersion, plus Flutter-shaped options; previous option names stay as deprecated aliases ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))
* **react-native:** deliver observability and session replay through the native iOS and Android SDKs, falling back to JavaScript exporters when the native module is unavailable ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))
* **react-native:** on web, delegate to @launchdarkly/observability and @launchdarkly/session-replay ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))
* **react-native:** require React Native 0.75+ and Xcode 26+; the iOS pod is now LDObservabilityReactNative ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))
* **session-replay-react-native:** remove the package's native code; requires @launchdarkly/observability-react-native 0.23.0 or later, so release them together ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))


### Bug Fixes

* **o11y:** register the OpenTelemetry globals only once ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))

## [1.10.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.9.0...o11y-1.10.0) (2026-12-15)


### Features

* **o11y:** send initiator_type on resource fetch spans ([#923](https://github.com/launchdarkly/observability-sdk/issues/923)) ([bcc1c6e](https://github.com/launchdarkly/observability-sdk/commit/bcc1c6e114d50e0e846e06deefbe4d1b4267de62))

## [1.9.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.8.0...o11y-1.9.0) (2026-12-09)


### Features

* **o11y:** name HTTP client spans by method and path ([#942](https://github.com/launchdarkly/observability-sdk/issues/942)) ([f24c126](https://github.com/launchdarkly/observability-sdk/commit/f24c1263a91cf58e30af2fc1dd8266fac7a04a02))


### Bug Fixes

* **o11y:** keep blocked same-origin iframe content out of events and playback, and dedupe iframe mutations across full snapshots ([#944](https://github.com/launchdarkly/observability-sdk/issues/944)) ([9d7fd42](https://github.com/launchdarkly/observability-sdk/commit/9d7fd42a2bd8b9119ee43fe504f7905d0b0afe7c))

## [1.8.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.7.1...o11y-1.8.0) (2026-12-09)


### Features

* **observability:** enable flag evaluation exposure dedupe by default ([#922](https://github.com/launchdarkly/observability-sdk/issues/922)) ([9c82311](https://github.com/launchdarkly/observability-sdk/commit/9c82311399828c168167687edd841b1f9c40e473))

## [1.7.1](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.7.0...o11y-1.7.1) (2026-11-30)


### Bug Fixes

* **o11y:** record CSP violation reports as warn logs, and keep their fields ([#899](https://github.com/launchdarkly/observability-sdk/issues/899)) ([389f997](https://github.com/launchdarkly/observability-sdk/commit/389f997e539f3130d35e36bb45345b5cd1b3ec6a))

## [1.7.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.6.0...o11y-1.7.0) (2026-11-17)


### Features

* **o11y:** add enableFlagEvaluationSpans option to disable flag evaluation spans ([#886](https://github.com/launchdarkly/observability-sdk/issues/886)) ([ad375b8](https://github.com/launchdarkly/observability-sdk/commit/ad375b81487d5b0999c9b9666d23233bc254e10b))


### Bug Fixes

* **deps:** remediate all open high severity dependabot advisories ([#885](https://github.com/launchdarkly/observability-sdk/issues/885)) ([55eeab2](https://github.com/launchdarkly/observability-sdk/commit/55eeab2fa2711c21dde815249223476edc65ae11))
* remediate next, react-server-dom-webpack, bouncycastle, anyio, handlebars and dependency advisories ([#757](https://github.com/launchdarkly/observability-sdk/issues/757)) ([08b8067](https://github.com/launchdarkly/observability-sdk/commit/08b8067e323012d3db934be5ddda2345aeb22d37))

## [1.6.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.5.0...o11y-1.6.0) (2026-11-06)


### Features

* **o11y:** capture UTM query parameters and landing referrer as attributes ([#877](https://github.com/launchdarkly/observability-sdk/issues/877)) ([f32637b](https://github.com/launchdarkly/observability-sdk/commit/f32637baafaf0da635c5bb50696164d548169515))


### Bug Fixes

* **o11y:** report @launchdarkly/o11y as telemetry.distro.name ([#879](https://github.com/launchdarkly/observability-sdk/issues/879)) ([7f339e1](https://github.com/launchdarkly/observability-sdk/commit/7f339e18bf8db720cb9ee4fe2d271f45c65d2a7a))

## [1.5.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.4.1...o11y-1.5.0) (2026-11-03)


### Features

* **o11y:** add otel.onHttpRequestSpan hook for auto fetch/XHR spans ([#872](https://github.com/launchdarkly/observability-sdk/issues/872)) ([4387ead](https://github.com/launchdarkly/observability-sdk/commit/4387eadbeddfbdd6f2449d81c906b63f42c1736d))
* **o11y:** add setAttributes/removeAttributes and stamp context keys on every span ([#855](https://github.com/launchdarkly/observability-sdk/issues/855)) ([c086c84](https://github.com/launchdarkly/observability-sdk/commit/c086c846eb1ea0832f4337885c0064004a2c2de4))
* **o11y:** link a new browser session to the one it replaces ([#857](https://github.com/launchdarkly/observability-sdk/issues/857)) ([cf5ccbe](https://github.com/launchdarkly/observability-sdk/commit/cf5ccbe5374983262a9b42783bef791cec9b1497))


### Bug Fixes

* **o11y:** don't count a full snapshot's bytes toward the next snapshot ([#874](https://github.com/launchdarkly/observability-sdk/issues/874)) ([0ca2e72](https://github.com/launchdarkly/observability-sdk/commit/0ca2e72da05567fa1b53205a5406b9a6dc4de733))

## [1.4.1](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.4.0...o11y-1.4.1) (2026-10-29)


### Bug Fixes

* **o11y:** keep once listeners re-addable when user-interaction throttles ([#867](https://github.com/launchdarkly/observability-sdk/issues/867)) ([38aa3cf](https://github.com/launchdarkly/observability-sdk/commit/38aa3cff6baed05351950b89325002b02ef4ef3a))

## [1.4.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.3.1...o11y-1.4.0) (2026-10-28)


### Features

* **o11y:** add sessionCookieDomain option and session docs ([#848](https://github.com/launchdarkly/observability-sdk/issues/848)) ([4ac4ccb](https://github.com/launchdarkly/observability-sdk/commit/4ac4ccb24b270f910c20b6e434569e507405e510))
* **o11y:** deprecate H.addSessionFeedback and ReportDialog ([#843](https://github.com/launchdarkly/observability-sdk/issues/843)) ([6d0273d](https://github.com/launchdarkly/observability-sdk/commit/6d0273d21cec5fba528f74dae89db53d38126f2a))


### Bug Fixes

* **o11y:** buffer telemetry until start() with manualStart ([#846](https://github.com/launchdarkly/observability-sdk/issues/846)) ([b851d78](https://github.com/launchdarkly/observability-sdk/commit/b851d7832bd5905d77c9ca2d41a2de6064ed364b))
* **o11y:** export metrics with delta temporality ([#845](https://github.com/launchdarkly/observability-sdk/issues/845)) ([22e7201](https://github.com/launchdarkly/observability-sdk/commit/22e7201d29eaefe22c286272fd250a07dce421ff))
* **o11y:** refresh observe-only sessions on telemetry activity ([#847](https://github.com/launchdarkly/observability-sdk/issues/847)) ([7799eb3](https://github.com/launchdarkly/observability-sdk/commit/7799eb368a2ca1d3dda01e8517d650ccfbe6f450))

## [1.3.1](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.3.0...o11y-1.3.1) (2026-10-21)


### Bug Fixes

* **o11y:** keep LaunchDarkly SDK and SDK-internal output out of customer logs ([#835](https://github.com/launchdarkly/observability-sdk/issues/835)) ([fef617d](https://github.com/launchdarkly/observability-sdk/commit/fef617df3c44db9b0d04a833f82dc77c6af7e764))

## [1.3.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.2.0...o11y-1.3.0) (2026-10-15)


### Features

* **o11y:** add maskPiiText option ([#832](https://github.com/launchdarkly/observability-sdk/issues/832)) ([c2f48ec](https://github.com/launchdarkly/observability-sdk/commit/c2f48ece917160ca29d4b4dd92ecdae5c7e88cfa))


### Bug Fixes

* **o11y:** cover mid-sheet CSS-in-JS recovery in RecordSDK ([#829](https://github.com/launchdarkly/observability-sdk/issues/829)) ([fbe957c](https://github.com/launchdarkly/observability-sdk/commit/fbe957c3f661cbceb148790fd792ba94450e7eec))

## [1.2.0](https://github.com/launchdarkly/observability-sdk/compare/o11y-1.1.26...o11y-1.2.0) (2026-10-09)


### Features

* **@launchdarkly/session-replay-react-native:** use cocoapods for native session replay ([#434](https://github.com/launchdarkly/observability-sdk/issues/434)) ([41988e1](https://github.com/launchdarkly/observability-sdk/commit/41988e196b02901964efdad0e25f892d5ba55fc4))
* add @launchdarkly/o11y as the shared browser foundation, publish highlight.run as a thin alias ([#756](https://github.com/launchdarkly/observability-sdk/issues/756)) ([6d938c4](https://github.com/launchdarkly/observability-sdk/commit/6d938c48eab054b67a9c1cfc8120445b9d11cd4d))
