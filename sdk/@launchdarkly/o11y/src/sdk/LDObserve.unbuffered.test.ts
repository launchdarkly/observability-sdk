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

describe('LDObserve.flush', () => {
	it('resolves without buffering before the SDK is attached', async () => {
		const LDObserve = await freshLDObserve()
		const sdk = { flush: vi.fn().mockResolvedValue(undefined) }

		await LDObserve.flush()
		LDObserve.load(sdk as unknown as Observe, { ready: false })

		expect(sdk.flush).not.toHaveBeenCalled()
	})

	it('waits for the attached SDK to finish flushing', async () => {
		const LDObserve = await freshLDObserve()
		let finish!: () => void
		const sdk = {
			flush: vi.fn(
				() =>
					new Promise<void>((resolve) => {
						finish = resolve
					}),
			),
		}
		LDObserve.load(sdk as unknown as Observe, { ready: false })

		let flushed = false
		const flushing = LDObserve.flush().then(() => {
			flushed = true
		})
		await Promise.resolve()
		expect(sdk.flush).toHaveBeenCalledTimes(1)
		expect(flushed).toBe(false)

		finish()
		await flushing
		expect(flushed).toBe(true)
	})
})
