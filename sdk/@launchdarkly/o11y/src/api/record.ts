import type { SessionDetails, StartOptions } from '../client/types/types'
import type { LDClient } from '../integrations/launchdarkly'
import type { LDPluginEnvironmentMetadata } from '../plugins/plugin'
import { Hook } from '../integrations/launchdarkly'

export interface Record {
	/**
	 * Start the session when running in `manualStart` mode.
	 * Can be used to force start a new session.
	 * Can safely be called before the SDK has initialized (e.g. before the
	 * plugin registers): the call resolves once the SDK is attached and
	 * started, without throwing.
	 * @param options the session start options.
	 */
	start: (options?: StartOptions) => Promise<void>
	/**
	 * Stop the session recording.
	 * Can safely be called before the SDK has initialized; before `start()`
	 * it cancels a pending start instead of throwing.
	 */
	stop: () => void
	/**
	 * Add custom session-level properties. These are attached to the current session
	 * and are searchable, but do not create timeline Track events.
	 */
	addSessionProperties: (properties: { [key: string]: any }) => void
	/**
	 * Remove previously-set session-level properties so they are no longer
	 * replayed onto continued sessions. Values already attached to the current
	 * session cannot be unsent; this only stops their replay.
	 */
	removeSessionProperties: (properties: string[]) => void
	/**
	 * Snapshot an HTML <canvas> element in WebGL manual snapshotting mode.
	 * See {@link https://www.highlight.io/docs/getting-started/browser/replay-configuration/canvas#manual-snapshotting}
	 * for more information.
	 */
	snapshot: (element: HTMLCanvasElement) => Promise<void>
	getSession: () => SessionDetails | null
	getRecordingState: () => 'NotRecording' | 'Recording'
	register(
		client: LDClient,
		environmentMetadata: LDPluginEnvironmentMetadata,
	): void
	getHooks?(metadata: LDPluginEnvironmentMetadata): Hook[]
}
