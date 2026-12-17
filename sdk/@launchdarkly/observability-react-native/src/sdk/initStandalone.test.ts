import { afterEach, describe, expect, it, vi } from 'vitest'

const create = vi.hoisted(() => ({
	finish: undefined as ((client: unknown) => void) | undefined,
}))
vi.mock('../client/standalone', () => ({
	createStandaloneClient: vi.fn(
		() =>
			new Promise((resolve) => {
				create.finish = resolve
			}),
	),
}))

import { _LDObserve } from './LDObserve'

function fakeClient() {
	return {
		shutdown: vi.fn().mockResolvedValue(undefined),
		stop: vi.fn().mockResolvedValue(undefined),
		whenInitialized: vi.fn().mockResolvedValue(true),
		getContextKeyAttributes: vi.fn(() => ({})),
	}
}

async function waitForCreate() {
	await vi.waitFor(() => expect(create.finish).toBeDefined())
	return create.finish!
}

afterEach(() => {
	create.finish = undefined
	_LDObserve._resetForTesting()
})

describe('LDObserve.initStandalone', () => {
	it('tears down a client built after shutdown arrived instead of starting it', async () => {
		const builtClient = fakeClient()
		const started = _LDObserve.initStandalone('mob-key')
		const finishCreate = await waitForCreate()

		const shutdown = _LDObserve.shutdown()
		finishCreate(builtClient)
		await shutdown

		expect(await started).toBe(false)
		expect(builtClient.shutdown).toHaveBeenCalledTimes(1)
		expect(builtClient.whenInitialized).not.toHaveBeenCalled()
		expect(_LDObserve.isInitialized()).toBe(false)
	})

	it('ignores a plugin registration while a standalone start is pending', async () => {
		const started = _LDObserve.initStandalone('mob-key')
		const finishCreate = await waitForCreate()

		_LDObserve._register('sdk-key', {}, () => undefined)
		expect((_LDObserve as any)._earlyClient).toBeUndefined()

		finishCreate(fakeClient())
		expect(await started).toBe(true)
	})
})
