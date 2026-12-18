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
})
