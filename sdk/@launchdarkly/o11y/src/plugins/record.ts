import { type HighlightClassOptions } from '../client'
import type { LDPlugin, LDPluginEnvironmentMetadata } from './plugin'
import {
	FEATURE_FLAG_APP_ID_ATTR,
	FEATURE_FLAG_APP_VERSION_ATTR,
	FEATURE_FLAG_ENV_ATTR,
	FEATURE_FLAG_PROVIDER_ATTR,
	getCanonicalKey,
	getContextAttributes,
	getContextKeys,
	Hook,
	LDClient,
} from '../integrations/launchdarkly'
import { RecordSDK } from '../sdk/record'
import firstloadVersion from '../version'
import { setupMixpanelIntegration } from '../integrations/mixpanel'
import { setupAmplitudeIntegration } from '../integrations/amplitude'
import { LDRecord } from '../sdk/LDRecord'
import type { RecordOptions } from '../client/types/record'
import { Plugin } from './common'
import { internalLog } from '../sdk/util'
import { sdkLog } from '../client/utils/sdkLogger'
import {
	ATTR_TELEMETRY_SDK_NAME,
	ATTR_TELEMETRY_SDK_VERSION,
} from '@opentelemetry/semantic-conventions'

export class Record extends Plugin<RecordOptions> implements LDPlugin {
	record: RecordSDK | undefined
	options: RecordOptions | undefined
	private lastContextAttributes:
		| {
				sessionId: string | undefined
				replayEpoch: number | undefined
				payload: string
		  }
		| undefined

	constructor(options?: RecordOptions) {
		super(options)
		this.options = options
	}

	private initialize(
		ldCredential: string | undefined,
		options?: RecordOptions,
	) {
		try {
			// Don't run init when called outside of the browser.
			if (
				typeof window === 'undefined' ||
				typeof document === 'undefined'
			) {
				sdkLog(
					'warn',
					'@launchdarkly/session-replay is not initializing because it is not supported in this environment.',
				)
				return
			}
			if (typeof Worker === 'undefined') {
				sdkLog(
					'warn',
					'@launchdarkly/session-replay is not initializing because Worker is not supported.',
				)
				return
			}
			// Don't initialize if an projectID is not set.
			if (!ldCredential) {
				sdkLog(
					'warn',
					'@launchdarkly/session-replay is not initializing because the SDK credential is undefined.',
				)
				return
			}

			this.configureSession(ldCredential, options)

			const client_options: HighlightClassOptions = {
				...options,
				organizationID: ldCredential,
				firstloadVersion,
				environment: options?.environment || 'production',
				appVersion: options?.version,
				sessionSecureID: this.sessionSecureID,
				privacySetting: options?.privacySetting ?? 'strict',
			}

			this.record = new RecordSDK(client_options)
			// Without `manualStart` the plugin starts the SDK itself; that start
			// is handed to `load` so stops and starts queue behind it.
			const started = options?.manualStart
				? undefined
				: this.record.start()
			// With `manualStart`, the SDK is attached but not started: calls
			// keep buffering until `start()` runs.
			LDRecord.load(this.record, {
				ready: !options?.manualStart,
				started,
			})

			if (
				!options?.integrations?.mixpanel?.disabled &&
				options?.integrations?.mixpanel?.projectToken
			) {
				setupMixpanelIntegration(options.integrations.mixpanel)
			}

			if (
				!options?.integrations?.amplitude?.disabled &&
				options?.integrations?.amplitude?.apiKey
			) {
				setupAmplitudeIntegration(options.integrations.amplitude)
			}
		} catch (error) {
			internalLog(
				`Error initializing @launchdarkly/session-replay SDK`,
				'error',
				error,
			)
		}
	}

	getMetadata() {
		return {
			name: '@launchdarkly/session-replay',
		}
	}

	register(
		client: LDClient,
		environmentMetadata: LDPluginEnvironmentMetadata,
	) {
		this.record?.register(client, environmentMetadata)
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
						name: '@launchdarkly/session-replay/hooks',
					}
				},
				afterIdentify: (hookContext, data, result) => {
					for (const hook of this.record?.getHooks?.(metadata) ??
						[]) {
						hook.afterIdentify?.(hookContext, data, result)
					}
					if (result.status === 'completed') {
						const metadata = {
							...getContextKeys(hookContext.context),
							key:
								this.options?.contextFriendlyName?.(
									hookContext.context,
								) ?? getCanonicalKey(hookContext.context),
							canonicalKey: getCanonicalKey(hookContext.context),
						}
						this.record?.identify(
							metadata.key,
							{
								...metaAttrs,
								...metadata,
							},
							'LaunchDarkly',
						)

						const contextAttributes =
							this.options?.contextAttributes
						if (contextAttributes?.length) {
							const attributes = getContextAttributes(
								hookContext.context,
								contextAttributes,
							)
							const payload = JSON.stringify(attributes)
							const sessionId =
								this.record?.sessionData?.sessionSecureID
							const replayEpoch =
								this.record?.sessionPropertiesReplayEpoch
							const last = this.lastContextAttributes
							if (
								!last ||
								last.sessionId !== sessionId ||
								last.payload !== payload
							) {
								// Keys the context no longer provides
								// (removed, nulled, or marked private) must not
								// survive in the replay state: drop them so a
								// continued reset does not reattach attributes
								// the latest context withheld. Only do this when
								// the replay state still holds the previous
								// payload: after a forced reset it was cleared,
								// and removing keys then could delete matching
								// properties the app set on the new session.
								const replayStateSurvived =
									last?.replayEpoch === replayEpoch
								let previous: { [key: string]: string } = {}
								if (replayStateSurvived) {
									try {
										previous = last
											? JSON.parse(last.payload)
											: {}
									} catch {
										previous = {}
									}
								}
								const removed = Object.keys(previous).filter(
									(key) => !(key in attributes),
								)
								if (removed.length) {
									try {
										this.record?.removeSessionProperties(
											removed,
										)
									} catch (error) {
										internalLog(
											`Error removing session context attributes`,
											'error',
											error,
										)
									}
								}
								if (Object.keys(attributes).length > 0) {
									try {
										this.record?.addSessionProperties(
											attributes,
										)
										// Only mark the attributes as sent once
										// the send itself succeeded, so a
										// failed send is retried on the next
										// identify instead of being skipped as
										// a duplicate.
										this.lastContextAttributes = {
											sessionId,
											replayEpoch,
											payload,
										}
									} catch (error) {
										internalLog(
											`Error adding session context attributes`,
											'error',
											error,
										)
									}
								} else {
									// An empty allowlisted set sends nothing,
									// but it is still the current state:
									// record it so later identical
									// identifies are no-ops.
									this.lastContextAttributes = {
										sessionId,
										replayEpoch,
										payload,
									}
								}
							}
						}
					}
					return data
				},
				afterEvaluation: (hookContext, data, detail) => {
					for (const hook of this.record?.getHooks?.(metadata) ??
						[]) {
						hook.afterEvaluation?.(hookContext, data, detail)
					}
					return data
				},
				afterTrack: (hookContext) => {
					for (const hook of this.record?.getHooks?.(metadata) ??
						[]) {
						hook.afterTrack?.(hookContext)
					}
					this.record?.track(hookContext.key, {
						data: hookContext.data,
						value: hookContext.metricValue,
					})
				},
			},
		]
	}
}
