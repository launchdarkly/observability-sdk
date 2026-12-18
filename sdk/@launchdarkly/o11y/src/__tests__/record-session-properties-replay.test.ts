import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { RecordSDK } from '../sdk/record'
import { SESSION_STORAGE_KEYS } from '../client/utils/sessionStorage/sessionStorageKeys'
import { setItem } from '../client/utils/storage'
import { MessageType } from '../client/workers/types'

vi.mock('../client/graph/generated/operations', () => ({
	getSdk: () => ({
		initializeSession: vi.fn().mockResolvedValue({
			initializeSession: {
				secure_id: 'test-session',
				project_id: '1',
			},
		}),
	}),
}))

// The worker is mocked: every posted message is captured so the test can see
// exactly which Properties/Identify messages reach the worker.
const posted: any[] = []
vi.mock('../client/workers/highlight-client-worker?worker&inline', () => ({
	default: class MockWorker {
		onmessage: any
		postMessage(message: any) {
			posted.push(message)
		}
	},
}))

const propertiesMessages = () =>
	posted.filter((m) => m?.message?.type === MessageType.Properties)
const identifyMessages = () =>
	posted.filter((m) => m?.message?.type === MessageType.Identify)

describe('RecordSDK session properties replay across resets', () => {
	let sdk: RecordSDK | undefined

	beforeEach(() => {
		posted.length = 0
		sessionStorage.clear()
	})

	afterEach(() => {
		sdk?.stop(true)
		sdk = undefined
		sessionStorage.clear()
	})

	it('replays session properties onto a continued session after a reset', async () => {
		sdk = new RecordSDK({
			organizationID: '1',
			sessionSecureID: 'seed',
		})
		await sdk.start()
		// A completed identify persists the user the way `identify()` does;
		// RecordSDK's constructor cleared these on the fresh session above.
		setItem(SESSION_STORAGE_KEYS.USER_IDENTIFIER, 'user-key')
		setItem(
			SESSION_STORAGE_KEYS.USER_OBJECT,
			JSON.stringify({ plan: 'pro' }),
		)

		sdk.addSessionProperties({ 'user.region': 'us-east' })
		expect(propertiesMessages()).toHaveLength(1)
		posted.length = 0

		// A continued reset (e.g. the MAX_SESSION_LENGTH rollover in _save):
		// the user identify is replayed, and the session properties must be
		// replayed too so the new session stays searchable by them.
		await (sdk as any)._reset({})

		const replayed = propertiesMessages()
		expect(replayed).toHaveLength(1)
		expect(replayed[0].message.propertiesObject).toEqual({
			'user.region': 'us-east',
		})
		// The user identify replay is unchanged.
		expect(identifyMessages()).toHaveLength(1)
	})

	it('does not replay session properties on a forced anonymous reset', async () => {
		sdk = new RecordSDK({
			organizationID: '1',
			sessionSecureID: 'seed',
		})
		await sdk.start()
		sdk.addSessionProperties({ 'user.region': 'us-east' })
		posted.length = 0

		await (sdk as any)._reset({ forceNew: true })

		expect(propertiesMessages()).toHaveLength(0)
		expect(identifyMessages()).toHaveLength(0)

		// The dropped properties do not come back on a later continued reset.
		await (sdk as any)._reset({})
		expect(propertiesMessages()).toHaveLength(0)
	})

	it('replays properties merged by key from every addSessionProperties call', async () => {
		sdk = new RecordSDK({
			organizationID: '1',
			sessionSecureID: 'seed',
		})
		await sdk.start()

		// Earlier keys must survive a later whole-object write.
		sdk.addSessionProperties({ 'user.region': 'us-east' })
		sdk.addSessionProperties({ 'user.plan': 'pro' })
		posted.length = 0

		await (sdk as any)._reset({})

		const replayed = propertiesMessages()
		expect(replayed).toHaveLength(1)
		expect(replayed[0].message.propertiesObject).toEqual({
			'user.region': 'us-east',
			'user.plan': 'pro',
		})
	})

	it('does not let built-in session writes replace stored properties', async () => {
		sdk = new RecordSDK({
			organizationID: '1',
			sessionSecureID: 'seed',
		})
		await sdk.start()
		sdk.addSessionProperties({ 'user.region': 'us-east' })

		// The SDK writes its own session properties (referrer, sessionKey,
		// reload in `start()` and the path listener) on every session; those
		// must not replace the externally-set ones.
		;(sdk as any)._addSdkSessionProperties({
			referrer: 'https://example.com',
		})
		;(sdk as any)._addSdkSessionProperties({ reload: true })
		posted.length = 0

		await (sdk as any)._reset({})

		const replayed = propertiesMessages()
		expect(replayed).toHaveLength(1)
		expect(replayed[0].message.propertiesObject).toEqual({
			'user.region': 'us-east',
		})
	})

	it('does not overwrite session properties written during reset startup', async () => {
		sdk = new RecordSDK({
			organizationID: '1',
			sessionSecureID: 'seed',
		})
		await sdk.start()
		sdk.addSessionProperties({
			'user.region': 'us-east',
			'user.plan': 'pro',
		})
		posted.length = 0

		// An identify hook writes newer properties while the reset's `start()`
		// is still running. Those land on the new session directly, so the
		// stale snapshot must not overwrite them; the untouched key still
		// replays.
		const reset = (sdk as any)._reset({})
		sdk.addSessionProperties({ 'user.region': 'eu-west' })
		await reset

		const messages = propertiesMessages()
		expect(
			messages.some(
				(m) => m.message.propertiesObject['user.region'] === 'eu-west',
			),
		).toBe(true)
		expect(
			messages.some(
				(m) => m.message.propertiesObject['user.region'] === 'us-east',
			),
		).toBe(false)
		expect(
			messages.some(
				(m) => m.message.propertiesObject['user.plan'] === 'pro',
			),
		).toBe(true)
	})

	it('advances the replay epoch only when a reset clears replay state', async () => {
		sdk = new RecordSDK({
			organizationID: '1',
			sessionSecureID: 'seed',
		})
		await sdk.start()
		const initialEpoch = sdk.sessionPropertiesReplayEpoch

		// A continued reset keeps the replay state, so the epoch is stable.
		await (sdk as any)._reset({})
		expect(sdk.sessionPropertiesReplayEpoch).toBe(initialEpoch)

		// A forced anonymous reset clears the replay state.
		await (sdk as any)._reset({ forceNew: true })
		expect(sdk.sessionPropertiesReplayEpoch).toBe(initialEpoch + 1)
	})

	it('does not replay removed session properties', async () => {
		sdk = new RecordSDK({
			organizationID: '1',
			sessionSecureID: 'seed',
		})
		await sdk.start()
		sdk.addSessionProperties({ 'user.region': 'us-east' })
		// The context no longer provides the attribute (removed or marked
		// private); the removal must be honored by the replay.
		sdk.removeSessionProperties(['user.region'])
		posted.length = 0

		await (sdk as any)._reset({})

		expect(propertiesMessages()).toHaveLength(0)
	})
})
