import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExportResultCode } from '@opentelemetry/core'
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-web'
import { BrowserSpanQueue } from './span-queue'

let nextId = 0
const span = (name: string, size = 0, spanId = `${name}-${nextId++}`) =>
	({
		name,
		attributes: { payload: '界'.repeat(size) },
		events: [],
		links: [],
		spanContext: () => ({ traceFlags: 1, traceId: 't', spanId }),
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

	it('requeues never-dispatched exit records ahead of newer ones with their original age', async () => {
		const exportExit = vi.fn((spans: ReadableSpan[], done) => {
			done(success)
			return spans.filter(({ name }) => name.startsWith('kept'))
		})
		queue = new BrowserSpanQueue({
			export: send,
			exportExit,
			shutdown: async () => {},
		} as SpanExporter)
		queue.add(span('sent'))
		queue.add(span('kept-1'))
		queue.add(span('kept-2'))
		await vi.advanceTimersByTimeAsync(1000)
		queue.setHidden(true)
		queue.flushHidden()
		queue.add(span('newer'))
		queue.flushHidden()
		expect(
			exportExit.mock.calls.map(([items]) =>
				items.map(({ name }) => name),
			),
		).toEqual([
			['sent', 'kept-1', 'kept-2'],
			['kept-1', 'kept-2', 'newer'],
		])
		queue.setHidden(false)
		await vi.advanceTimersByTimeAsync(3999)
		expect(send).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(1)
		expect(send.mock.calls[0][0].map(({ name }) => name)).toEqual([
			'kept-1',
			'kept-2',
		])
	})

	it('hands only a bounded prefix of a large backlog to each exit handoff', () => {
		const exportExit = vi.fn((spans: ReadableSpan[], done) => {
			done(success)
			return spans.slice(1)
		})
		queue = new BrowserSpanQueue({
			export: send,
			exportExit,
			shutdown: async () => {},
		} as SpanExporter)
		queue.setHidden(true)
		// About 3 KiB estimated each, 300 KiB in total.
		for (let i = 0; i < 100; i++) {
			queue.add(span(String(i), 1000))
		}
		queue.flushHidden()
		queue.flushHidden()
		const [first, second] = exportExit.mock.calls.map(([items]) =>
			items.map(({ name }) => name),
		)
		expect(first.length).toBeGreaterThan(10)
		expect(first.length).toBeLessThan(60)
		// Kept records and the next never-offered records are both offered,
		// each within its own bound, in queue order.
		expect(second).toEqual(
			Array.from({ length: 2 * first.length - 1 }, (_, i) =>
				String(i + 1),
			),
		)
	})

	it('does not let a large record that keeps missing the exit body strand later ones', async () => {
		const exportExit = vi.fn((spans: ReadableSpan[], done) => {
			done(success)
			return spans.filter(({ name }) => name.startsWith('large'))
		})
		queue = new BrowserSpanQueue({
			export: send,
			exportExit,
			shutdown: async () => {},
		} as SpanExporter)
		queue.setHidden(true)
		// About 100 KiB and 60 KiB estimated: they never share a handoff.
		queue.add(span('large', 33_000))
		queue.add(span('medium', 20_000))
		queue.add(span('small'))
		// Larger than the whole handoff bound.
		queue.add(span('large-oversized', 60_000))
		queue.add(span('tail'))
		queue.flushHidden()
		queue.flushHidden()
		queue.flushHidden()
		expect(
			exportExit.mock.calls.map(([items]) =>
				items.map(({ name }) => name),
			),
		).toEqual([
			['large', 'small', 'tail'],
			['large', 'medium'],
			['large', 'large-oversized'],
		])
		queue.setHidden(false)
		await vi.advanceTimersByTimeAsync(5000)
		expect(send.mock.calls[0][0].map(({ name }) => name)).toEqual([
			'large',
			'large-oversized',
		])
	})

	it('still offers kept records when never-offered records fill their bound', () => {
		let first = true
		const exportExit = vi.fn((spans: ReadableSpan[], done) => {
			done(success)
			const unsent = first ? spans : []
			first = false
			return unsent
		})
		queue = new BrowserSpanQueue({
			export: send,
			exportExit,
			shutdown: async () => {},
		} as SpanExporter)
		queue.setHidden(true)
		// About 6 KiB estimated, more than the room new records leave.
		queue.add(span('kept', 2000))
		queue.flushHidden()
		// About 300 KiB estimated, more than one bound.
		for (let i = 0; i < 100; i++) {
			queue.add(span(`new-${i}`, 1000))
		}
		queue.flushHidden()
		const offered = exportExit.mock.calls[1][0].map(({ name }) => name)
		expect(offered[0]).toBe('kept')
		expect(offered.length).toBeGreaterThan(10)
		expect(offered.length).toBeLessThan(60)
	})
})
