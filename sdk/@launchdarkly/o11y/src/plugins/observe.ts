import type { LDPlugin, LDPluginEnvironmentMetadata } from './plugin'
import {
	FEATURE_FLAG_APP_ID_ATTR,
	FEATURE_FLAG_APP_VERSION_ATTR,
	FEATURE_FLAG_CONTEXT_ATTR,
	FEATURE_FLAG_CONTEXT_ID_ATTR,
	FEATURE_FLAG_ENV_ATTR,
	FEATURE_FLAG_KEY_ATTR,
	FEATURE_FLAG_PROVIDER_ATTR,
	FEATURE_FLAG_REASON_ATTRS,
	FEATURE_FLAG_SCOPE,
	FEATURE_FLAG_SPAN_NAME,
	FEATURE_FLAG_VALUE_ATTR,
	FEATURE_FLAG_VARIATION_INDEX_ATTR,
	getCanonicalKey,
	getContextKeys,
	Hook,
	LD_IDENTIFY_RESULT_STATUS,
	LD_TRACK_SPAN_NAME,
	LDClient,
} from '../integrations/launchdarkly'
import { Observe as ObserveAPI } from '../api/observe'
import { ObserveSDK } from '../sdk/observe'
import { LDObserve } from '../sdk/LDObserve'
import type { ObserveOptions } from '../client/types/observe'
import { Plugin } from './common'
import { ExposureDeduper } from '@launchdarkly/observability-shared'
import {
	ATTR_TELEMETRY_SDK_NAME,
	ATTR_TELEMETRY_SDK_VERSION,
	ATTR_URL_FULL,
} from '@opentelemetry/semantic-conventions'
import { Attributes } from '@opentelemetry/api'
import { internalLog } from '../sdk/util'
import { sdkLog } from '../client/utils/sdkLogger'
import { recordedUrl } from '../client/utils/recorded-url'
import { LDEvaluationReason } from '@launchdarkly/js-sdk-common/dist/cjs/api/data/LDEvaluationReason'

export class Observe extends Plugin<ObserveOptions> implements LDPlugin {
	observe: ObserveAPI | undefined
	options: ObserveOptions | undefined
	private readonly exposureDeduper: ExposureDeduper

	constructor(options?: ObserveOptions) {
		super(options)
		this.options = options
		this.exposureDeduper = new ExposureDeduper(
			options?.flagExposureDedupeWindowMillis,
			options?.flagExposureDedupeMaxSize,
		)
	}

