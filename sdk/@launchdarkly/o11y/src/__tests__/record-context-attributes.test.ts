import { describe, expect, it, vi } from 'vitest'
import type { LDContextStrict } from '@launchdarkly/js-client-sdk'

vi.mock('../client/workers/highlight-client-worker?worker&inline', () => ({
	default: class MockWorker {
		onmessage = (_e: any) => {}
		postMessage() {}
	},
}))

vi.mock('../sdk/record', () => ({
	RecordSDK: vi.fn(),
}))

vi.mock('../plugins/common', () => ({
	Plugin: class {
		sessionSecureID = 'session-1'
		constructor(public options?: any) {}
		configureSession() {}
	},
}))

import { Record } from '../plugins/record'
import type { RecordOptions } from '../client/types/record'

function createRecord(options?: RecordOptions) {
	const plugin = new Record(options)
	const record = {
		identify: vi.fn(),
		addSessionProperties: vi.fn(),
		removeSessionProperties: vi.fn(),
		getHooks: () => [],
		sessionData: { sessionSecureID: 'session-1' },
		sessionPropertiesReplayEpoch: 0,
	}
	// Avoid starting the real recording SDK; we only exercise the hook.
	;(plugin as any).initialize = () => {
		plugin.record = record as any
	}
	return { plugin, record }
}

function identify(
	plugin: Record,
	context: LDContextStrict,
	status: 'completed' | 'error' | 'shed' = 'completed',
) {
	const [hook] =
		plugin.getHooks?.({
			sdk: { name: 'test-sdk', version: '1.0.0' },
			clientSideId: 'test-client-id',
		} as any) ?? []
	return hook?.afterIdentify?.({ context }, {}, { status })
}

