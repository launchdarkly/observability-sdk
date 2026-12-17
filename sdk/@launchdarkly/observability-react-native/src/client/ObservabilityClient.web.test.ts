import { afterEach, describe, expect, it, vi } from 'vitest'

const web = vi.hoisted(() => ({
	getSessionId: vi.fn<() => string | undefined>(),
}))
vi.mock('@launchdarkly/observability', () => ({
	LDObserve: { getSessionId: web.getSessionId, stop: vi.fn() },
}))

import { ObservabilityClient } from './ObservabilityClient.web'
import { _LDObserve } from '../sdk/LDObserve'

afterEach(() => {
	_LDObserve._resetForTesting()
	web.getSessionId.mockReset()
})

describe('web ObservabilityClient session', () => {
	it('reports the browser SDK session id', () => {
		web.getSessionId.mockReturnValue('browser-session')
		const client = new ObservabilityClient('client-key')

		expect(client.getSessionInfo().sessionId).toBe('browser-session')
	})

	it('reports an empty id until the browser SDK has a session', () => {
		web.getSessionId.mockReturnValue(undefined)

		expect(
			new ObservabilityClient('client-key').getSessionInfo().sessionId,
		).toBe('')
	})

	it('resolves getSessionIdWhenReady to the browser session', async () => {
		web.getSessionId.mockReturnValue('browser-session')
		_LDObserve._init(new ObservabilityClient('client-key') as any)

		await expect(_LDObserve.getSessionIdWhenReady(100)).resolves.toBe(
			'browser-session',
		)
		expect(_LDObserve.getSessionInfo().sessionId).toBe('browser-session')
	})
})
