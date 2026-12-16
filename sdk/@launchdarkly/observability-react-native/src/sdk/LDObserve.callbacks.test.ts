import { ROOT_CONTEXT, type Span } from '@opentelemetry/api'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ObservabilityClient } from '../client/ObservabilityClient'
import { NoOpSpan, noOpSpan } from '../utils/NoOpSpan'
import { LDObserve, _LDObserve } from './LDObserve'

const name = 'startup-work'
const headers = { 'x-request-id': 'synthetic-request' }
const options = { attributes: { synthetic: true } }

describe.each([
	{
		method: 'startActiveSpan',
		callbackIndex: 1,
		invoke: (cb: (span: Span) => unknown) =>
			LDObserve.startActiveSpan(name, cb, options, ROOT_CONTEXT),
		args: (cb: (span: Span) => unknown) => [
			name,
			cb,
			options,
			ROOT_CONTEXT,
		],
	},
	{
		method: 'runWithHeaders',
		callbackIndex: 2,
		invoke: (cb: (span: Span) => unknown) =>
			LDObserve.runWithHeaders(name, headers, cb, options),
		args: (cb: (span: Span) => unknown) => [name, headers, cb, options],
	},
])(
	'LDObserve.$method startup callbacks',
	({ method, callbackIndex, invoke, args }) => {
		beforeEach(() => _LDObserve._resetForTesting())

		it('runs once during startup and delegates fresh calls after load', async () => {
			let resolveReady!: (ready: boolean) => void
			const ready = new Promise<boolean>((resolve) => {
				resolveReady = resolve
			})
			const clientSpan = new NoOpSpan()
			// Invoke whichever callback the facade sends, including during a replay.
			const dispatch = vi.fn((...callArgs: unknown[]) => {
				const callback = callArgs[callbackIndex] as (
					span: Span,
				) => unknown
				return callback(clientSpan)
			})
			const client = {
				whenInitialized: () => ready,
				[method]: dispatch,
			} as unknown as ObservabilityClient
			const result = Promise.resolve('done')
			const startupCallback = vi.fn((_span: Span) => result)
			const loadedCallback = vi.fn((_span: Span) => result)

			_LDObserve._init(client)

			expect(invoke(startupCallback)).toBe(result)
			expect(startupCallback).toHaveBeenCalledTimes(1)
			expect(startupCallback.mock.calls[0][0]).toBe(noOpSpan)
			expect(noOpSpan.isRecording()).toBe(false)

			resolveReady(true)
			await ready
			expect(_LDObserve._getBufferStatus().isLoaded).toBe(true)
			expect(startupCallback).toHaveBeenCalledTimes(1)
			expect(dispatch).not.toHaveBeenCalled()

			expect(invoke(loadedCallback)).toBe(result)
			expect(dispatch).toHaveBeenCalledExactlyOnceWith(
				...args(loadedCallback),
			)
			expect(loadedCallback).toHaveBeenCalledTimes(1)
			expect(loadedCallback.mock.calls[0][0]).toBe(clientSpan)
		})

		it('propagates synchronous callback errors before initialization', () => {
			const error = new Error('synthetic callback error')
			expect(() =>
				invoke(() => {
					throw error
				}),
			).toThrow(error)
			expect(_LDObserve._getBufferStatus().bufferSize).toBe(0)
		})
	},
)
