import { TurboModuleRegistry, type TurboModule } from 'react-native'

/**
 * Codegen spec for the native observability bridge. One native start boots the iOS/Android
 * observability SDK and, when replay options are given, session replay. The native SDK then owns
 * `session.id`, sampling, batching, buffering, and delivery; JS hands it finished spans, logs,
 * metrics, and events.
 *
 * Mirrors the Flutter plugin's pigeon `LDNativeApi`. Composite arguments are plain objects so
 * the method signatures stay identical across the legacy bridge and TurboModules.
 *
 * Wire shapes (all keys optional unless noted):
 * - observability: { isEnabled, serviceName, serviceVersion, otlpEndpoint, backendUrl,
 *   contextFriendlyName, attributes, customHeaders, sessionBackgroundTimeoutMillis,
 *   logsApiLevel, debug, metricsEnabled, traces: { includeErrors, includeSpans },
 *   analytics: { taps, views, trackEvents, appLifecycle, appLaunch },
 *   instrumentation: { launchTimes, crashReporting } }
 * - replay: { isEnabled, serviceName, sampleRate, frameRate, scale, imageQuality,
 *   captureMode ('image' | 'viewHierarchy', iOS only),
 *   privacy: { maskTextInputs, maskWebViews, maskLabels, maskImages, minimumAlpha,
 *   maskTestIDs, unmaskTestIDs } }
 * - span: { name, traceId, spanId, parentSpanId, startTimeSeconds, endTimeSeconds,
 *   statusCode (0 unset, 1 ok, 2 error), attributes, events: [{ name, attributes }] }
 * - log: { message, severityNumber, isInternal, traceId, spanId, attributes }
 * - metric: { kind: 'gauge' | 'count' | 'incr' | 'histogram' | 'upDownCounter', name, value,
 *   attributes }
 * - track: { key, data, metricValue, contextKeys }
 * - screen view: { name, screenClass, screenId, category, properties }
 * - click: { id, tag, classname, text, xpath, screenId, x, y, timestampMillis, properties }
 */
export interface Spec extends TurboModule {
	/**
	 * Starts the native SDK once per process. Resolves with
	 * `{ nativeVersion: string, sessionId: string, alreadyStarted: boolean }`; a start after a
	 * JS reload resolves with `alreadyStarted: true` and keeps the running configuration.
	 */
	start(
		mobileKey: string,
		sdkVersion: string,
		observability: Object,
		replay?: Object,
	): Promise<Object>
	exportSpans(spans: Object[]): void
	recordLog(log: Object): void
	recordMetric(metric: Object): void
	track(event: Object): void
	/**
	 * Forwards an identify to session replay and, when `observabilityHook` is true, to the native
	 * observability hook (which records the `LD.identify` log). JS records that log itself when
	 * `contextFriendlyName` is a function, since native only supports a fixed name.
	 */
	identify(
		contextKeys: Object,
		canonicalKey: string,
		completed: boolean,
		observabilityHook: boolean,
	): void
	trackScreenView(view: Object): void
	trackClick(click: Object): void
	/** Starts recording regardless of the configured `isEnabled`; sampling still applies. */
	startSessionReplay(): Promise<void>
	stopSessionReplay(): Promise<void>
	flush(): Promise<void>
	/** Stops session replay and flushes its queue, matching Flutter's `shutdown`. */
	shutdown(): Promise<void>
	/** The native `session.id`, or an empty string before start. */
	getSessionId(): string
}

export default TurboModuleRegistry.get<Spec>('LDObservabilityReactNative')
