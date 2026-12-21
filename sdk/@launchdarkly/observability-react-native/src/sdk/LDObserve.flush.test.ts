import { beforeEach, describe, expect, it, vi } from 'vitest'
import { _LDObserve } from './LDObserve'
import type { ObservabilityClient } from '../client/ObservabilityClient'

function deferred<T = void>() {
	let resolve!: (value: T) => void
	const promise = new Promise<T>((r) => {
		resolve = r
	})
	return { promise, resolve }
}

function fakeClient() {
	const ready = deferred<boolean>()
	const flushDone = deferred()
	const calls: string[] = []
	const client = {
		whenInitialized: () => ready.promise,
		getContextKeyAttributes: () => ({}),
		recordLog: vi.fn(() => calls.push('recordLog')),
		flush: vi.fn(() => {
			calls.push('flush')
			return flushDone.promise
		}),
		stop: vi.fn().mockResolvedValue(undefined),
	}
	return {
		client,
		calls,
		ready,
		flushDone,
		asClient: client as unknown as ObservabilityClient,
	}
}

function track(promise: Promise<void>) {
	const state = { settled: false }
	void promise.then(() => {
		state.settled = true
	})
	return state
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('LDObserve.flush before the client is ready', () => {
	beforeEach(() => {
		_LDObserve._resetForTesting()
	})

	it('resolves immediately when nothing is registered', async () => {
		await expect(_LDObserve.flush()).resolves.toBeUndefined()

		const { client, asClient, ready } = fakeClient()
		_LDObserve._init(asClient)
		ready.resolve(true)
		await tick()

		expect(client.flush).not.toHaveBeenCalled()
	})

	it('waits for the starting client to load, flush its buffered telemetry, and finish', async () => {
		const { client, asClient, ready, flushDone, calls } = fakeClient()
		_LDObserve._init(asClient)
		_LDObserve.recordLog('before ready', 'info')

		const flushed = track(_LDObserve.flush())
		await tick()
		expect(flushed.settled).toBe(false)
		expect(client.flush).not.toHaveBeenCalled()

		ready.resolve(true)
		await tick()
		expect(calls).toEqual(['recordLog', 'flush'])
		expect(flushed.settled).toBe(false)

		flushDone.resolve()
		await tick()
		expect(flushed.settled).toBe(true)
	})

	it('resolves without flushing when the starting client fails to initialize', async () => {
		const { client, asClient, ready } = fakeClient()
		_LDObserve._init(asClient)

		const flushed = track(_LDObserve.flush())
		ready.resolve(false)
		await tick()

		expect(flushed.settled).toBe(true)
		expect(client.flush).not.toHaveBeenCalled()
	})

	it('resolves when the starting client is stopped', async () => {
		const { client, asClient } = fakeClient()
		_LDObserve._init(asClient)

		const flushed = track(_LDObserve.flush())
		await _LDObserve.stop()
		await tick()

		expect(flushed.settled).toBe(true)
		expect(client.flush).not.toHaveBeenCalled()
	})
})