	private initialize(
		ldCredential: string | undefined,
		options?: ObserveOptions,
	) {
		try {
			// Don't run init when called outside of the browser.
			if (
				typeof window === 'undefined' ||
				typeof document === 'undefined'
			) {
				sdkLog(
					'warn',
					'@launchdarkly/observability is not initializing because it is not supported in this environment.',
				)
				return
			}
			// Don't initialize if an projectID is not set.
			if (!ldCredential) {
				sdkLog(
					'warn',
					'@launchdarkly/observability is not initializing because the SDK credential is undefined.',
				)
				return
			}

			this.configureSession(ldCredential, options)

			this.observe = new ObserveSDK({
				...options,
				projectId: ldCredential,
				sessionSecureId: this.sessionSecureID,
			})
			// Apply pre-init `setAttributes` calls before starting, so they
			// reach spans recorded during start (e.g. the document load span).
			LDObserve.applyBufferedAttributes(this.observe)
			// Without `manualStart` the plugin starts the SDK itself; that start
			// is handed to `load` so stops and starts queue behind it.
			const started = options?.manualStart
				? undefined
				: this.observe.start()
			// With `manualStart`, the SDK is attached but not started: telemetry
			// keeps buffering until `start()` runs, so pre-start calls are
			// delivered instead of being dropped.
			LDObserve.load(this.observe, {
				ready: !options?.manualStart,
				started,
			})
		} catch (error) {
			internalLog(
				`Error initializing @launchdarkly/observability SDK`,
				'error',
				error,
			)
		}
	}
	getMetadata() {
		return {
			name: '@launchdarkly/observability',
		}
	}
	register(
		client: LDClient,
		environmentMetadata: LDPluginEnvironmentMetadata,
	) {
		this.observe?.register(client, environmentMetadata)
	}
	getHooks?(metadata: LDPluginEnvironmentMetadata): Hook[] {
		const metaAttrs = {
			[ATTR_TELEMETRY_SDK_NAME]: metadata.sdk.name,
			[ATTR_TELEMETRY_SDK_VERSION]: metadata.sdk.version,
			[FEATURE_FLAG_ENV_ATTR]: metadata.clientSideId,
			[FEATURE_FLAG_PROVIDER_ATTR]: 'LaunchDarkly',
			...(metadata.application?.id
				? { [FEATURE_FLAG_APP_ID_ATTR]: metadata.application.id }
				: {}),
			...(metadata.application?.version
				? {
						[FEATURE_FLAG_APP_VERSION_ATTR]:
							metadata.application.version,
					}
				: {}),
		}
		this.initialize(
			metadata.sdkKey ?? metadata.mobileKey ?? metadata.clientSideId,
			this.options,
		)
		return [
			{
				getMetadata: () => {
					return {
						name: '@launchdarkly/observability/hooks',
					}
				},
				afterIdentify: (hookContext, data, result) => {
					for (const hook of this.observe?.getHooks?.(metadata) ??
						[]) {
						hook.afterIdentify?.(hookContext, data, result)
					}

					const ldContextKeys = getContextKeys(hookContext.context)
					this.observe?.setLDContextKeyAttributes(ldContextKeys)

					if (result.status === 'completed') {
						// The evaluation context changed, so previously
						// recorded exposures are no longer relevant for
						// deduplication. Only reset on a completed identify; a
						// failed one leaves the context unchanged.
						this.exposureDeduper.reset()

						const metadata = {
							...ldContextKeys,
							key:
								this.options?.contextFriendlyName?.(
									hookContext.context,
								) ?? getCanonicalKey(hookContext.context),
							timeout: hookContext.timeout,
							canonicalKey: getCanonicalKey(hookContext.context),
							[LD_IDENTIFY_RESULT_STATUS]: result.status,
						}
						this.observe?.recordLog('LD.identify', 'info', {
							...metaAttrs,
							...metadata,
						})
					}
					return data
				},
				afterEvaluation: (hookContext, data, detail) => {
					for (const hook of this.observe?.getHooks?.(metadata) ??
						[]) {
						hook.afterEvaluation?.(hookContext, data, detail)
					}

					if (this.options?.enableFlagEvaluationSpans === false) {
						return data
					}

					const eventAttributes: Attributes = {
						[FEATURE_FLAG_KEY_ATTR]: hookContext.flagKey,
						[FEATURE_FLAG_VALUE_ATTR]: JSON.stringify(detail.value),
						// only set the following keys when values are defined
						...(detail.variationIndex !== undefined &&
						detail.variationIndex !== null
							? {
									[FEATURE_FLAG_VARIATION_INDEX_ATTR]:
										detail.variationIndex,
								}
							: {}),
					}
					if (detail.reason) {
						for (const attr in FEATURE_FLAG_REASON_ATTRS) {
							const k = attr as keyof LDEvaluationReason
							const value = detail.reason[k]
							if (value !== undefined && value !== null) {
								eventAttributes[FEATURE_FLAG_REASON_ATTRS[k]!] =
									value
							}
						}
					}

					const canonicalKey = hookContext.context
						? getCanonicalKey(hookContext.context)
						: undefined
					if (hookContext.context) {
						eventAttributes[FEATURE_FLAG_CONTEXT_ATTR] =
							JSON.stringify(getContextKeys(hookContext.context))
						eventAttributes[FEATURE_FLAG_CONTEXT_ID_ATTR] =
							canonicalKey
					}

					// Deduplicate repeated exposures that resolve to the same
					// result within the configured window, so that frequent
					// re-evaluations (e.g. React re-renders) don't emit a span
					// per evaluation.
					const dedupeKey = [
						hookContext.flagKey,
						JSON.stringify(detail.value),
						detail.variationIndex ?? '',
						detail.reason?.kind ?? '',
						detail.reason?.ruleId ?? '',
						canonicalKey ?? '',
					].join('|')
					if (!this.observe) {
						// No exposure is emitted when the SDK isn't initialized,
						// so don't start a dedupe window that would suppress
						// later evaluations.
						return data
					}
					if (!this.exposureDeduper.shouldRecord(dedupeKey)) {
						return data
					}

					const attributes = { ...metaAttrs, ...eventAttributes }
					this.observe.startSpan(FEATURE_FLAG_SPAN_NAME, (s) => {
						// Only start the dedupe window once an exposure is
						// actually recorded; a non-recording span (e.g.
						// manualStart before start()) shouldn't suppress later
						// evaluations.
						if (s?.isRecording()) {
							s.addEvent(FEATURE_FLAG_SCOPE, attributes)
							this.exposureDeduper.markRecorded(dedupeKey)
						}
					})

					return data
				},
				afterTrack: (hookContext) => {
					for (const hook of this.observe?.getHooks?.(metadata) ??
						[]) {
						hook.afterTrack?.(hookContext)
					}

					const trackEventsEnabled =
						this.options?.productAnalytics !== false &&
						(typeof this.options?.productAnalytics !== 'object' ||
							this.options.productAnalytics.trackEvents !== false)

					if (!trackEventsEnabled) {
						return
					}

					const trackAttrs: Attributes = {
						[ATTR_URL_FULL]: recordedUrl(
							window.location.href,
							this.options?.sanitizeUrl,
						),
						...(this.observe?.getLDContextKeyAttributes() ?? {}),
						...metaAttrs,
						key: hookContext.key,
						value: hookContext.metricValue,
						...(typeof hookContext.data === 'object'
							? hookContext.data
							: {}),
					}

					this.observe?.startSpan(LD_TRACK_SPAN_NAME, (s) => {
						if (s) {
							s.setAttributes(trackAttrs)
						}
					})
				},
			},
		]
	}
}
