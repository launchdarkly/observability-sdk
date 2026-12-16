import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExportResultCode } from '@opentelemetry/core'
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-web'
import { BrowserSpanQueue } from './span-queue'

const span = (name: string, size = 0) =>
	({
		name,
		attributes: { payload: '界'.repeat(size) },
		events: [],
		links: [],
		spanContext: () => ({ traceFlags: 1 }),
	}) as unknown as ReadableSpan

describe('BrowserSpanQueue', () => {
	const success = { code: ExportResultCode.SUCCESS }
	const send = vi.fn<SpanExporter['export']>()
	let queue: BrowserSpanQueue

	beforeEach(() => {
		vi.useFakeTimers({
			toFake: ['setTimeout', 'clearTimeout', 'performance'],
		})
		send.mockReset().mockImplementation((_, done) => done(success))
		queue = new BrowserSpanQueue({ export: send, shutdown: async () => {} })
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	it('coalesces sparse traffic', async () => {
		queue.add(span('one'))
		await vi.advanceTimersByTimeAsync(1000)
		queue.add(span('two'))
		expect(send).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(4000)
		expect(send.mock.calls[0][0].map(({ name }) => name)).toEqual([
			'one',
			'two',
		])
	})

	it('drains a burst based on the age of its oldest eligible record', async () => {
		queue.add(span('oldest'))
		await vi.advanceTimersByTimeAsync(300)
		for (let i = 1; i < 8; i++) {
			queue.add(span(String(i)))
		}
		await vi.advanceTimersByTimeAsync(49)
		expect(send).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(1)
		expect(send.mock.calls[0][0]).toHaveLength(8)
	})

	it('keeps the byte-triggered active handoff distinct from exit and resumes on restore', async () => {
		let completeActive!: Parameters<SpanExporter['export']>[1]
		send.mockImplementationOnce((_, done) => {
			completeActive = done
		})
		queue.add(span('active', 9000))
		await vi.advanceTimersByTimeAsync(0)
		queue.add(span('exit', 9000))
		await vi.advanceTimersByTimeAsync(500)
		expect(send).toHaveBeenCalledTimes(1)

		queue.setHidden(true)
		queue.flushHidden()
		queue.flushHidden()
		expect(
			send.mock.calls.map(([items]) => items.map(({ name }) => name)),
		).toEqual([['active'], ['exit']])
		completeActive(success)

		queue.add(span('restored', 9000))
		await vi.advanceTimersByTimeAsync(500)
		expect(send).toHaveBeenCalledTimes(2)
		queue.setHidden(false)
		await vi.advanceTimersByTimeAsync(0)
		expect(send.mock.calls[2][0][0].name).toBe('restored')
	})
})