describe('Record context attribute session properties', () => {
	it('adds allowlisted context attributes as session properties', () => {
		const { plugin, record } = createRecord({
			contextAttributes: ['user.region', 'session.apiVersion'],
		})

		identify(plugin, {
			kind: 'multi',
			user: { key: 'user-key', region: 'us-east', plan: 'pro' },
			session: { key: 'session-key', apiVersion: '2.0.0' },
		} as LDContextStrict)

		expect(record.addSessionProperties).toHaveBeenCalledWith({
			'user.region': 'us-east',
			'session.apiVersion': '2.0.0',
		})
	})

	it('does not add session properties when no allowlist is configured', () => {
		const { plugin, record } = createRecord()

		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			region: 'us-east',
		} as LDContextStrict)

		expect(record.addSessionProperties).not.toHaveBeenCalled()
	})

	it('does not add session properties for non-completed identifies', () => {
		const { plugin, record } = createRecord({
			contextAttributes: ['user.region'],
		})

		identify(
			plugin,
			{
				kind: 'user',
				key: 'user-key',
				region: 'us-east',
			} as LDContextStrict,
			'error',
		)
		identify(
			plugin,
			{
				kind: 'user',
				key: 'user-key',
				region: 'us-east',
			} as LDContextStrict,
			'shed',
		)

		expect(record.addSessionProperties).not.toHaveBeenCalled()
	})

	it('does not resend unchanged attributes in the same session', () => {
		const { plugin, record } = createRecord({
			contextAttributes: ['user.region'],
		})
		const context = {
			kind: 'user',
			key: 'user-key',
			region: 'us-east',
		} as LDContextStrict

		identify(plugin, context)
		identify(plugin, context)

		expect(record.addSessionProperties).toHaveBeenCalledTimes(1)
	})

	it('sends updated attributes when they change', () => {
		const { plugin, record } = createRecord({
			contextAttributes: ['user.plan'],
		})

		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			plan: 'pro',
		} as LDContextStrict)
		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			plan: 'enterprise',
		} as LDContextStrict)

		expect(record.addSessionProperties).toHaveBeenNthCalledWith(1, {
			'user.plan': 'pro',
		})
		expect(record.addSessionProperties).toHaveBeenNthCalledWith(2, {
			'user.plan': 'enterprise',
		})
	})

	it('retries attributes after a failed send', () => {
		const { plugin, record } = createRecord({
			contextAttributes: ['user.plan'],
		})
		const context = {
			kind: 'user',
			key: 'user-key',
			plan: 'pro',
		} as LDContextStrict
		record.addSessionProperties
			.mockImplementationOnce(() => {
				throw new Error('worker is gone')
			})
			.mockImplementationOnce(() => {})

		// The first send throws: the attributes must not be recorded as sent.
		identify(plugin, context)
		// The second identify with the same values retries instead of
		// skipping the send as a duplicate.
		identify(plugin, context)
		// Now that the retry succeeded, a third identify is a no-op.
		identify(plugin, context)

		expect(record.addSessionProperties).toHaveBeenCalledTimes(2)
		expect(record.addSessionProperties).toHaveBeenNthCalledWith(2, {
			'user.plan': 'pro',
		})
	})

	it('removes previously-sent attributes the new context no longer provides', () => {
		const { plugin, record } = createRecord({
			contextAttributes: ['user.region', 'user.plan'],
		})

		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			region: 'us-east',
			plan: 'pro',
		} as LDContextStrict)

		// The next identify withholds both attributes as private: nothing is
		// sent, and the previously-sent keys must be removed from the replay
		// state so a continued reset does not reattach them.
		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			_meta: { privateAttributes: ['region', 'plan'] },
		} as LDContextStrict)

		expect(record.addSessionProperties).toHaveBeenCalledTimes(1)
		expect(record.removeSessionProperties).toHaveBeenCalledWith([
			'user.region',
			'user.plan',
		])

		// A later identical identify is a no-op, not a repeated removal.
		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			_meta: { privateAttributes: ['region', 'plan'] },
		} as LDContextStrict)
		expect(record.removeSessionProperties).toHaveBeenCalledTimes(1)
		expect(record.addSessionProperties).toHaveBeenCalledTimes(1)
	})

	it('does not remove previous session attributes after a forced reset', () => {
		const { plugin, record } = createRecord({
			contextAttributes: ['user.region', 'user.plan'],
		})

		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			region: 'us-east',
			plan: 'pro',
		} as LDContextStrict)

		// A forced reset starts a new session with empty replay state and a
		// new replay epoch. The app may have set properties with the same
		// keys, so the plugin must not remove them based on the old payload.
		record.sessionData.sessionSecureID = 'session-2'
		record.sessionPropertiesReplayEpoch = 1
		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			plan: 'pro',
		} as LDContextStrict)

		expect(record.removeSessionProperties).not.toHaveBeenCalled()
		expect(record.addSessionProperties).toHaveBeenLastCalledWith({
			'user.plan': 'pro',
		})
	})

	it('removes dropped attributes when a continued reset keeps replay state', () => {
		const { plugin, record } = createRecord({
			contextAttributes: ['user.region', 'user.plan'],
		})

		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			region: 'us-east',
			plan: 'pro',
		} as LDContextStrict)

		// A continued reset replays the previous properties onto the new
		// session (same replay epoch), so a dropped key must be removed.
		record.sessionData.sessionSecureID = 'session-2'
		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			plan: 'pro',
		} as LDContextStrict)

		expect(record.removeSessionProperties).toHaveBeenCalledWith([
			'user.region',
		])
	})

	it('removes only the attributes the new context dropped', () => {
		const { plugin, record } = createRecord({
			contextAttributes: ['user.region', 'user.plan'],
		})

		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			region: 'us-east',
			plan: 'pro',
		} as LDContextStrict)
		// `region` is dropped; `plan` is updated.
		identify(plugin, {
			kind: 'user',
			key: 'user-key',
			plan: 'enterprise',
		} as LDContextStrict)

		expect(record.removeSessionProperties).toHaveBeenCalledTimes(1)
		expect(record.removeSessionProperties).toHaveBeenCalledWith([
			'user.region',
		])
		expect(record.addSessionProperties).toHaveBeenCalledTimes(2)
		expect(record.addSessionProperties).toHaveBeenNthCalledWith(2, {
			'user.plan': 'enterprise',
		})
	})
})
