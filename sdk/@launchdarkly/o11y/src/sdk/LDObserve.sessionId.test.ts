import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Observe } from '../api/observe'
import {
	setPersistentSessionSecureID,
	setSessionSecureID,
} from '../client/utils/sessionStorage/highlightSession'

type Global = { LDObserve?: unknown; persistentSessionSecureID?: string }

// LDObserve is a global singleton: drop it so each test gets an unloaded one.
async function freshLDObserve() {
	delete (globalThis as Global).LDObserve
	vi.resetModules()
	return (await import('./LDObserve')).LDObserve
}

beforeEach(() => {
	setSessionSecureID('')
	delete (globalThis as Global).persistentSessionSecureID
})

afterEach(() => {
	delete (globalThis as Global).LDObserve
	delete (globalThis as Global).persistentSessionSecureID
})

describe('LDObserve.getSessionId', () => {
	it('is undefined before the SDK is attached, even with a stored session', async () => {
		const LDObserve = await freshLDObserve()
		setSessionSecureID('previous-page-session')

		expect(LDObserve.getSessionId()).toBeUndefined()
	})

	it('returns the session id stamped on telemetry once attached', async () => {
		const LDObserve = await freshLDObserve()
		setSessionSecureID('stored-session')
		LDObserve.load({} as Observe, { ready: false })

		expect(LDObserve.getSessionId()).toBe('stored-session')

		setPersistentSessionSecureID('replay-session')
		expect(LDObserve.getSessionId()).toBe('replay-session')
	})
})
