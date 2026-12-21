# Changelog

## [0.26.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.26.0...session-replay-react-native-0.26.1) (2026-12-18)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/session-replay bumped to 1.2.13
  * devDependencies
    * @launchdarkly/observability-react-native bumped to 0.23.1
  * peerDependencies
    * @launchdarkly/observability-react-native bumped from >=0.23.0 to >=0.23.1

## [0.26.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.25.6...session-replay-react-native-0.26.0) (2026-12-17)


### Features

* **o11y:** add LDObserve.flush() and LDObserve.getSessionId() ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))
* **react-native:** add recordException, trackScreenView, trackClick, shutdown, initStandalone and nativeVersion, plus Flutter-shaped options; previous option names stay as deprecated aliases ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))
* **react-native:** deliver observability and session replay through the native iOS and Android SDKs, falling back to JavaScript exporters when the native module is unavailable ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))
* **react-native:** on web, delegate to @launchdarkly/observability and @launchdarkly/session-replay ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))
* **react-native:** require React Native 0.75+ and Xcode 26+; the iOS pod is now LDObservabilityReactNative ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))
* **session-replay-react-native:** remove the package's native code; requires @launchdarkly/observability-react-native 0.23.0 or later, so release them together ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))


### Bug Fixes

* **o11y:** register the OpenTelemetry globals only once ([47e81a4](https://github.com/launchdarkly/observability-sdk/commit/47e81a4fddc47a5971b8aec4074b3a04bee2c540))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/session-replay bumped to 1.2.12
  * devDependencies
    * @launchdarkly/observability-react-native bumped to 0.23.0

## [0.25.6](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.25.5...session-replay-react-native-0.25.6) (2026-12-16)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @launchdarkly/observability-react-native bumped to 0.22.1
  * peerDependencies
    * @launchdarkly/observability-react-native bumped from >=0.21.1 to >=0.22.1

## [0.25.5](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.25.4...session-replay-react-native-0.25.5) (2026-12-09)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @launchdarkly/observability-react-native bumped to 0.22.0
  * peerDependencies
    * @launchdarkly/observability-react-native bumped from >=0.21.1 to >=0.22.0

## [0.25.4](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.25.3...session-replay-react-native-0.25.4) (2026-12-03)


### Bug Fixes

* **react-native:** fix mask drift during tween pushes. bump Android SDK to 0.70.2, support Metro 0.83+ ([#913](https://github.com/launchdarkly/observability-sdk/issues/913)) ([a9dbd3f](https://github.com/launchdarkly/observability-sdk/commit/a9dbd3f7dcbf04aaaf68501ad0bf4b5446bb0a82))
* **react-native:** make observability and the client SDK peer dependencies of session replay ([#908](https://github.com/launchdarkly/observability-sdk/issues/908)) ([4089c98](https://github.com/launchdarkly/observability-sdk/commit/4089c98b09f71830b14e5c658718881f257e2358))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @launchdarkly/observability-react-native bumped to 0.21.2
  * peerDependencies
    * @launchdarkly/observability-react-native bumped from >=0.21.1 to >=0.21.2

## [0.25.3](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.25.2...session-replay-react-native-0.25.3) (2026-12-01)


### Bug Fixes

* **react-native:** start iOS session replay on the JS session id ([#902](https://github.com/launchdarkly/observability-sdk/issues/902)) ([89ff43d](https://github.com/launchdarkly/observability-sdk/commit/89ff43d44a76c99706a7ee223302c4f92213e614))

## [0.25.2](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.25.1...session-replay-react-native-0.25.2) (2026-11-17)


### Bug Fixes

* **deps:** move the React Native e2e apps to Expo SDK 58 (Metro 0.87) ([#890](https://github.com/launchdarkly/observability-sdk/issues/890)) ([6913230](https://github.com/launchdarkly/observability-sdk/commit/691323060fa117b50a8dfb311bdaf8df412b54fd))
* remediate next, react-server-dom-webpack, bouncycastle, anyio, handlebars and dependency advisories ([#757](https://github.com/launchdarkly/observability-sdk/issues/757)) ([08b8067](https://github.com/launchdarkly/observability-sdk/commit/08b8067e323012d3db934be5ddda2345aeb22d37))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.21.1

## [0.25.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.25.0...session-replay-react-native-0.25.1) (2026-11-03)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.21.0

## [0.25.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.24.3...session-replay-react-native-0.25.0) (2026-10-29)


### Features

* **react-native:** add setAttributes and removeAttributes ([#856](https://github.com/launchdarkly/observability-sdk/issues/856)) ([c0e35a0](https://github.com/launchdarkly/observability-sdk/commit/c0e35a04bc8416ad3e067e25d2e74df2a1055fc9))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.20.0

## [0.24.3](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.24.2...session-replay-react-native-0.24.3) (2026-10-28)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.19.0

## [0.24.2](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.24.1...session-replay-react-native-0.24.2) (2026-10-20)


### Bug Fixes

* **session-replay-react-native:** bump native SDKs to latest ([#839](https://github.com/launchdarkly/observability-sdk/issues/839)) ([d153b73](https://github.com/launchdarkly/observability-sdk/commit/d153b73c92b14e9a5f4dc83e54e5e02f1d3721b9))

## [0.24.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.24.0...session-replay-react-native-0.24.1) (2026-10-02)


### Bug Fixes

* bump AGP buildscript Netty off CVE-2023-44487 ([#788](https://github.com/launchdarkly/observability-sdk/issues/788)) ([982ba5a](https://github.com/launchdarkly/observability-sdk/commit/982ba5ad062c50c520d2d2e67335f9b11f7f9f69))

## [0.24.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.23.0...session-replay-react-native-0.24.0) (2026-09-30)


### Features

* **session-replay-react-native:** honor isEnabled: false and add initializeSessionReplay ([#785](https://github.com/launchdarkly/observability-sdk/issues/785)) ([9f9ca81](https://github.com/launchdarkly/observability-sdk/commit/9f9ca812ebaa2bed4159632398f01f9ee96fbd75))

## [0.23.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.22.2...session-replay-react-native-0.23.0) (2026-08-20)


### Features

* **react-native:** fix lagging masks and imageQuality option ([#734](https://github.com/launchdarkly/observability-sdk/issues/734)) ([d0e2f99](https://github.com/launchdarkly/observability-sdk/commit/d0e2f99eb0c554eb1a1a9213d19c320f5c40e8f0))

## [0.22.2](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.22.1...session-replay-react-native-0.22.2) (2026-08-19)


### Bug Fixes

* remediate dependency vulnerabilities across npm, go, pip, and rubygems ([#732](https://github.com/launchdarkly/observability-sdk/issues/732)) ([9cbe8d5](https://github.com/launchdarkly/observability-sdk/commit/9cbe8d586266d3d23c063bb8ae1c6621a745776c))

## [0.22.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.22.0...session-replay-react-native-0.22.1) (2026-08-13)


### Bug Fixes

* **deps:** bump mobile bridges to observability-android 0.65.0 and client SDK 5.13.3 ([#720](https://github.com/launchdarkly/observability-sdk/issues/720)) ([b951c0c](https://github.com/launchdarkly/observability-sdk/commit/b951c0c038f99cb5025abf104b08865f1e24fe7a))

## [0.22.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.21.2...session-replay-react-native-0.22.0) (2026-08-12)


### Features

* Android scale issues and imageQuality option ([#716](https://github.com/launchdarkly/observability-sdk/issues/716)) ([acacd0e](https://github.com/launchdarkly/observability-sdk/commit/acacd0e5cc637cf879572431b266c342eff2d2fb))

## [0.21.2](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.21.1...session-replay-react-native-0.21.2) (2026-08-10)


### Bug Fixes

* remediate high and critical Dependabot alerts across SDKs and examples ([#710](https://github.com/launchdarkly/observability-sdk/issues/710)) ([32fdfc1](https://github.com/launchdarkly/observability-sdk/commit/32fdfc1c1a1d0881877a0334ff245701cb22cf7d))

## [0.21.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.21.0...session-replay-react-native-0.21.1) (2026-08-07)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.18.0

## [0.21.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.20.0...session-replay-react-native-0.21.0) (2026-07-24)


### Features

* [SDK-2121] implement session replay for react native android ([#456](https://github.com/launchdarkly/observability-sdk/issues/456)) ([a5af1d8](https://github.com/launchdarkly/observability-sdk/commit/a5af1d8368fc06ffbef9b486f4b40cbfd7390ef3))
* [SDK-2190] add dialogs to the RN session replay example app ([#471](https://github.com/launchdarkly/observability-sdk/issues/471)) ([c677962](https://github.com/launchdarkly/observability-sdk/commit/c6779627f17bdb161b4fb79092dd6743ad54f9bf))
* **@launchdarkly/session-replay-react-native:** use cocoapods for native session replay ([#434](https://github.com/launchdarkly/observability-sdk/issues/434)) ([41988e1](https://github.com/launchdarkly/observability-sdk/commit/41988e196b02901964efdad0e25f892d5ba55fc4))
* add app_reload event with session preservation across reloads (React Native) ([#670](https://github.com/launchdarkly/observability-sdk/issues/670)) ([518bb22](https://github.com/launchdarkly/observability-sdk/commit/518bb225df0d06d7d5bf7029f38b60125e7b7624))
* add session replay support for react native ([#357](https://github.com/launchdarkly/observability-sdk/issues/357)) ([7f6ed30](https://github.com/launchdarkly/observability-sdk/commit/7f6ed3041ed641be47b1f5c2e0d30d4ef1727bd0))
* Android - Rename track span event  ([#586](https://github.com/launchdarkly/observability-sdk/issues/586)) ([2f5b066](https://github.com/launchdarkly/observability-sdk/commit/2f5b0667385b59181d3e1970234fc7bcae08aa19))
* **android:** update session replay masking precedence rules ([#518](https://github.com/launchdarkly/observability-sdk/issues/518)) ([4299d1e](https://github.com/launchdarkly/observability-sdk/commit/4299d1e65bdf7d3056b92631ba7eb1e36e3e96f5))
* Disable CrashReporting for RN iOS and Android ([#504](https://github.com/launchdarkly/observability-sdk/issues/504)) ([a9907a7](https://github.com/launchdarkly/observability-sdk/commit/a9907a70c6678fa24e7e97834023fcc693a070d0))
* **flutter:** Dart AOT symbolication + uniform SYMBOLICATION.md docs ([#691](https://github.com/launchdarkly/observability-sdk/issues/691)) ([7432a78](https://github.com/launchdarkly/observability-sdk/commit/7432a787a477608dbab7dd1ec1e85c4072239cb8))
* **observability-react-native:** accept plain nested dictionaries in track ([#650](https://github.com/launchdarkly/observability-sdk/issues/650)) ([f34ec69](https://github.com/launchdarkly/observability-sdk/commit/f34ec69ab830c9486705dc68247a5f50b114accb))
* **observability-react-native:** expose LDTracer with withSpan via getTracer() ([#658](https://github.com/launchdarkly/observability-sdk/issues/658)) ([36a622a](https://github.com/launchdarkly/observability-sdk/commit/36a622a6ab2878ac7b262b51cbf557ebdba57271))
* **observability:** dedupe feature flag exposures within a time window (web + React Native) ([#676](https://github.com/launchdarkly/observability-sdk/issues/676)) ([c34b390](https://github.com/launchdarkly/observability-sdk/commit/c34b390d68ff642e13f2863d1aa3f2732c61b70b))
* Propagate session replay frameRate, scale, and sampleRate in React Native ([#661](https://github.com/launchdarkly/observability-sdk/issues/661)) ([3cf63ab](https://github.com/launchdarkly/observability-sdk/commit/3cf63ab22071e581b02c49baabc299293abfe7f6))
* React Native + Android symbolication (symbols_id) ([#678](https://github.com/launchdarkly/observability-sdk/issues/678)) ([2694011](https://github.com/launchdarkly/observability-sdk/commit/26940113ee7777cbcf58702f90d6cf865377af35))
* **react-native:** add &lt;LDMask&gt; and &lt;LDUnmask&gt; wrapper components ([#535](https://github.com/launchdarkly/observability-sdk/issues/535)) ([2b25a7e](https://github.com/launchdarkly/observability-sdk/commit/2b25a7ee0db223a6770a36f21eac576c5d3ade9f))
* **react-native:** add maskTestIDs and unmaskTestIDs masking options ([#528](https://github.com/launchdarkly/observability-sdk/issues/528)) ([3d33328](https://github.com/launchdarkly/observability-sdk/commit/3d3332883e98874aca7894d0af096776a7698e43))
* **react-native:** drop accessibilityIdentifiers options; mark minimumAlpha iOS-only ([#538](https://github.com/launchdarkly/observability-sdk/issues/538)) ([e3c1ba4](https://github.com/launchdarkly/observability-sdk/commit/e3c1ba4e793f3b88076a39e711410825b5b29e9b))
* **react-native:** Propagate LDContext to Android session replay via afterIdentify hook ([#495](https://github.com/launchdarkly/observability-sdk/issues/495)) ([8179a8e](https://github.com/launchdarkly/observability-sdk/commit/8179a8e5f632fdad86cc52f2acdf19bd51acff2a))
* **react-native:** stable click id via nativeID and &lt;LDClick&gt; ([#683](https://github.com/launchdarkly/observability-sdk/issues/683)) ([e9da376](https://github.com/launchdarkly/observability-sdk/commit/e9da376c5725f10076df28edc3417f5e1c6ebea3))
* RN decrease Kotlin to 2.0.21 and increase JVM to 11 ([#511](https://github.com/launchdarkly/observability-sdk/issues/511)) ([1593510](https://github.com/launchdarkly/observability-sdk/commit/15935101de0163f2e47109ef35e1cf9369db9599))
* **session-replay-react-native:** support React Native legacy architecture (RN 0.75+) ([#653](https://github.com/launchdarkly/observability-sdk/issues/653)) ([8ef4b30](https://github.com/launchdarkly/observability-sdk/commit/8ef4b30afc0d785ae25a4db2135a7064c9c32950))
* supporting advanced trace cases ([#645](https://github.com/launchdarkly/observability-sdk/issues/645)) ([dac45eb](https://github.com/launchdarkly/observability-sdk/commit/dac45eb6e61c63f954da1ec63aec58764bc810e1))


### Bug Fixes

* [SDK-2197] manually register main Activity with session replay ([#475](https://github.com/launchdarkly/observability-sdk/issues/475)) ([75fd6e7](https://github.com/launchdarkly/observability-sdk/commit/75fd6e70e9809a027272bc1873765a5a1f201d8a))
* backendurl and otlpendpoind pass through ([#648](https://github.com/launchdarkly/observability-sdk/issues/648)) ([a7b5a47](https://github.com/launchdarkly/observability-sdk/commit/a7b5a47f9aa02a44191df81a96a3a9db7eb38823))
* correct react native session replay build step ([#399](https://github.com/launchdarkly/observability-sdk/issues/399)) ([a6c84b8](https://github.com/launchdarkly/observability-sdk/commit/a6c84b8384e25fe8a6b4af06890a52fb4bf8e82f))
* **deps:** address dependabot security alerts across SDK manifests ([#478](https://github.com/launchdarkly/observability-sdk/issues/478)) ([02f6a7c](https://github.com/launchdarkly/observability-sdk/commit/02f6a7ce6c5d5dbb22f8cde81647c3e4deb05ab6))
* ldclient dependencies ([#407](https://github.com/launchdarkly/observability-sdk/issues/407)) ([65a5e6a](https://github.com/launchdarkly/observability-sdk/commit/65a5e6a1999c9e66c7f4011f512d17de256f919c))
* **observability:** start a fresh session on cold start (React Native) ([#682](https://github.com/launchdarkly/observability-sdk/issues/682)) ([4e226d7](https://github.com/launchdarkly/observability-sdk/commit/4e226d7113fc5c493acd53540403a6704040915f))
* **react-native:** bump launchdarkly-observability-android to 0.61.1 ([#688](https://github.com/launchdarkly/observability-sdk/issues/688)) ([f5beae1](https://github.com/launchdarkly/observability-sdk/commit/f5beae1a0f790a5d89495e2c128522ce796ad7c0))
* **react-native:** propagate afterIdentify propagation in iOS session replay ([#501](https://github.com/launchdarkly/observability-sdk/issues/501)) ([b6ec2b1](https://github.com/launchdarkly/observability-sdk/commit/b6ec2b1c0ae8bab76526bb988d39d8f20342fd30))
* **session-replay-react-native:** session replay start with options enabled/disabled ([#386](https://github.com/launchdarkly/observability-sdk/issues/386)) ([d012adc](https://github.com/launchdarkly/observability-sdk/commit/d012adc4fdac573c7a4816e94f037aca02cc7c63))

## [0.20.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.19.1...session-replay-react-native-0.20.0) (2026-07-22)


### Features

* **react-native:** stable click id via nativeID and &lt;LDClick&gt; ([#683](https://github.com/launchdarkly/observability-sdk/issues/683)) ([e9da376](https://github.com/launchdarkly/observability-sdk/commit/e9da376c5725f10076df28edc3417f5e1c6ebea3))


### Bug Fixes

* **react-native:** bump launchdarkly-observability-android to 0.61.1 ([#688](https://github.com/launchdarkly/observability-sdk/issues/688)) ([f5beae1](https://github.com/launchdarkly/observability-sdk/commit/f5beae1a0f790a5d89495e2c128522ce796ad7c0))

## [0.19.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.19.0...session-replay-react-native-0.19.1) (2026-07-21)


### Bug Fixes

* **observability:** start a fresh session on cold start (React Native) ([#682](https://github.com/launchdarkly/observability-sdk/issues/682)) ([4e226d7](https://github.com/launchdarkly/observability-sdk/commit/4e226d7113fc5c493acd53540403a6704040915f))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.17.1

## [0.19.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.18.1...session-replay-react-native-0.19.0) (2026-07-20)


### Features

* React Native + Android symbolication (symbols_id) ([#678](https://github.com/launchdarkly/observability-sdk/issues/678)) ([2694011](https://github.com/launchdarkly/observability-sdk/commit/26940113ee7777cbcf58702f90d6cf865377af35))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.17.0

## [0.18.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.18.0...session-replay-react-native-0.18.1) (2026-07-17)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.16.0

## [0.18.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.17.0...session-replay-react-native-0.18.0) (2026-07-16)


### Features

* **observability:** dedupe feature flag exposures within a time window (web + React Native) ([#676](https://github.com/launchdarkly/observability-sdk/issues/676)) ([c34b390](https://github.com/launchdarkly/observability-sdk/commit/c34b390d68ff642e13f2863d1aa3f2732c61b70b))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.15.0

## [0.17.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.16.0...session-replay-react-native-0.17.0) (2026-07-08)


### Features

* add app_reload event with session preservation across reloads (React Native) ([#670](https://github.com/launchdarkly/observability-sdk/issues/670)) ([518bb22](https://github.com/launchdarkly/observability-sdk/commit/518bb225df0d06d7d5bf7029f38b60125e7b7624))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.14.0

## [0.16.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.15.0...session-replay-react-native-0.16.0) (2026-06-30)


### Features

* Propagate session replay frameRate, scale, and sampleRate in React Native ([#661](https://github.com/launchdarkly/observability-sdk/issues/661)) ([3cf63ab](https://github.com/launchdarkly/observability-sdk/commit/3cf63ab22071e581b02c49baabc299293abfe7f6))

## [0.15.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.14.1...session-replay-react-native-0.15.0) (2026-06-29)


### Features

* **observability-react-native:** expose LDTracer with withSpan via getTracer() ([#658](https://github.com/launchdarkly/observability-sdk/issues/658)) ([36a622a](https://github.com/launchdarkly/observability-sdk/commit/36a622a6ab2878ac7b262b51cbf557ebdba57271))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.13.0

## [0.14.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.14.0...session-replay-react-native-0.14.1) (2026-06-29)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.12.0

## [0.14.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.13.0...session-replay-react-native-0.14.0) (2026-06-26)


### Features

* **observability-react-native:** accept plain nested dictionaries in track ([#650](https://github.com/launchdarkly/observability-sdk/issues/650)) ([f34ec69](https://github.com/launchdarkly/observability-sdk/commit/f34ec69ab830c9486705dc68247a5f50b114accb))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.11.0

## [0.13.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.12.0...session-replay-react-native-0.13.0) (2026-06-26)


### Features

* **session-replay-react-native:** support React Native legacy architecture (RN 0.75+) ([#653](https://github.com/launchdarkly/observability-sdk/issues/653)) ([8ef4b30](https://github.com/launchdarkly/observability-sdk/commit/8ef4b30afc0d785ae25a4db2135a7064c9c32950))


### Bug Fixes

* backendurl and otlpendpoind pass through ([#648](https://github.com/launchdarkly/observability-sdk/issues/648)) ([a7b5a47](https://github.com/launchdarkly/observability-sdk/commit/a7b5a47f9aa02a44191df81a96a3a9db7eb38823))

## [0.12.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.11.1...session-replay-react-native-0.12.0) (2026-06-25)


### Features

* supporting advanced trace cases ([#645](https://github.com/launchdarkly/observability-sdk/issues/645)) ([dac45eb](https://github.com/launchdarkly/observability-sdk/commit/dac45eb6e61c63f954da1ec63aec58764bc810e1))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.10.0

## [0.11.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.11.0...session-replay-react-native-0.11.1) (2026-06-05)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.9.3

## [0.11.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.10.0...session-replay-react-native-0.11.0) (2026-06-03)


### Features

* Android - Rename track span event  ([#586](https://github.com/launchdarkly/observability-sdk/issues/586)) ([2f5b066](https://github.com/launchdarkly/observability-sdk/commit/2f5b0667385b59181d3e1970234fc7bcae08aa19))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.9.2

## [0.10.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.9.0...session-replay-react-native-0.10.0) (2026-05-08)


### Features

* **react-native:** add &lt;LDMask&gt; and &lt;LDUnmask&gt; wrapper components ([#535](https://github.com/launchdarkly/observability-sdk/issues/535)) ([2b25a7e](https://github.com/launchdarkly/observability-sdk/commit/2b25a7ee0db223a6770a36f21eac576c5d3ade9f))
* **react-native:** drop accessibilityIdentifiers options; mark minimumAlpha iOS-only ([#538](https://github.com/launchdarkly/observability-sdk/issues/538)) ([e3c1ba4](https://github.com/launchdarkly/observability-sdk/commit/e3c1ba4e793f3b88076a39e711410825b5b29e9b))

## [0.9.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.8.0...session-replay-react-native-0.9.0) (2026-05-06)


### Features

* **react-native:** add maskTestIDs and unmaskTestIDs masking options ([#528](https://github.com/launchdarkly/observability-sdk/issues/528)) ([3d33328](https://github.com/launchdarkly/observability-sdk/commit/3d3332883e98874aca7894d0af096776a7698e43))

## [0.8.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.7.0...session-replay-react-native-0.8.0) (2026-05-01)


### Features

* **android:** update session replay masking precedence rules ([#518](https://github.com/launchdarkly/observability-sdk/issues/518)) ([4299d1e](https://github.com/launchdarkly/observability-sdk/commit/4299d1e65bdf7d3056b92631ba7eb1e36e3e96f5))

## [0.7.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.6.0...session-replay-react-native-0.7.0) (2026-04-29)


### Features

* RN decrease Kotlin to 2.0.21 and increase JVM to 11 ([#511](https://github.com/launchdarkly/observability-sdk/issues/511)) ([1593510](https://github.com/launchdarkly/observability-sdk/commit/15935101de0163f2e47109ef35e1cf9369db9599))

## [0.6.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.5.1...session-replay-react-native-0.6.0) (2026-04-28)


### Features

* Disable CrashReporting for RN iOS and Android ([#504](https://github.com/launchdarkly/observability-sdk/issues/504)) ([a9907a7](https://github.com/launchdarkly/observability-sdk/commit/a9907a70c6678fa24e7e97834023fcc693a070d0))

## [0.5.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.5.0...session-replay-react-native-0.5.1) (2026-04-24)


### Bug Fixes

* **react-native:** propagate afterIdentify propagation in iOS session replay ([#501](https://github.com/launchdarkly/observability-sdk/issues/501)) ([b6ec2b1](https://github.com/launchdarkly/observability-sdk/commit/b6ec2b1c0ae8bab76526bb988d39d8f20342fd30))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.9.1

## [0.5.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.4.3...session-replay-react-native-0.5.0) (2026-04-24)


### Features

* **react-native:** Propagate LDContext to Android session replay via afterIdentify hook ([#495](https://github.com/launchdarkly/observability-sdk/issues/495)) ([8179a8e](https://github.com/launchdarkly/observability-sdk/commit/8179a8e5f632fdad86cc52f2acdf19bd51acff2a))

## [0.4.3](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.4.2...session-replay-react-native-0.4.3) (2026-04-22)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.9.0

## [0.4.2](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.4.1...session-replay-react-native-0.4.2) (2026-04-22)


### Bug Fixes

* **deps:** address dependabot security alerts across SDK manifests ([#478](https://github.com/launchdarkly/observability-sdk/issues/478)) ([02f6a7c](https://github.com/launchdarkly/observability-sdk/commit/02f6a7ce6c5d5dbb22f8cde81647c3e4deb05ab6))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.8.1

## [0.4.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.4.0...session-replay-react-native-0.4.1) (2026-04-18)


### Bug Fixes

* [SDK-2197] manually register main Activity with session replay ([#475](https://github.com/launchdarkly/observability-sdk/issues/475)) ([75fd6e7](https://github.com/launchdarkly/observability-sdk/commit/75fd6e70e9809a027272bc1873765a5a1f201d8a))

## [0.4.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.3.0...session-replay-react-native-0.4.0) (2026-04-17)


### Features

* [SDK-2121] implement session replay for react native android ([#456](https://github.com/launchdarkly/observability-sdk/issues/456)) ([a5af1d8](https://github.com/launchdarkly/observability-sdk/commit/a5af1d8368fc06ffbef9b486f4b40cbfd7390ef3))
* [SDK-2190] add dialogs to the RN session replay example app ([#471](https://github.com/launchdarkly/observability-sdk/issues/471)) ([c677962](https://github.com/launchdarkly/observability-sdk/commit/c6779627f17bdb161b4fb79092dd6743ad54f9bf))

## [0.3.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.2.2...session-replay-react-native-0.3.0) (2026-03-26)


### Features

* **@launchdarkly/session-replay-react-native:** use cocoapods for native session replay ([#434](https://github.com/launchdarkly/observability-sdk/issues/434)) ([41988e1](https://github.com/launchdarkly/observability-sdk/commit/41988e196b02901964efdad0e25f892d5ba55fc4))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.8.0

## [0.2.2](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.2.1...session-replay-react-native-0.2.2) (2026-03-05)


### Bug Fixes

* ldclient dependencies ([#407](https://github.com/launchdarkly/observability-sdk/issues/407)) ([65a5e6a](https://github.com/launchdarkly/observability-sdk/commit/65a5e6a1999c9e66c7f4011f512d17de256f919c))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @launchdarkly/observability-react-native bumped to 0.7.1

## [0.2.1](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.2.0...session-replay-react-native-0.2.1) (2026-02-27)


### Bug Fixes

* correct react native session replay build step ([#399](https://github.com/launchdarkly/observability-sdk/issues/399)) ([a6c84b8](https://github.com/launchdarkly/observability-sdk/commit/a6c84b8384e25fe8a6b4af06890a52fb4bf8e82f))

## [0.2.0](https://github.com/launchdarkly/observability-sdk/compare/session-replay-react-native-0.1.0...session-replay-react-native-0.2.0) (2026-02-23)


### Features

* add session replay support for react native ([#357](https://github.com/launchdarkly/observability-sdk/issues/357)) ([7f6ed30](https://github.com/launchdarkly/observability-sdk/commit/7f6ed3041ed641be47b1f5c2e0d30d4ef1727bd0))


### Bug Fixes

* **session-replay-react-native:** session replay start with options enabled/disabled ([#386](https://github.com/launchdarkly/observability-sdk/issues/386)) ([d012adc](https://github.com/launchdarkly/observability-sdk/commit/d012adc4fdac573c7a4816e94f037aca02cc7c63))
