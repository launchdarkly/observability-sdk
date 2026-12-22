# Changelog

## [0.61.0](https://github.com/launchdarkly/observability-sdk/compare/swift-launchdarkly-observability-0.60.0...swift-launchdarkly-observability-0.61.0) (2026-12-22)


### Features

* **ios:** reuse session replay frame buffers across captures ([#969](https://github.com/launchdarkly/observability-sdk/issues/969)) ([76dd165](https://github.com/launchdarkly/observability-sdk/commit/76dd1653f507171ac9f2e6848be02d3a8e22ab43))

## [0.60.0](https://github.com/launchdarkly/observability-sdk/compare/swift-launchdarkly-observability-0.59.0...swift-launchdarkly-observability-0.60.0) (2026-12-15)


### Features

* **ios:** add uploadInterval option and a parent for bridge track ([3fd2ed2](https://github.com/launchdarkly/observability-sdk/commit/3fd2ed29d5989f1d8fc98e2b1529f3625aefbf9d))

## [0.59.0](https://github.com/launchdarkly/observability-sdk/compare/swift-launchdarkly-observability-0.58.0...swift-launchdarkly-observability-0.59.0) (2026-12-08)


### Features

* **ios:** persist undelivered events to disk and restore them at next launch ([#916](https://github.com/launchdarkly/observability-sdk/issues/916)) ([16d969d](https://github.com/launchdarkly/observability-sdk/commit/16d969d62349ef1273eb3ba49ffa6703723eae6f))

## [0.58.0](https://github.com/launchdarkly/observability-sdk/compare/swift-launchdarkly-observability-0.57.2...swift-launchdarkly-observability-0.58.0) (2026-12-01)


### Features

* **@launchdarkly/session-replay-react-native:** use cocoapods for native session replay ([#434](https://github.com/launchdarkly/observability-sdk/issues/434)) ([41988e1](https://github.com/launchdarkly/observability-sdk/commit/41988e196b02901964efdad0e25f892d5ba55fc4))

## [0.57.2](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.57.1...0.57.2) (2026-11-30)


### Bug Fixes

* Initialize the current replay session when it changes during initialization ([#299](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/299)) ([a584931](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/a5849317b19b638b57e276d77139e085fe02db93))

## [0.57.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.57.0...0.57.1) (2026-11-24)


### Bug Fixes

* **deps:** Bump ios-client-sdk to 11.8.1 ([2c9b3a7](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2c9b3a7630dd56a21e654c48de16e09136bd3a36))

## [0.57.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.56.2...0.57.0) (2026-11-21)


### Features

* add setAttributes and removeAttributes ([#290](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/290)) ([07d49b2](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/07d49b2e880176ed099b655c377de67ec89a82da))


### Bug Fixes

* apply customHeaders to OTLP exports ([#289](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/289)) ([e42fedb](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/e42fedb5ecb29c4079d5015fd67bbe0f2a1ac266))
* Bind Observability to the primary environment and run Session Replay on it only ([#294](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/294)) ([2b439f3](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2b439f379092310bcae1d35076a93bf6d379a4b1))

## [0.56.2](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.56.1...0.56.2) (2026-10-20)


### Bug Fixes

* **deps:** require OpenTelemetry-Swift 2.5.0 or higher ([#287](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/287)) ([2b5bfc3](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2b5bfc39b3151872b631fbd4ae816b7553ca80c7))

## [0.56.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.56.0...0.56.1) (2026-10-13)


### Performance Improvements

* encode session replay payloads with a streaming JSON writer ([#285](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/285)) ([49a55b8](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/49a55b818f08f52a5cc5c380305f2b4b84d24930))

## [0.56.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.55.1...0.56.0) (2026-09-28)


### Features

* disable crash reporting by default ([#281](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/281)) ([219cd79](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/219cd7914f9180e3d4559a6334e403ae5d3abc77))

## [0.55.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.55.0...0.55.1) (2026-09-28)


### Bug Fixes

* **deps:** relax KSCrash requirement to 2.5.0..&lt;3.0.0 ([#279](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/279)) ([94593a8](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/94593a818f5a3731305bf1db68324723d5c23b17))

## [0.55.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.54.0...0.55.0) (2026-09-24)


### Features

* add LDReplay.flush() to export queued replay events on demand ([#276](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/276)) ([9439eff](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/9439efff2e67886e680fac07d0fd999467d993e1))


### Bug Fixes

* float ios-client-sdk within 11.x and raise minimum targets to iOS 15, tvOS 15 ([#277](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/277)) ([4e4d3d5](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/4e4d3d587d8fc2719c0cc24b20781bf2712a912d))

## [0.54.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.53.1...0.54.0) (2026-09-15)


### Features

* emit every click through one funnel and let embedders report their own targets ([#274](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/274)) ([c991330](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/c9913304ac45d4eae6ffbe50b9661b6f4c6ac05f))

## [0.53.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.53.0...0.53.1) (2026-08-19)


### Bug Fixes

* keep masks behind views whose opacity is animating ([#270](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/270)) ([1841421](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/184142124dabf208d83655a0c961629b3c308f71))

## [0.53.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.52.1...0.53.0) (2026-08-14)


### Features

* deduplicate flag evaluation telemetry with SDK DedupingHook ([#266](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/266)) ([eb1ac9b](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/eb1ac9b8b467a41371b9a6740ed1b2cc27d7df47))

## [0.52.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.52.0...0.52.1) (2026-08-14)


### Bug Fixes

* **deps:** bump iOS Client SDK to 11.4.0 ([#267](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/267)) ([f26514e](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/f26514e40ae6710e0d153ff9a962e820404c8e25))

## [0.52.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.51.0...0.52.0) (2026-08-12)


### Features

* fix double-scaled masks and add imageQuality option ([#263](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/263)) ([dfb14be](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/dfb14beea7902dff53fdaf66be184ef675cbc1c2))

## [0.51.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.50.0...0.51.0) (2026-08-11)


### Features

* lite otel core ([#261](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/261)) ([15a2957](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/15a2957320c627956f01dcc0b7fd3e97c2f27aef))

## [0.50.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.49.0...0.50.0) (2026-08-04)


### Features

* Cut the dSYM upload build phase down to one line, and document symbolication ([#257](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/257)) ([9958dbc](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/9958dbcefc98ce036a2219cac3486620cb361429))

## [0.49.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.48.1...0.49.0) (2026-07-30)


### Features

* **crash:** report every thread, not just the crashed one ([#251](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/251)) ([965b458](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/965b45845ba5bffa33baf9a070441aed6cf701d0))
* **session-replay:** stop recording on unrecoverable initialization errors ([#255](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/255)) ([a08d9c7](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/a08d9c7681f85a29a4bcd9fb579bb572d28ce174))

## [0.48.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.48.0...0.48.1) (2026-07-28)


### Bug Fixes

* **session-replay:** build masks from presentation layers again ([#253](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/253)) ([7a4a886](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/7a4a886bddd42a41f16a98a4f22e28087e5e5867))

## [0.48.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.47.0...0.48.0) (2026-07-27)


### Features

* **crash:** structured Apple crash payload for symbolication ([#247](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/247)) ([544086e](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/544086e9dd8ec3a4bf78af1c309c1a8ffe115935))


### Bug Fixes

* de-flake FlushableWorker tests and scale timer leeway to interval ([#250](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/250)) ([24b4ade](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/24b4ade4dff8a215dfb47804794ca802283c345b))

## [0.47.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.46.3...0.47.0) (2026-07-21)


### Features

* **observability:** resolve React Native nativeID for click event.id ([#245](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/245)) ([587a5e9](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/587a5e902e01e598da9c7e59dfcbfed610d386e8))

## [0.46.3](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.46.2...0.46.3) (2026-07-06)


### Bug Fixes

* **session-replay:** explicit CameraUI type sets and camera TestApp sample ([#242](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/242)) ([3756946](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/375694643984fbfa01b1b44def4a53b23c6bdcc1))

## [0.46.2](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.46.1...0.46.2) (2026-07-01)


### Bug Fixes

* skip CameraUI layer subtrees to prevent fatal crash on iOS 26+ ([#240](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/240)) ([6efb2b5](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/6efb2b5c134a5aa9d632e8d3f326d2c5a802efb5))

## [0.46.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.46.0...0.46.1) (2026-06-25)


### Bug Fixes

* report service.name and service.version as resource attributes ([#236](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/236)) ([2b10d24](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2b10d24ccdbcca8e7a3f30af21bccb9fd2961e9c))

## [0.46.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.45.1...0.46.0) (2026-06-19)


### Features

* allow localhost testing ([#233](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/233)) ([b965035](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/b9650357a686ff385e23340b6356a4801d32c7eb))

## [0.45.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.45.0...0.45.1) (2026-06-18)


### Bug Fixes

* correlate manual trackClick screen_name only when defaulting to current screen ([#231](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/231)) ([593405c](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/593405c48b1b14996400bdbd2c439fd3e8875bf1))

## [0.45.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.44.0...0.45.0) (2026-06-18)


### Features

* richer click analytics (event.id/screen_id/screen_name, ldClick) + instrumentation gating ([#229](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/229)) ([ed5717d](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/ed5717d536404db387cd78d8db3f15e2afe11b9b))

## [0.44.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.43.0...0.44.0) (2026-06-15)


### Features

* configurable Session Replay capture scale ([#223](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/223)) ([19f8f26](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/19f8f26972aca6ec272b6b9e32b17ec08a66940c))


### Bug Fixes

* deflake FlushableWorker interval test via Dispatch timer ([#224](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/224)) ([1a1b7f1](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/1a1b7f126c1d784cf2ec294fe973e057fcee714b))

## [0.43.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.42.0...0.43.0) (2026-06-12)


### Features

* app_launch span + Session Replay Launch breadcrumb ([#221](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/221)) ([5f0b888](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/5f0b8887bf995e55f3fbb56af2ea4ad8ac04f80b))


### Bug Fixes

* include userIdentifier in Session Replay Identify payload ([#220](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/220)) ([e66f860](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/e66f8601b76e8e78c99e5b276fc08db659607aa2))

## [0.42.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.41.0...0.42.0) (2026-06-11)


### Features

* dictionary-based track API and Obj-C track bridge ([#218](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/218)) ([14746b7](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/14746b70860401b7a548ca9f4a932488d1a3ec32))
* richer Session Replay click descriptions (target text/selector) ([#217](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/217)) ([dd0134f](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/dd0134fd9f538bfff07376edf7dc5a69409787d0))

## [0.41.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.40.0...0.41.0) (2026-06-09)


### Features

* app_foreground / app_background lifecycle events (spans + Session Replay breadcrumbs) ([#214](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/214)) ([650e35d](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/650e35d68d082222a6ca19a609850d686f2f1b3e))

## [0.40.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.39.0...0.40.0) (2026-06-09)


### Features

* convex-hull mask drawing for drifted masks ([#208](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/208)) ([128a053](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/128a053709efd73c901ea6aebcdf8fc643d8ab25))

## [0.39.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.38.0...0.39.0) (2026-06-05)


### Features

* emit Track custom events in session replay ([#209](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/209)) ([5438cec](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/5438cec935f54ab47d2dab478ca46453c9bcf23c))
* screen views, navigation, and click taxonomy ([#210](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/210)) ([653c0fc](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/653c0fc6602a8bdebc47f21c0ac654cf7d302ce8))
* taps analytical options ([#211](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/211)) ([e72dc65](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/e72dc65e97ef8798b3c5f2aee0226a4c33192515))

## [0.38.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.37.0...0.38.0) (2026-06-03)


### Features

* add productAnalytics option, track API, taps ([#205](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/205)) ([9e02ed9](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/9e02ed95654f6f1b2ff8eb03aad3f2c12ab8157e))

## [0.37.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.36.0...0.37.0) (2026-05-29)


### Features

* Adds new Session Replay capture settings frameRate and renderStrategy ([#202](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/202)) ([69901aa](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/69901aaaf4677158b2fee19d5befba1fcfa2c7c0))


### Bug Fixes

* test app using config ([#204](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/204)) ([d7a5087](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/d7a50873a7db9c8771afdbe6e1c155d3219dd8e3))

## [0.36.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.35.0...0.36.0) (2026-05-28)


### Features

* session replay control with sampling and state management ([#200](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/200)) ([0fc7e85](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/0fc7e85b6238f8a00aa810e28cd62cb2dc71abee))
* **session-replay:** embed sessionId at creation time in push event payloads ([#189](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/189)) ([cafefbf](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/cafefbf083342daa0789223aefa5925492e89544))

## [0.35.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.34.1...0.35.0) (2026-05-23)


### Features

* use only one animation flush and and only in case of existing masks ([#191](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/191)) ([2a09883](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2a098836d54b3d468bdc37d277be71560ce01fd9))


### Bug Fixes

* iOS26 SwiftUI masking cases ([#195](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/195)) ([386d0ad](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/386d0ad4e0629c1a6dc876f3caf7d056e0c337ad))

## [0.34.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.34.0...0.34.1) (2026-05-07)


### Bug Fixes

* **replay:** propagate explicit mask/unmask state through view hierarchy ([#196](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/196)) ([95c8885](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/95c88858fb6772d8bab6da8c390786e15e270c22))

## [0.34.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.33.1...0.34.0) (2026-05-01)


### Features

* Remove SwiftProtoBuf dependency ([#193](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/193)) ([e90d0ff](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/e90d0ff009f12710f849fcd9a7820a0c5ece218a))

## [0.33.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.33.0...0.33.1) (2026-04-17)


### Bug Fixes

* tvOS detect background color ([#188](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/188)) ([2be36a5](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2be36a5a135cd66cfbda4ca7456754d3647a2625))

## [0.33.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.32.0...0.33.0) (2026-04-13)


### Features

* Support 8 byte colors + non-linearity in hash ([#185](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/185)) ([71e9066](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/71e90668bebfc848f6bec9741bff6ca61bb2d4f3))

## [0.32.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.31.0...0.32.0) (2026-04-10)


### Features

* RRWeb events for Keyboard press and RemoteControl press ([#175](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/175)) ([69595a2](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/69595a2702ecd89168c75dfe6065b4d440e363da))
* verbatim session for external session id ([#182](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/182)) ([2a8ab35](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2a8ab35f792ac451dddf5ea254952207ce549cb9))

## [0.31.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.30.0...0.31.0) (2026-04-09)


### Features

* Default empty attributes for Observability API ([#180](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/180)) ([5acfd84](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/5acfd847e171dff29af38d69d069cbe686ddd99e))

## [0.30.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.29.0...0.30.0) (2026-04-07)


### Features

* Allow attach custom span context to logs ([#178](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/178)) ([60e15bf](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/60e15bfc6d6e3eb77394f7480db6b21c8de4b585))
* Distro vs Sdk OpenTelemetry naming ([#176](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/176)) ([f98dff0](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/f98dff024679e39384eb3740aeaa56c820d17111))

## [0.29.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.28.0...0.29.0) (2026-04-02)


### Features

* Capture press events ([#172](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/172)) ([0244683](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/02446835c0b79f153c8f208c7cad0b02e562878c))


### Bug Fixes

* userAgent header for tvOS ([#174](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/174)) ([80b8ecf](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/80b8ecf954da63c11f5078e05122aa6b85bc9daa))

## [0.28.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.27.0...0.28.0) (2026-03-31)


### Features

* Optimize Image Diff 4x for DEBUG build, 2x for release build ([#169](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/169)) ([4baea20](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/4baea20a1e0512e84d0ff3ffb6f55dfdefc08440))


### Bug Fixes

* activespan race condition in logs  ([#171](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/171)) ([3fee22e](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/3fee22e38a22aba116df89092ecd90ce913244ab))

## [0.27.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.26.2...0.27.0) (2026-03-25)


### Features

* Traces bridge for MAUI ([#167](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/167)) ([9d7f561](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/9d7f561ffa1069e7b22d9cd0a31193db98e84425))


### Bug Fixes

* remove metrickit usage for tvOS target ([#168](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/168)) ([1813049](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/18130490805631ed643d6ffd92247a8830c6446d))
* remove orphaned submodule registration for benchmark app ([#164](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/164)) ([01fe5e7](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/01fe5e74dab6d3444f5c0f89980917f62192f799))

## [0.26.2](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.26.1...0.26.2) (2026-03-19)


### Bug Fixes

* switch to deltaPrefered aggregation for metrics ([#161](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/161)) ([ae50360](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/ae50360aae3e3b0e1835098029ebab052dd9b2e0))

## [0.26.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.26.0...0.26.1) (2026-03-18)


### Bug Fixes

* make iOS requests recognized by backend ([#159](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/159)) ([2155896](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2155896450a2b0695163254b94b3684b0e369fa9))

## [0.26.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.25.0...0.26.0) (2026-03-17)


### Features

* cocoapods support for session replay ([#153](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/153)) ([2aea30a](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2aea30a161eb5939c85cb4fd8f4d5ad70fa102a1))

## [0.25.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.24.0...0.25.0) (2026-03-14)


### Features

* Identify Proxy, Record and Logs for MAUI ([#149](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/149)) ([e2e55af](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/e2e55af224d2a7716162b45367ebfc725f28664b))

## [0.24.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.23.0...0.24.0) (2026-03-13)


### Features

* pod specs ([#150](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/150)) ([d0211ce](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/d0211ce247bba605d1d93c9b0856f15340a89cc3))

## [0.23.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.22.0...0.23.0) (2026-03-06)


### Features

* CPU utilization optimization in image diff calculations ([#146](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/146)) ([80e0cf8](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/80e0cf8a5f35d01a3715d6edb9470eb241c375ab))

## [0.22.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.21.0...0.22.0) (2026-03-05)


### Features

* Moves compression before buffer (Optimization) ([#144](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/144)) ([5bda445](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/5bda445ef584dd7218b9e19d5836e0bb2366538a))

## [0.21.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.20.0...0.21.0) (2026-02-27)


### Features

* Bridging hooks calls from MAUI ([#142](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/142)) ([915ef63](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/915ef63e8a23fa325f06e9652f8b0676069ccfbe))

## [0.20.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.19.0...0.20.0) (2026-02-19)


### Features

* external session id ([#136](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/136)) ([9c29451](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/9c29451abb9b27d0efc60fd3736519f58ca82e20))

## [0.19.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.18.2...0.19.0) (2026-02-18)


### Features

* Tile compression - backtracking layers level ([#137](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/137)) ([56d86da](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/56d86da9a4dff005de81102da4d38d517c443763))

## [0.18.2](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.18.1...0.18.2) (2026-02-10)


### Bug Fixes

* additional attributes only at session level ([#134](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/134)) ([7213846](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/7213846ddd80332a9c4f1259b2ff03d724826205))
* Make canonicalkey always from fullyQualifiedKey ([#109](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/109)) ([f1a6688](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/f1a6688ecba439f0ac6fec1a6b8708cd991d9960))
* o11y-1017 - add default resource attributes to plugin ([#132](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/132)) ([2924c59](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2924c59de82bf7276f253fc3667135b63000d3f3))

## [0.18.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.18.0...0.18.1) (2026-01-27)


### Bug Fixes

* handle transparency of masked views ([#130](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/130)) ([e16c143](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/e16c1431a72d102d2fd5b088008e15392127b869))

## [0.18.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.17.0...0.18.0) (2026-01-27)


### Features

* Interrupt capture in the middle of the process ([#128](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/128)) ([a07d1e0](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/a07d1e052d8edf0e3fba83f260c315fba90f55fb))
* remove DataCompression dependency by ld_gzip from sdk 11.1.0 ([#125](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/125)) ([0ffb711](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/0ffb71164e48c5064cc329e350990e602cd1ecd7))


### Bug Fixes

* turn off KSCrash zombie setting ([#129](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/129)) ([aefb6bd](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/aefb6bde58b7ad9c369247281cb6d6b2615ed3ac))

## [0.17.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.16.0...0.17.0) (2026-01-16)


### Features

* Add diagnostic of service version starting ([#119](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/119)) ([8264275](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/8264275a14793480d2435ecf99bbfd28f29c0538))
* Event queue early stop in buffer overflow ([#118](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/118)) ([4be2201](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/4be22015a52791dc6c073945ea41ea8242586c65))
* SR manual start/stop ([#124](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/124)) ([c4e1afb](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/c4e1afb50c4cd215f2178693d4aa300f84d68e9e))


### Bug Fixes

* crash reporting with kscrash not captured ([#122](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/122)) ([88e97f9](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/88e97f913bff8481520d6160bbca55c47d125b17))
* observability instance already exists ([#121](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/121)) ([8a03120](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/8a031205dc88b0164812c9331293b8a64f45aecb))

## [0.16.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.15.2...0.16.0) (2026-01-14)


### Features

* metric kit & kscrash crash reporting option ([#114](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/114)) ([f77fc79](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/f77fc790f3c2a4598b820b8d60301017e4dc4dea))


### Bug Fixes

* flag evaluation span name ([#117](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/117)) ([9a8b12d](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/9a8b12d2fc887c6c621fa05f95d96d3913a01f33))

## [0.15.2](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.15.1...0.15.2) (2026-01-12)


### Bug Fixes

* make unlock await aware ([#111](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/111)) ([480ecd4](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/480ecd41e5d9e749022ed5f323de969c35c33f74))

## [0.15.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.15.0...0.15.1) (2026-01-09)


### Bug Fixes

* ldMask interfere with hit view testing ([#108](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/108)) ([c5349b0](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/c5349b0f08fcd59ac91d4db4d8e45f56a05a4e3e))

## [0.15.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.14.0...0.15.0) (2026-01-05)


### Features

* Deduplicate images before buffering ([#107](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/107)) ([eea5821](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/eea5821e412cc2f70709797fa9668bc238b747ec))
* Gzip compression of graphql request ([#105](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/105)) ([07415de](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/07415deb559e491978cd952af95450b2b9bc7a96))

## [0.14.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.13.1...0.14.0) (2025-12-16)


### Features

* Flush buffers on going to app switcher ([#104](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/104)) ([1cd74be](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/1cd74bea3d1ef5f54e9b8d95d4660c42d9284db4))
* Limit accumulating canvas buffer ([#101](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/101)) ([0a531f5](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/0a531f546fd1e0995497963551d1235461d93bed))


### Bug Fixes

* UIDevice.current.orientation.isLandscape not main thread access ([#102](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/102)) ([d8ffa0a](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/d8ffa0a34e6f8f717a01ecd5dea9f7dc925a2ccc))

## [0.13.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.13.0...0.13.1) (2025-12-12)


### Bug Fixes

* Rewrite AppLifeCycleManager onto Combine ([#95](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/95)) ([cb4c21d](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/cb4c21dd780b906a6fb250489b8c412258eac05e))

## [0.13.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.12.1...0.13.0) (2025-12-12)


### Features

* Identify support (OBS + SR) ([#93](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/93)) ([432f75c](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/432f75c4d47bf4e7c51cc5c68aacb13d366871d2))

## [0.12.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.12.0...0.12.1) (2025-12-09)


### Bug Fixes

* hold broadcaster until deinit finishes ([#90](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/90)) ([8a00733](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/8a007335d2977a14b91dfdd2e1ece933bbb3626e))
* Remove double image workaround for RRWeb ([#92](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/92)) ([4faede4](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/4faede43902b382cc5f6f76938af6b89cd1843a2))

## [0.12.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.11.1...0.12.0) (2025-12-08)


### Features

* add cocoapods support ([#87](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/87)) ([cb0fa51](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/cb0fa513eeda69d248dd53b30c66bed9812831ed))


### Bug Fixes

* Resolve sigabrt crash due that LDClient is not Obj-c class ([#89](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/89)) ([1c704e4](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/1c704e4a1ace00b572fb87e733180c21f6fa1d2d))

## [0.11.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.11.0...0.11.1) (2025-11-26)


### Bug Fixes

* remove uiwebview, it is not allowed in appstore ([#85](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/85)) ([b3908f1](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/b3908f154f4ceccc53099e2ca524ad4776438874))

## [0.11.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.10.0...0.11.0) (2025-11-18)


### Features

* launch times multi-scene support ([#83](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/83)) ([f3c385d](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/f3c385d41eab5d34eabe8e7ec69838cbb6baf798))


### Bug Fixes

* Delayed masks for SwiftUI ([#82](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/82)) ([157bfee](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/157bfee3deac92b15e40ce5680fdd5133003adea))

## [0.10.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.9.2...0.10.0) (2025-11-15)


### Features

* ignore masking ([#80](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/80)) ([1372064](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/1372064e6b5454750df2e56a7d9c9c23bc7b6687))
* options refactor ([#75](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/75)) ([b442cbc](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/b442cbc315ac4b45345a770987bd0c122adfa289))
* refactor instrumentation options ([#77](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/77)) ([ebc2e24](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/ebc2e2489ecbdcbc83f6e04f82c430c457e5d008))


### Bug Fixes

* touch throttle ([#81](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/81)) ([6d1cd15](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/6d1cd151514618bcc6778f76b006d973442569ee))

## [0.9.2](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.9.1...0.9.2) (2025-11-05)


### Bug Fixes

* user snap tap ([#72](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/72)) ([341ec7a](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/341ec7a61a044aa669c33e36c553ee3084cf1a76))

## [0.9.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.9.0...0.9.1) (2025-11-05)


### Bug Fixes

* Otlp Trace Exporters to Event Exporter ([#70](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/70)) ([cfa92fb](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/cfa92fb851a4eea180ad70149a49505111916013))

## [0.9.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.8.1...0.9.0) (2025-11-04)


### Features

* cold, warm and hot launch times meter ([#66](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/66)) ([060338b](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/060338b8e982a1cc4e84cf309a0ee337b7d94fab))


### Bug Fixes

* Make Session Replay stable for offline or intermittent network ([#67](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/67)) ([4ff18c5](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/4ff18c5a6ed951d3e3a0710d48574df7257061b5))

## [0.8.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.8.0...0.8.1) (2025-10-29)


### Bug Fixes

* report SDK version in resource attributes ([#63](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/63)) ([8a79ddb](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/8a79ddbeea5478dc3606f936fe139fe2c125cda2))
* report SDK version in resource attributes (fixup! [#63](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/63)) ([#65](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/65)) ([14a5cbe](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/14a5cbe201125f782b586a3d017c516d3a307fbf))

## [0.8.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.7.2...0.8.0) (2025-10-29)


### Features

* Bump ios-sdk version to 10.0.0 ([ed5958d](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/ed5958d45651880704ef6ad15ed473b3908b11a3))
* Bump ios-sdk version to 10.0.0 ([#60](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/60)) ([ed5958d](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/ed5958d45651880704ef6ad15ed473b3908b11a3))

## [0.7.2](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.7.1...0.7.2) (2025-10-29)


### Bug Fixes

* put Package.resolved into gitignore ([61b9d78](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/61b9d78a8932a86b776ef52bce79a73aa75ef557))
* put Package.resolved into gitignore ([#57](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/57)) ([61b9d78](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/61b9d78a8932a86b776ef52bce79a73aa75ef557))

## [0.7.1](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.7.0...0.7.1) (2025-10-28)


### Bug Fixes

* fetching exact version of package ([#55](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/55)) ([b924acb](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/b924acbbbfea6e035f29171b7b5753a436a0df3e))

## [0.7.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.6.0...0.7.0) (2025-10-28)


### Features

* Session Replay improvements ([#53](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/53)) ([45c4cbc](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/45c4cbc96778086ec194639e2215b589a6f36ccb))

## [0.6.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.5.0...0.6.0) (2025-10-27)


### Features

* App life cycle logging ([#48](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/48)) ([ada7cdf](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/ada7cdf19503f6fe6acbbd6420c6f544f362573b))
* hide TV app keyboard ([65215ef](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/65215ef6c312aae1cb3ed287593ceaf4d2e59da1))
* hide TV app keyboard ([#49](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/49)) ([65215ef](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/65215ef6c312aae1cb3ed287593ceaf4d2e59da1))
* pass orientation flag ([a7bb21a](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/a7bb21a597594b652f7506d29e86fd23c6366f58))
* pass orientation flag ([#50](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/50)) ([a7bb21a](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/a7bb21a597594b652f7506d29e86fd23c6366f58))

## [0.5.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/0.4.0...v0.5.0) (2025-10-24)


### Features

* log memory warnings instrumentation ([#40](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/40)) ([4f9ccf0](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/4f9ccf0e7e4fb42891eb3ef8b059cb002768cc4c))
* maskWebView option and accesibilityIdentifier support ([#44](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/44)) ([7d029bd](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/7d029bde30c4ce0d12bfd8c0ada9eef32c0cec6a))
* Session Replay App Life Cycle ([#45](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/45)) ([5a2fc4d](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/5a2fc4d94bd979afcf43e78b31dc0055ea2f7e61))
* **system-metrics:** add auto instrumentation for cpu and memory ([#36](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/36)) ([95ca6fc](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/95ca6fc1799af4c2786ce21f8207fc1e02815c44))


### Bug Fixes

* Limit Package.swift to iOS and TV ([#34](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/34)) ([7d76b65](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/7d76b655947baebd59228a629d2195737316bc2e))

## [0.4.0](https://github.com/launchdarkly/swift-launchdarkly-observability/compare/swift-launchdarkly-observability-v0.3.0...swift-launchdarkly-observability-v0.4.0) (2025-10-23)


### Features

* Add GraphQL Client ([5e52365](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/5e5236594cc71cae09ecc116d64c43c45fffd2e5))
* add gzip compression ([d2133a7](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/d2133a7f37360c7bc643542cad652b3c4bb905d6))
* Add LightWeight GraphQL Client ([ed9f6b5](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/ed9f6b574d4efa8f3b2ee4e55816c8aec7c7b24d))
* Add LightWeight GraphQL Client ([#12](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/12)) ([ed9f6b5](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/ed9f6b574d4efa8f3b2ee4e55816c8aec7c7b24d))
* add standard output logger for debug ([#16](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/16)) ([435f4cb](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/435f4cbc02741c03b9b946f1c199fe3316d67b69))
* add tap handler, send span ([#7](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/7)) ([96cf5ef](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/96cf5efdcf52e9e60036ee03f54edc75f1c6a024))
* add timeout for custom crash filter as param (10s default) ([daaa111](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/daaa111e1c07ab98404118d780368077c1781615))
* instrumentation and session managers ([b6f1c05](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/b6f1c0569fed64a366d238d206157876c7a43ed6))
* instrumentation and session managers ([#1](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/1)) ([a072154](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/a07215428effa396df84a625c66c23600592608e))
* instrumentation, client, sdk, crash report, network ([2255e48](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/2255e4835db75261f35ac4a02887d4f27ae24256))
* instrumentation, client, sdk, crash report, network ([#5](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/5)) ([df712ab](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/df712abbd45e20021fcdc0fcc4bb902f770480be))
* ios26 transition ([0853a19](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/0853a192fe3ae4735e6a27ddc9969cf74056965a))
* plugin implementation ([c38588c](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/c38588ca04b0c1f7e73af6e4f28ecaacf0f4f9da))
* plugin implementation ([#4](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/4)) ([1849209](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/184920966ba6973829e5efdd6d58435a428e09aa))
* sampling api ([#10](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/10)) ([242149f](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/242149fd2bcf7c3b519a1f6a2c20df7c99c067d7))
* set sampling config via graphql client ([#19](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/19)) ([500f550](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/500f550c51aac65a6c47a18a402668b15fdad52f))
* swipe tracker ([4fca19d](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/4fca19d30942554a981cb9a3a44a5f9233cc3e95))
* swipe tracker ([#13](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/13)) ([0a302d7](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/0a302d75e26c73f4a63dc6f577761cce937c9061))
* **system-metrics:** add auto instrumentation for cpu and memory ([#36](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/36)) ([95ca6fc](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/95ca6fc1799af4c2786ce21f8207fc1e02815c44))
* use apple format for crash report ([1390973](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/1390973f075f5d3185e31681dc8bbe3f7b5013b1))


### Bug Fixes

* compilation ([bdd3e22](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/bdd3e22cdf88f55271a120be9157db81477358c6))
* eval hook ([2749468](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/27494681da2b1116ad0ed17e26b9bd57a145bb15))
* eval hook ([#8](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/8)) ([4b60b80](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/4b60b80ce25c3e19760b59efbe9446b8bda41484))
* get sampling config ([#21](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/21)) ([12e35c7](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/12e35c71dfc99662f4da5738dea2546d4ded70ec))
* guard inconsistent [weak self] ([59dce74](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/59dce7445a70463731ea6d7295bafc9dc1774e89))
* Limit Package.swift to iOS and TV ([#34](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/34)) ([7d76b65](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/7d76b655947baebd59228a629d2195737316bc2e))
* requirement 1.2.3.6 span name in eval hook ([#14](https://github.com/launchdarkly/swift-launchdarkly-observability/issues/14)) ([ad15ef9](https://github.com/launchdarkly/swift-launchdarkly-observability/commit/ad15ef97142d196a1af09532690bbb3d03eda253))
