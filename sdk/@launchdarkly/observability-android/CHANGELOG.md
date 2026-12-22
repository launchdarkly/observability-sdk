# Changelog

## [0.73.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.72.1...launchdarkly-observability-android-0.73.0) (2026-12-22)


### Features

* **android:** reuse session replay bitmaps across captures ([#968](https://github.com/launchdarkly/observability-sdk/issues/968)) ([15cb15e](https://github.com/launchdarkly/observability-sdk/commit/15cb15e22fec3c2b85529a2d57a8f7542c19fa0a))

## [0.72.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.72.0...launchdarkly-observability-android-0.72.1) (2026-12-21)


### Bug Fixes

* **android:** keep masks aligned with adjustPan keyboard shift on the Canvas capture path ([#967](https://github.com/launchdarkly/observability-sdk/issues/967)) ([5fb2547](https://github.com/launchdarkly/observability-sdk/commit/5fb2547a3d4625c2ba0f56b25fe07d70b7684e97))

## [0.72.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.71.0...launchdarkly-observability-android-0.72.0) (2026-12-15)


### Features

* **android:** add uploadInterval option and a parent for bridge track ([#954](https://github.com/launchdarkly/observability-sdk/issues/954)) ([b2d2cbe](https://github.com/launchdarkly/observability-sdk/commit/b2d2cbea8ebd23353cefaa75042f68761244a214))

## [0.71.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.70.2...launchdarkly-observability-android-0.71.0) (2026-12-08)


### Features

* **android:** persist undelivered events to disk and restore them at next launch ([#917](https://github.com/launchdarkly/observability-sdk/issues/917)) ([90ea27a](https://github.com/launchdarkly/observability-sdk/commit/90ea27acf0ad412bd7f231c80892e372efe98052))

## [0.70.2](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.70.1...launchdarkly-observability-android-0.70.2) (2026-12-03)


### Bug Fixes

* **android:** position session replay masks under legacy view tweens ([#910](https://github.com/launchdarkly/observability-sdk/issues/910)) ([a65e726](https://github.com/launchdarkly/observability-sdk/commit/a65e7264fba69534a033d02440b6146f1e8bfcdc))
* **android:** restore Java overloads for Observability and LDObserve.init, and match the Flutter smoothie flow in the e2e app ([#909](https://github.com/launchdarkly/observability-sdk/issues/909)) ([ecd52f7](https://github.com/launchdarkly/observability-sdk/commit/ecd52f741cc816a4ef6bc6a3d8a5c0eed7116d97))

## [0.70.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.70.0...launchdarkly-observability-android-0.70.1) (2026-11-30)


### Bug Fixes

* **android:** run Session Replay on the primary environment only ([#895](https://github.com/launchdarkly/observability-sdk/issues/895)) ([742a98c](https://github.com/launchdarkly/observability-sdk/commit/742a98c2b88dc93d7f5e56805b6898c0934cfd3d))


### Performance Improvements

* **android:** keep replay image base64 as bytes until it is written to JSON ([#901](https://github.com/launchdarkly/observability-sdk/issues/901)) ([0aa316b](https://github.com/launchdarkly/observability-sdk/commit/0aa316bfefcb20bc8926fa64591fb44ee4f345db))

## [0.70.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.69.1...launchdarkly-observability-android-0.70.0) (2026-11-06)


### Features

* **android:** add setAttributes and removeAttributes ([#860](https://github.com/launchdarkly/observability-sdk/issues/860)) ([a1c02b2](https://github.com/launchdarkly/observability-sdk/commit/a1c02b2b246bd6c27ad8d4f11324968d91271c47))

## [0.69.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.69.0...launchdarkly-observability-android-0.69.1) (2026-10-21)


### Bug Fixes

* **android:** match sampling regexes as substrings and skip invalid patterns ([#836](https://github.com/launchdarkly/observability-sdk/issues/836)) ([76127ee](https://github.com/launchdarkly/observability-sdk/commit/76127eef5545f9415af0a9b98e6605956cb6c0d4))

## [0.69.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.68.1...launchdarkly-observability-android-0.69.0) (2026-09-30)


### Features

* **observability-android:** report the outcome of LDReplay.start and allow forcing past sampling ([#783](https://github.com/launchdarkly/observability-sdk/issues/783)) ([dd5d71c](https://github.com/launchdarkly/observability-sdk/commit/dd5d71c6ad005cd5df77f7c3ab59cb8f51cdfc49))

## [0.68.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.68.0...launchdarkly-observability-android-0.68.1) (2026-09-24)


### Bug Fixes

* **observability-android:** honor ObservabilityOptions.enabled ([#778](https://github.com/launchdarkly/observability-sdk/issues/778)) ([23f5ebc](https://github.com/launchdarkly/observability-sdk/commit/23f5ebc8dad2d2c2ef0f27f8a1ed91795ecd627f))

## [0.68.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.67.0...launchdarkly-observability-android-0.68.0) (2026-09-15)


### Features

* **flutter:** record screen views (Navigate) from Dart ([#627](https://github.com/launchdarkly/observability-sdk/issues/627)) ([cdd2190](https://github.com/launchdarkly/observability-sdk/commit/cdd219004a83ff59ff9e827e4e99da567ea4adbb))

## [0.67.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.66.1...launchdarkly-observability-android-0.67.0) (2026-09-15)


### Features

* **observability-android:** emit every click through one funnel and let embedders report their own targets ([#763](https://github.com/launchdarkly/observability-sdk/issues/763)) ([7cab681](https://github.com/launchdarkly/observability-sdk/commit/7cab681a86a713a688aefe57c0193f06f1ba8d1d))

## [0.66.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.66.0...launchdarkly-observability-android-0.66.1) (2026-08-19)


### Bug Fixes

* **android:** anchor session replay masks to the rendered frame and cover stretch overscroll (Rubber animation) ([#739](https://github.com/launchdarkly/observability-sdk/issues/739)) ([b2f151a](https://github.com/launchdarkly/observability-sdk/commit/b2f151a287904dfc461db2beaaa6a1529e062bad))

## [0.66.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.65.1...launchdarkly-observability-android-0.66.0) (2026-08-13)


### Features

* **android:** deduplicate flag evaluation telemetry with SDK DedupingHook ([#723](https://github.com/launchdarkly/observability-sdk/issues/723)) ([90d5e87](https://github.com/launchdarkly/observability-sdk/commit/90d5e87b955b7ec15247e4236e11f60b1a44b2b3))

## [0.65.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.65.0...launchdarkly-observability-android-0.65.1) (2026-08-13)


### Bug Fixes

* **deps:** bump mobile bridges to observability-android 0.65.0 and client SDK 5.13.3 ([#720](https://github.com/launchdarkly/observability-sdk/issues/720)) ([b951c0c](https://github.com/launchdarkly/observability-sdk/commit/b951c0c038f99cb5025abf104b08865f1e24fe7a))

## [0.65.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.64.0...launchdarkly-observability-android-0.65.0) (2026-08-12)


### Features

* Android scale issues and imageQuality option ([#716](https://github.com/launchdarkly/observability-sdk/issues/716)) ([acacd0e](https://github.com/launchdarkly/observability-sdk/commit/acacd0e5cc637cf879572431b266c342eff2d2fb))

## [0.64.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.63.0...launchdarkly-observability-android-0.64.0) (2026-08-04)


### Features

* Let R8 identify the Android example's mapping, and name the platform in sample errors ([#704](https://github.com/launchdarkly/observability-sdk/issues/704)) ([4961e54](https://github.com/launchdarkly/observability-sdk/commit/4961e54e085ce952c6b35a0a86983cb349eeac86))

## [0.63.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.62.0...launchdarkly-observability-android-0.63.0) (2026-07-31)


### Features

* **android:** stop session replay on unrecoverable initialization errors ([#698](https://github.com/launchdarkly/observability-sdk/issues/698)) ([2982a7a](https://github.com/launchdarkly/observability-sdk/commit/2982a7ac324f651dff8f827a62983aabba767a03))

## [0.62.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.61.1...launchdarkly-observability-android-0.62.0) (2026-07-22)


### Features

* **react-native:** stable click id via nativeID and &lt;LDClick&gt; ([#683](https://github.com/launchdarkly/observability-sdk/issues/683)) ([e9da376](https://github.com/launchdarkly/observability-sdk/commit/e9da376c5725f10076df28edc3417f5e1c6ebea3))

## [0.61.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.61.0...launchdarkly-observability-android-0.61.1) (2026-07-21)


### Bug Fixes

* **observability:** skip touch-transparent overlays when resolving Android click targets ([#685](https://github.com/launchdarkly/observability-sdk/issues/685)) ([7eedd03](https://github.com/launchdarkly/observability-sdk/commit/7eedd03eb45ddb519ad2f2409753e8ac94cc7f21))

## [0.61.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.60.0...launchdarkly-observability-android-0.61.0) (2026-07-20)


### Features

* React Native + Android symbolication (symbols_id) ([#678](https://github.com/launchdarkly/observability-sdk/issues/678)) ([2694011](https://github.com/launchdarkly/observability-sdk/commit/26940113ee7777cbcf58702f90d6cf865377af35))

## [0.60.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.59.0...launchdarkly-observability-android-0.60.0) (2026-06-30)


### Features

* client-side sampleRate to Android session replay ([#660](https://github.com/launchdarkly/observability-sdk/issues/660)) ([44b0e44](https://github.com/launchdarkly/observability-sdk/commit/44b0e44142ce799a2cc82aee7e77e8e032304945))

## [0.59.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.58.0...launchdarkly-observability-android-0.59.0) (2026-06-25)


### Features

* **observability-android:** support external session id ([#647](https://github.com/launchdarkly/observability-sdk/issues/647)) ([48c83ba](https://github.com/launchdarkly/observability-sdk/commit/48c83ba94befa880f1f9f0c8d933ff22d8762de4))


### Bug Fixes

* **observability-android:** report service.name and service.version as resource attributes ([#646](https://github.com/launchdarkly/observability-sdk/issues/646)) ([f19b704](https://github.com/launchdarkly/observability-sdk/commit/f19b70475858014e286f61dad40d0cff0d045a17))

## [0.58.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.57.0...launchdarkly-observability-android-0.58.0) (2026-06-18)


### Features

* richer click analytics (ldId, screen_id/screen_name) + touch-capture gating + lifecycle span cleanup ([#634](https://github.com/launchdarkly/observability-sdk/issues/634)) ([91f5816](https://github.com/launchdarkly/observability-sdk/commit/91f5816d0db59cc55f33c651a3c7eab806208c73))

## [0.57.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.56.0...launchdarkly-observability-android-0.57.0) (2026-06-12)


### Features

* **android:** app_launch span + Session Replay Launch breadcrumb ([#620](https://github.com/launchdarkly/observability-sdk/issues/620)) ([1822333](https://github.com/launchdarkly/observability-sdk/commit/18223336dcf2ec19cb38658e5c299c0c043c5c72))
* **flutter:** propagate appLifecycle + appLaunch analytics options ([#621](https://github.com/launchdarkly/observability-sdk/issues/621)) ([3cb99be](https://github.com/launchdarkly/observability-sdk/commit/3cb99be9ef92af0d1ded32aab00f7d042986c7c7))


### Bug Fixes

* include userIdentifier in Session Replay Identify payload ([#619](https://github.com/launchdarkly/observability-sdk/issues/619)) ([d6dc9be](https://github.com/launchdarkly/observability-sdk/commit/d6dc9be3aa5f59b3f8af43a81249e07e3e98d9af))

## [0.56.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.55.0...launchdarkly-observability-android-0.56.0) (2026-06-11)


### Features

* Flutter track API (LDObserve.track + afterTrack hook) ([#612](https://github.com/launchdarkly/observability-sdk/issues/612)) ([4d58af4](https://github.com/launchdarkly/observability-sdk/commit/4d58af408f3dcfc181b23c67350aa761a59db2b8))
* richer Session Replay click descriptions (target text/selector) ([#613](https://github.com/launchdarkly/observability-sdk/issues/613)) ([ff138da](https://github.com/launchdarkly/observability-sdk/commit/ff138da07008ac64a16611531ed6eb34675d4aba))

## [0.55.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.54.0...launchdarkly-observability-android-0.55.0) (2026-06-09)


### Features

* app_foreground / app_background lifecycle events (spans + Session Replay breadcrumbs) ([#609](https://github.com/launchdarkly/observability-sdk/issues/609)) ([69173b8](https://github.com/launchdarkly/observability-sdk/commit/69173b85735993bdec106b90201fef84739eaaaf))

## [0.54.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.53.0...launchdarkly-observability-android-0.54.0) (2026-06-09)


### Features

* Android - Java-friendly option builders and a pure-Java e2e variant ([#605](https://github.com/launchdarkly/observability-sdk/issues/605)) ([46ca6b9](https://github.com/launchdarkly/observability-sdk/commit/46ca6b90c5857532e3eaf99a8e9f692517302e61))

## [0.53.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.52.0...launchdarkly-observability-android-0.53.0) (2026-06-05)


### Features

* Android - emit Track custom events in session replay ([#598](https://github.com/launchdarkly/observability-sdk/issues/598)) ([1339190](https://github.com/launchdarkly/observability-sdk/commit/13391902d6529dd5a1df5601457f368b8bd7bc56))
* Android - masking improvements, privacy options, and session replay updates ([#600](https://github.com/launchdarkly/observability-sdk/issues/600)) ([b0bfb11](https://github.com/launchdarkly/observability-sdk/commit/b0bfb114b7eb129bf01ba4be39ee9c7cb5e53155))
* Android - screen views, navigation, and click taxonomy ([#599](https://github.com/launchdarkly/observability-sdk/issues/599)) ([c1e4c5b](https://github.com/launchdarkly/observability-sdk/commit/c1e4c5bb07dcd20b1fa243d9747a63569e2a14fe))

## [0.52.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.51.0...launchdarkly-observability-android-0.52.0) (2026-06-04)


### Features

* MAUI  API revamp ([#573](https://github.com/launchdarkly/observability-sdk/issues/573)) ([c2dfa64](https://github.com/launchdarkly/observability-sdk/commit/c2dfa64a55aad59af02002401a3b004852e15b20))

## [0.51.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.50.0...launchdarkly-observability-android-0.51.0) (2026-06-03)


### Features

* Android - Rename track span event  ([#586](https://github.com/launchdarkly/observability-sdk/issues/586)) ([2f5b066](https://github.com/launchdarkly/observability-sdk/commit/2f5b0667385b59181d3e1970234fc7bcae08aa19))

## [0.50.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.49.0...launchdarkly-observability-android-0.50.0) (2026-06-02)


### Features

* Android track API and productAnalytics options ([#577](https://github.com/launchdarkly/observability-sdk/issues/577)) ([69cd085](https://github.com/launchdarkly/observability-sdk/commit/69cd085a7feb8929e32c1d81e03b1a7c84ebe214))

## [0.49.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.48.0...launchdarkly-observability-android-0.49.0) (2026-06-02)


### Features

* Android SR options frameRate to match with iOS ([#572](https://github.com/launchdarkly/observability-sdk/issues/572)) ([4afd17b](https://github.com/launchdarkly/observability-sdk/commit/4afd17baef64b60534f9833e79a12c58687f34b7))

## [0.48.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.47.0...launchdarkly-observability-android-0.48.0) (2026-05-28)


### Features

* Flutter basic masking ([#570](https://github.com/launchdarkly/observability-sdk/issues/570)) ([eaa6c51](https://github.com/launchdarkly/observability-sdk/commit/eaa6c51cc039a75fab461b11f251a600fe03cf1a))
* Flutter dual support of Cocoapods and SPM ([#567](https://github.com/launchdarkly/observability-sdk/issues/567)) ([6b42a1f](https://github.com/launchdarkly/observability-sdk/commit/6b42a1f2849b2c2427d7de52838a772d0f7f6772))

## [0.47.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.46.0...launchdarkly-observability-android-0.47.0) (2026-05-27)


### Features

* Android - support SurfaceView ([#563](https://github.com/launchdarkly/observability-sdk/issues/563)) ([f142c1e](https://github.com/launchdarkly/observability-sdk/commit/f142c1e857880713aa6312e23ee7e4aea545700a))
* session replay control with sampling and state management ([#566](https://github.com/launchdarkly/observability-sdk/issues/566)) ([72e0701](https://github.com/launchdarkly/observability-sdk/commit/72e0701bf65374467bbcdc3f8210908b26b398a1))

## [0.46.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.45.0...launchdarkly-observability-android-0.46.0) (2026-05-08)


### Features

* Android LDObserve / LDReplay thread-safe API ([#537](https://github.com/launchdarkly/observability-sdk/issues/537)) ([9381073](https://github.com/launchdarkly/observability-sdk/commit/9381073eced2933a4b2e7d04ad90cbdb15c0ff3f))

## [0.45.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.44.0...launchdarkly-observability-android-0.45.0) (2026-05-05)


### Features

* **android:** add features needed for react native android session replay masking ([#527](https://github.com/launchdarkly/observability-sdk/issues/527)) ([9431a00](https://github.com/launchdarkly/observability-sdk/commit/9431a000d37da14d41e654759f5d3a96e998c8af))

## [0.44.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.43.0...launchdarkly-observability-android-0.44.0) (2026-05-05)


### Features

* Android O11Y cost based buffering + JSON exporters ([#525](https://github.com/launchdarkly/observability-sdk/issues/525)) ([01e6b07](https://github.com/launchdarkly/observability-sdk/commit/01e6b074b8cd745735980471ce3971e87593ecbe))

## [0.43.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.42.0...launchdarkly-observability-android-0.43.0) (2026-05-01)


### Features

* **android:** add unmaskXMLViewIds to PrivacyProfile ([#522](https://github.com/launchdarkly/observability-sdk/issues/522)) ([5831209](https://github.com/launchdarkly/observability-sdk/commit/583120995dd64d4b85925f3f2bcdb111b1bb1478))
* **android:** update session replay masking precedence rules ([#518](https://github.com/launchdarkly/observability-sdk/issues/518)) ([4299d1e](https://github.com/launchdarkly/observability-sdk/commit/4299d1e65bdf7d3056b92631ba7eb1e36e3e96f5))

## [0.42.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.41.0...launchdarkly-observability-android-0.42.0) (2026-04-29)


### Features

* Android - downgrade Kotlin to 2.0.21, upgrade JVM to 11 ([#508](https://github.com/launchdarkly/observability-sdk/issues/508)) ([cc0fe6b](https://github.com/launchdarkly/observability-sdk/commit/cc0fe6bdce2088fc78683937efe70db976709b21))

## [0.41.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.40.0...launchdarkly-observability-android-0.41.0) (2026-04-24)


### Features

* **react-native:** Propagate LDContext to Android session replay via afterIdentify hook ([#495](https://github.com/launchdarkly/observability-sdk/issues/495)) ([8179a8e](https://github.com/launchdarkly/observability-sdk/commit/8179a8e5f632fdad86cc52f2acdf19bd51acff2a))

## [0.40.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.39.0...launchdarkly-observability-android-0.40.0) (2026-04-18)


### Features

* 50% decrease Nuget Android part in MAUI  ([#469](https://github.com/launchdarkly/observability-sdk/issues/469)) ([83d49af](https://github.com/launchdarkly/observability-sdk/commit/83d49afb536237a36b3e69e5de1641809b2a838b))

## [0.39.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.38.0...launchdarkly-observability-android-0.39.0) (2026-04-17)


### Features

* [SDK-2197] Add `LDReplay. registerActivity()` method for React Native. ([#472](https://github.com/launchdarkly/observability-sdk/issues/472)) ([f99b566](https://github.com/launchdarkly/observability-sdk/commit/f99b5660f68ac8ec1edf94f27e9eb29dea7c4d93))

## [0.38.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.37.0...launchdarkly-observability-android-0.38.0) (2026-04-13)


### Features

* Support 8 byte colors + non-linearity in hash ([#466](https://github.com/launchdarkly/observability-sdk/issues/466)) ([934d09a](https://github.com/launchdarkly/observability-sdk/commit/934d09a3041eb69945e823a2a12f13709d82d14a))

## [0.37.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.36.0...launchdarkly-observability-android-0.37.0) (2026-04-09)


### Features

* MAUI Network tracing 0.8.0 ([#463](https://github.com/launchdarkly/observability-sdk/issues/463)) ([0e2482b](https://github.com/launchdarkly/observability-sdk/commit/0e2482b61e59f4e935c053633974e95fef26fa85))

## [0.36.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.35.0...launchdarkly-observability-android-0.36.0) (2026-04-08)


### Features

* allow attach span context to logs ([#460](https://github.com/launchdarkly/observability-sdk/issues/460)) ([19ae071](https://github.com/launchdarkly/observability-sdk/commit/19ae071b6a89d9d47814ce4edea16b57f8cec3da))

## [0.35.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.34.1...launchdarkly-observability-android-0.35.0) (2026-04-03)


### Features

* Android Distro vs Sdk OpenTelemetry naming ([#458](https://github.com/launchdarkly/observability-sdk/issues/458)) ([edf968b](https://github.com/launchdarkly/observability-sdk/commit/edf968b52db17d40d9bca634810f5403e32b8830))

## [0.34.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.34.0...launchdarkly-observability-android-0.34.1) (2026-03-28)


### Bug Fixes

* move Otel testing library out production runtime ([#446](https://github.com/launchdarkly/observability-sdk/issues/446)) ([8a8ef34](https://github.com/launchdarkly/observability-sdk/commit/8a8ef344c15bedfa562d28dbb4904ceb0cdf34a3))

## [0.34.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.33.0...launchdarkly-observability-android-0.34.0) (2026-03-27)


### Features

* o3 level optimization for image diffing ([#443](https://github.com/launchdarkly/observability-sdk/issues/443)) ([9045142](https://github.com/launchdarkly/observability-sdk/commit/9045142c7455b3f12574a1aacd21e582c89d8680))


### Bug Fixes

* Build warnings and compatibility issues across Android and MAUI (.NET) SDKs. ([#439](https://github.com/launchdarkly/observability-sdk/issues/439)) ([47c4640](https://github.com/launchdarkly/observability-sdk/commit/47c4640612bb0d769f6e1cde6c98e7c7683520d9))

## [0.33.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.32.0...launchdarkly-observability-android-0.33.0) (2026-03-27)


### Features

* Support Traces, Logs, Metrics in mobile dotnet 0.5.0 ([#428](https://github.com/launchdarkly/observability-sdk/issues/428)) ([8e9483a](https://github.com/launchdarkly/observability-sdk/commit/8e9483aadf13954e843b8ac8b8574a46456a4694))

## [0.32.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.31.0...launchdarkly-observability-android-0.32.0) (2026-03-26)


### Features

* **@launchdarkly/session-replay-react-native:** use cocoapods for native session replay ([#434](https://github.com/launchdarkly/observability-sdk/issues/434)) ([41988e1](https://github.com/launchdarkly/observability-sdk/commit/41988e196b02901964efdad0e25f892d5ba55fc4))
* MAUI integration hooks and refactor for 0.4.1 nuget ([#425](https://github.com/launchdarkly/observability-sdk/issues/425)) ([33f6d6c](https://github.com/launchdarkly/observability-sdk/commit/33f6d6c29639520e6c8b303047f4659d1016dc3d))

## [0.31.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.30.0...launchdarkly-observability-android-0.31.0) (2026-03-09)


### Features

* Use C and NEON for hashing (Optimization) 100x on Pixel 8 ([#415](https://github.com/launchdarkly/observability-sdk/issues/415)) ([e7c78ab](https://github.com/launchdarkly/observability-sdk/commit/e7c78abda3954a1a2d32b5a85f57eab531eecaae))

## [0.30.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.29.0...launchdarkly-observability-android-0.30.0) (2026-03-07)


### Features

* Android SR use Jpeg 0.3 quality ([#417](https://github.com/launchdarkly/observability-sdk/issues/417)) ([ad6d0aa](https://github.com/launchdarkly/observability-sdk/commit/ad6d0aabbf35ac81e6ca36abe9fd831f92545236))

## [0.29.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.28.0...launchdarkly-observability-android-0.29.0) (2026-03-05)


### Features

* Android Observability hook  proxy for MAUI ([#409](https://github.com/launchdarkly/observability-sdk/issues/409)) ([8d610bd](https://github.com/launchdarkly/observability-sdk/commit/8d610bdd700fd2878e58095e5fd8b98ef2765df6))


### Bug Fixes

* reset nodeIds during fullsnapshot ([#412](https://github.com/launchdarkly/observability-sdk/issues/412)) ([d1eb13d](https://github.com/launchdarkly/observability-sdk/commit/d1eb13db8907f17406f45a2a7e3b76aec3a7c1ec))

## [0.28.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.27.0...launchdarkly-observability-android-0.28.0) (2026-03-02)


### Features

* Make Android SDK35 compilable ([#405](https://github.com/launchdarkly/observability-sdk/issues/405)) ([278880d](https://github.com/launchdarkly/observability-sdk/commit/278880dae408afe304e35c00ebe989e466f509eb))

## [0.27.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.26.1...launchdarkly-observability-android-0.27.0) (2026-02-28)


### Features

* Android Incremental Image Diff compression ([#390](https://github.com/launchdarkly/observability-sdk/issues/390)) ([5ff93f6](https://github.com/launchdarkly/observability-sdk/commit/5ff93f61e078b27ca7d15a49e35ac98076d684cc))
* Optional Jet Compose ([#402](https://github.com/launchdarkly/observability-sdk/issues/402)) ([8f3a671](https://github.com/launchdarkly/observability-sdk/commit/8f3a671a7853353b3e255882b66c6cb04506dcaa))

## [0.26.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.26.0...launchdarkly-observability-android-0.26.1) (2026-02-24)


### Bug Fixes

* Fix event sorting in session replay export ([#392](https://github.com/launchdarkly/observability-sdk/issues/392)) ([5e11cf7](https://github.com/launchdarkly/observability-sdk/commit/5e11cf71d60a7d7a6131a2d8fb5fb1f70c6916bc))
* Touch move event buffering using wrong clock and mismatched constants ([#391](https://github.com/launchdarkly/observability-sdk/issues/391)) ([0a6582c](https://github.com/launchdarkly/observability-sdk/commit/0a6582c2ba445cd391a03d3aecfa723887f636da))

## [0.26.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.25.2...launchdarkly-observability-android-0.26.0) (2026-02-17)


### Features

* Android pixel density settings. ([#373](https://github.com/launchdarkly/observability-sdk/issues/373)) ([58a3a7b](https://github.com/launchdarkly/observability-sdk/commit/58a3a7b2555a0d4b898c8d178801fc2988783765))

## [0.25.2](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.25.1...launchdarkly-observability-android-0.25.2) (2026-02-17)


### Bug Fixes

* Android SR, remove visible scrollbars ([#371](https://github.com/launchdarkly/observability-sdk/issues/371)) ([c21ecd4](https://github.com/launchdarkly/observability-sdk/commit/c21ecd44c1dcb94a11bd717688b8e76f1f4aff16))

## [0.25.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.25.0...launchdarkly-observability-android-0.25.1) (2026-02-12)


### Bug Fixes

* release package by trigger new build ([#364](https://github.com/launchdarkly/observability-sdk/issues/364)) ([7eaf5cd](https://github.com/launchdarkly/observability-sdk/commit/7eaf5cd576b9aa9003e6b4a4372c61bc3d390ff1))
* Trigger release / Code comments change ([#363](https://github.com/launchdarkly/observability-sdk/issues/363)) ([06b34da](https://github.com/launchdarkly/observability-sdk/commit/06b34dae442a0f4a1c7b18a0bcda89d561f445db))

## [0.25.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.24.0...launchdarkly-observability-android-0.25.0) (2026-01-28)


### Features

* O11Y-969 - Add runtime control for Session Replay capture  ([#355](https://github.com/launchdarkly/observability-sdk/issues/355)) ([1d4398e](https://github.com/launchdarkly/observability-sdk/commit/1d4398edbf9016cecd910da144da383b83e53197))

## [0.24.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.23.1...launchdarkly-observability-android-0.24.0) (2026-01-23)


### Features

* O11Y-920 - Add masking support for WebViews ([#352](https://github.com/launchdarkly/observability-sdk/issues/352)) ([b1b46d3](https://github.com/launchdarkly/observability-sdk/commit/b1b46d37017a551cf7f3f14d1b8b78eedf3d3d6b))

## [0.23.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.23.0...launchdarkly-observability-android-0.23.1) (2026-01-16)


### Bug Fixes

* flag eval snap name ([#345](https://github.com/launchdarkly/observability-sdk/issues/345)) ([f10980e](https://github.com/launchdarkly/observability-sdk/commit/f10980eb73924935e8fb363c87a4a6c8e7956012))

## [0.23.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.22.0...launchdarkly-observability-android-0.23.0) (2026-01-09)


### Features

* Android double masking with frame drop ([#342](https://github.com/launchdarkly/observability-sdk/issues/342)) ([803fb83](https://github.com/launchdarkly/observability-sdk/commit/803fb83a906d0b5d2e0d7f26d7746d25adb1b37f))

## [0.22.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.21.0...launchdarkly-observability-android-0.22.0) (2026-01-07)


### Features

* Added privacy options: maskViews, maskXMLViewIds, maskImageViews ([#339](https://github.com/launchdarkly/observability-sdk/issues/339)) ([1c57dc0](https://github.com/launchdarkly/observability-sdk/commit/1c57dc00fa1248a8005df48de520aa7416d14225))

## [0.21.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.20.0...launchdarkly-observability-android-0.21.0) (2025-12-18)


### Features

* Pause and resume replay capture on app background/foreground ([#329](https://github.com/launchdarkly/observability-sdk/issues/329)) ([771ce51](https://github.com/launchdarkly/observability-sdk/commit/771ce5121d6849705b9e88bc73dcb30b6879032e))


### Bug Fixes

* Fix compose coordinate offset.  ([#331](https://github.com/launchdarkly/observability-sdk/issues/331)) ([7fbdc4c](https://github.com/launchdarkly/observability-sdk/commit/7fbdc4c2096f4785b80333512d21d27b556317cd))

## [0.20.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.19.1...launchdarkly-observability-android-0.20.0) (2025-12-18)


### Features

* Android SR Identify support  ([#330](https://github.com/launchdarkly/observability-sdk/issues/330)) ([a421812](https://github.com/launchdarkly/observability-sdk/commit/a4218120ceb3b423e56118fcde0e72beffec2b5c))
* Graphql client memory optimization ([#325](https://github.com/launchdarkly/observability-sdk/issues/325)) ([f199e2d](https://github.com/launchdarkly/observability-sdk/commit/f199e2d2b60261f0d905baa3b3e79f3b3d08e8ca))
* Gzip compression for Graphql request body ([#328](https://github.com/launchdarkly/observability-sdk/issues/328)) ([d862a15](https://github.com/launchdarkly/observability-sdk/commit/d862a15d8c5611f3a9d836f444d55ed69eee2bb4))
* Limit accumulating canvas buffer ([#322](https://github.com/launchdarkly/observability-sdk/issues/322)) ([72f2592](https://github.com/launchdarkly/observability-sdk/commit/72f2592df37a9160e54c775d5be72cfb6312bd21))

## [0.19.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.19.0...launchdarkly-observability-android-0.19.1) (2025-12-11)


### Bug Fixes

* Android - Remove Disk Buffering ([#315](https://github.com/launchdarkly/observability-sdk/issues/315)) ([38b1803](https://github.com/launchdarkly/observability-sdk/commit/38b18037842e0bf1cb8f89c424d63162ecd53bfe))

## [0.19.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.18.0...launchdarkly-observability-android-0.19.0) (2025-12-04)


### Features

* take transformed coordinates, which are more precise in animation  ([#309](https://github.com/launchdarkly/observability-sdk/issues/309)) ([5d669d4](https://github.com/launchdarkly/observability-sdk/commit/5d669d49a7d412b4edce8e5f5bdc7728243bd2c3))

## [0.18.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.17.0...launchdarkly-observability-android-0.18.0) (2025-12-04)


### Features

* Android SR Do not send duplicate screens ([#304](https://github.com/launchdarkly/observability-sdk/issues/304)) ([f3369bc](https://github.com/launchdarkly/observability-sdk/commit/f3369bc87f7e1293c8bdabf592693b8365600312))
* recursive mask collection ([#308](https://github.com/launchdarkly/observability-sdk/issues/308)) ([ee9f061](https://github.com/launchdarkly/observability-sdk/commit/ee9f0610d199378b368cd5a91aa259254b27511a))
* support non-standard windows added by WindowManager ([#306](https://github.com/launchdarkly/observability-sdk/issues/306)) ([199374a](https://github.com/launchdarkly/observability-sdk/commit/199374a30c67da7d8151cbb65c8eb1a50545006c))

## [0.17.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.16.0...launchdarkly-observability-android-0.17.0) (2025-11-26)


### Features

* Android Dialog Capture ([#302](https://github.com/launchdarkly/observability-sdk/issues/302)) ([11b642f](https://github.com/launchdarkly/observability-sdk/commit/11b642fbfae70fd39d57efadfbdc285e88b73477))

## [0.16.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.15.0...launchdarkly-observability-android-0.16.0) (2025-11-22)


### Features

* XML Views Automasking options ([#299](https://github.com/launchdarkly/observability-sdk/issues/299)) ([c61a7be](https://github.com/launchdarkly/observability-sdk/commit/c61a7befc95ad7bef30c836b6464e17ca1f467a9))


### Bug Fixes

* missed imports ([#298](https://github.com/launchdarkly/observability-sdk/issues/298)) ([6e6c388](https://github.com/launchdarkly/observability-sdk/commit/6e6c3884af13c3677c4f9cbd629af8e99769dbe0))

## [0.15.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.14.1...launchdarkly-observability-android-0.15.0) (2025-11-21)


### Features

* Support ldMask() for Native and Compose views. ([#295](https://github.com/launchdarkly/observability-sdk/issues/295)) ([6233764](https://github.com/launchdarkly/observability-sdk/commit/6233764bbf5f9cb8385b37d1a25dd81d02a1cde9))

## [0.14.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.14.0...launchdarkly-observability-android-0.14.1) (2025-11-20)


### Bug Fixes

* tweaks Android InteractionDetector to delegate additional defaul… ([#294](https://github.com/launchdarkly/observability-sdk/issues/294)) ([aac1322](https://github.com/launchdarkly/observability-sdk/commit/aac13225d85a106070be66fbccbf72eaa6e24f98))

## [0.14.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.13.2...launchdarkly-observability-android-0.14.0) (2025-11-17)


### Features

* adds click and swipe interactions to session replay ([#292](https://github.com/launchdarkly/observability-sdk/issues/292)) ([4531005](https://github.com/launchdarkly/observability-sdk/commit/4531005fd1aea906754266cf350733d0b045233d))

## [0.13.2](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.13.1...launchdarkly-observability-android-0.13.2) (2025-11-04)


### Bug Fixes

* O11Y-725 - Return no-op span when not initialized ([#283](https://github.com/launchdarkly/observability-sdk/issues/283)) ([78ee2ec](https://github.com/launchdarkly/observability-sdk/commit/78ee2ec0db87d5326e703b6d5fbbeaaeee011ffe))

## [0.13.1](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.13.0...launchdarkly-observability-android-0.13.1) (2025-11-03)


### Bug Fixes

* O11Y-725 - Bug fix to avoid creating multiple OpenTelemetryRum instances when secondaryMobileKeys are set ([#281](https://github.com/launchdarkly/observability-sdk/issues/281)) ([09b2390](https://github.com/launchdarkly/observability-sdk/commit/09b2390c007bcf309e87a3366754878f63424a85))

## [0.13.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.12.0...launchdarkly-observability-android-0.13.0) (2025-10-31)


### Features

* Android observability session replay masking support ([#276](https://github.com/launchdarkly/observability-sdk/issues/276)) ([c34670b](https://github.com/launchdarkly/observability-sdk/commit/c34670b856a89176fc0e9b6eae0c32d349f2887d))
* O11Y-677 - Add session.id to all metrics ([#279](https://github.com/launchdarkly/observability-sdk/issues/279)) ([1927107](https://github.com/launchdarkly/observability-sdk/commit/19271077576523c470e11ad6f39c22d506f65768))

## [0.12.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.11.0...launchdarkly-observability-android-0.12.0) (2025-10-24)


### Features

* Android observability plugin session replay support ([#268](https://github.com/launchdarkly/observability-sdk/issues/268)) ([4ba5124](https://github.com/launchdarkly/observability-sdk/commit/4ba5124e59ebd5b46a55b124a749eeec715cff55))
* O11Y-601 - Add Android launch time instrumentation ([#274](https://github.com/launchdarkly/observability-sdk/issues/274)) ([38b4a84](https://github.com/launchdarkly/observability-sdk/commit/38b4a8475b51bd8686f5e1cc0e6c3d47e3ebc2e2))

## [0.11.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.10.0...launchdarkly-observability-android-0.11.0) (2025-10-10)


### Features

* **android:** Add conditional exporters for logs and traces ([#254](https://github.com/launchdarkly/observability-sdk/issues/254)) ([38f6c45](https://github.com/launchdarkly/observability-sdk/commit/38f6c45192a39d49aa629c2c5e24cd5310166003))

## [0.10.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.9.0...launchdarkly-observability-android-0.10.0) (2025-10-06)


### Features

* Cache OpenTelemetry metric instruments ([#256](https://github.com/launchdarkly/observability-sdk/issues/256)) ([db67867](https://github.com/launchdarkly/observability-sdk/commit/db67867acf4a956d4f4cdca0b329db9494601616))

## [0.9.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.8.0...launchdarkly-observability-android-0.9.0) (2025-10-01)


### Features

* O11Y-398 - Disable config options implemented ([#239](https://github.com/launchdarkly/observability-sdk/issues/239)) ([3548b42](https://github.com/launchdarkly/observability-sdk/commit/3548b42c6f4dbf3c710b508cb817b78cfc47448c))

## [0.8.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.7.0...launchdarkly-observability-android-0.8.0) (2025-09-26)


### Features

* O11Y-374 - Add identify span in TracingHook  ([#232](https://github.com/launchdarkly/observability-sdk/issues/232)) ([a895c97](https://github.com/launchdarkly/observability-sdk/commit/a895c9743ceb61fd045d0e561aa3b2c7b999067f))

## [0.7.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.6.0...launchdarkly-observability-android-0.7.0) (2025-09-23)


### Features

* Implement flush mechanism for observability data ([#229](https://github.com/launchdarkly/observability-sdk/issues/229)) ([4f266a6](https://github.com/launchdarkly/observability-sdk/commit/4f266a6eda9a8fa84780e2959d94bd4a937aa3d1))
* O11Y-413 - Add sampling config via web request ([#212](https://github.com/launchdarkly/observability-sdk/issues/212)) ([0a82cbf](https://github.com/launchdarkly/observability-sdk/commit/0a82cbf769f10292d3a9ccbc570d46e6d0558297))

## [0.6.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.5.0...launchdarkly-observability-android-0.6.0) (2025-08-28)


### Features

* O11Y-359 - Add custom sampling for OTLP logs and traces ([#189](https://github.com/launchdarkly/observability-sdk/issues/189)) ([3092c8f](https://github.com/launchdarkly/observability-sdk/commit/3092c8f3235a0b8f17210dba2469b7ffe8a6eca9))

## [0.5.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.4.0...launchdarkly-observability-android-0.5.0) (2025-08-26)


### Features

* adds otel-android HTTP instrumentation ([#195](https://github.com/launchdarkly/observability-sdk/issues/195)) ([e0baf35](https://github.com/launchdarkly/observability-sdk/commit/e0baf35b9e83e4539060520d5355d524de136944))

## [0.4.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.3.0...launchdarkly-observability-android-0.4.0) (2025-08-15)


### Features

* adds otel-android crash instrumentation ([#179](https://github.com/launchdarkly/observability-sdk/issues/179)) ([673b0d6](https://github.com/launchdarkly/observability-sdk/commit/673b0d63764f8a7419d0bf340f516103da913b3f))

## [0.3.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.2.0...launchdarkly-observability-android-0.3.0) (2025-08-13)


### Features

* adds configuration options to Android observability plugin ([#172](https://github.com/launchdarkly/observability-sdk/issues/172)) ([007e597](https://github.com/launchdarkly/observability-sdk/commit/007e597bc2c45a237160d977af8cd6c5c078b4fa))

## [0.2.0](https://github.com/launchdarkly/observability-sdk/compare/launchdarkly-observability-android-0.2.0...launchdarkly-observability-android-0.2.0) (2025-08-11)


### Features

* adds startSpan to Android observability sdk and evaluation events on spans ([#141](https://github.com/launchdarkly/observability-sdk/issues/141)) ([58b74b7](https://github.com/launchdarkly/observability-sdk/commit/58b74b727f54f58e94439df77740c12b10518a9c))


### Miscellaneous Chores

* fixing android package group for publishing ([#160](https://github.com/launchdarkly/observability-sdk/issues/160)) ([f3f4fc7](https://github.com/launchdarkly/observability-sdk/commit/f3f4fc729c7c29cbc0a6084b0f1cf352d9c6da39))
* fixing android release ci caching ([#152](https://github.com/launchdarkly/observability-sdk/issues/152)) ([dd924eb](https://github.com/launchdarkly/observability-sdk/commit/dd924eb6330728c274d0bd99db6fcb0bc9b4ee7e))


### Continuous Integration

* adding group to observability-android gradle ([#156](https://github.com/launchdarkly/observability-sdk/issues/156)) ([c5a563c](https://github.com/launchdarkly/observability-sdk/commit/c5a563c9faf2048230b0682150ed1bca63506952))
