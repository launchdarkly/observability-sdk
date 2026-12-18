import { TraceFlags, context } from '@opentelemetry/api'
import {
	type ExportResult,
	ExportResultCode,
	suppressTracing,
} from '@opentelemetry/core'
import type {
	BufferConfig,
	ReadableSpan,
	SpanExporter,
} from '@opentelemetry/sdk-trace-web'
import { sdkLog } from '../utils/sdkLogger'

const TARGET_BYTES = 24 * 1024
const MAX_QUEUED_BYTES = 4 * 1024 * 1024
const BURST_AGE_MS = 350
const BURST_COUNT = 8
// Estimates count three bytes per character, so this prefix holds at least
// the 48 KiB exit allowance for ASCII-heavy records. Records past it could
// not fit an exit body anyway, and leaving them queued avoids serializing
// the whole backlog at every hidden cadence.
const EXIT_PREFIX_BYTES = 144 * 1024

// Cheap scheduling and retention estimate. Strings are measured by length
// without scanning their contents. The exit transport measures encoded bytes.
function estimateSpan(span: ReadableSpan): number {
	const attributesSize = (attributes: ReadableSpan['attributes']) => {
		let bytes = 0
		for (const key in attributes) {
			const value = attributes[key]
			bytes += 40 + key.length * 3
			for (const item of Array.isArray(value) ? value : [value]) {
				bytes += typeof item === 'string' ? item.length * 3 + 8 : 16
				if (bytes > MAX_QUEUED_BYTES) {
					return bytes
				}
			}
		}
		return bytes
	}
	let bytes = 300 + span.name.length * 3 + attributesSize(span.attributes)
	for (const event of span.events) {
		bytes +=
			80 + event.name.length * 3 + attributesSize(event.attributes ?? {})
	}
	for (const link of span.links) {
		bytes += 100 + attributesSize(link.attributes ?? {})
	}
	return bytes
}

// An exporter that can tell which spans an exit handoff never dispatched.
export type ExitSpanExporter = SpanExporter & {
	exportExit(
		spans: ReadableSpan[],
		done: (result: ExportResult) => void,
	): ReadableSpan[]
}

const spanKey = (span: ReadableSpan) => {
	const { traceId, spanId } = span.spanContext()
	return `${traceId}:${spanId}`
}

type Entry = { span: ReadableSpan; bytes: number; at: number }

export class BrowserSpanQueue {
	private queue: Entry[] = []
	private bytes = 0
	private timer?: ReturnType<typeof setTimeout>
	private deadline = Infinity
	private active?: Promise<void>
	private hidden = false
	private lastExit = -Infinity
	private shutdownPromise?: Promise<void>
	private closing = false
	private dropped = 0
	private readonly maxQueue: number
	private readonly maxBatch: number
	private readonly sparseDelay: number

	constructor(
		private readonly exporter: SpanExporter,
		config?: BufferConfig,
	) {
		this.maxQueue = config?.maxQueueSize ?? 2048
		this.maxBatch = Math.min(
			config?.maxExportBatchSize ?? 1024,
			this.maxQueue,
		)
		this.sparseDelay = config?.scheduledDelayMillis ?? 5000
	}

	add(span: ReadableSpan) {
		if (
			this.closing ||
			!(span.spanContext().traceFlags & TraceFlags.SAMPLED)
		) {
			return
		}
		const bytes = estimateSpan(span)
		if (
			this.queue.length >= this.maxQueue ||
			this.bytes + bytes > MAX_QUEUED_BYTES
		) {
			if (this.dropped++ === 0) {
				sdkLog('debug', 'Browser span queue capacity exceeded')
			}
			return
		}
		this.dropped = 0
		this.queue.push({ span, bytes, at: performance.now() })
		this.bytes += bytes
		this.schedule()
	}

	setHidden(hidden: boolean) {
		if (hidden && !this.hidden) {
			// The lifecycle handler flushes synchronously on hide.
			this.lastExit = performance.now()
		}
		this.hidden = hidden
		this.clearTimer()
		this.schedule()
	}

	private clearTimer() {
		clearTimeout(this.timer)
		this.timer = undefined
		this.deadline = Infinity
	}

	private schedule() {
		if (
			this.closing ||
			(this.active && !this.hidden) ||
			!this.queue.length
		) {
			return
		}
		const age =
			this.queue.length >= BURST_COUNT
				? Math.min(BURST_AGE_MS, this.sparseDelay)
				: this.sparseDelay
		const now = performance.now()
		// A tab can stay hidden for a long time. Keep exporting there through
		// the exit path at the sparse cadence, measured from the last exit
		// handoff so records that did not fit wait for the allowance to free.
		const deadline = this.hidden
			? Math.max(this.queue[0].at, this.lastExit) + this.sparseDelay
			: this.bytes >= TARGET_BYTES || this.queue.length >= this.maxBatch
				? now
				: this.queue[0].at + age
		if (deadline >= this.deadline) {
			return
		}
		this.clearTimer()
		this.deadline = deadline
		this.timer = setTimeout(
			() => {
				this.clearTimer()
				if (this.hidden) {
					this.flushHidden()
					return
				}
				void this.drainActive()?.catch((error) =>
					sdkLog('debug', 'Browser span export failed', error),
				)
			},
			Math.max(0, deadline - now),
		)
	}

	private take(count: number) {
		return this.queue.splice(0, count).map(({ span, bytes }) => {
			this.bytes -= bytes
			return span
		})
	}

	private send(spans: ReadableSpan[], exit = false) {
		let unsent: ReadableSpan[] = []
		const done = new Promise<void>((resolve, reject) => {
			const settle = (result: ExportResult) => {
				if (result.code === ExportResultCode.SUCCESS) {
					resolve()
				} else {
					reject(
						result.error ?? new Error('Browser span export failed'),
					)
				}
			}
			context.with(suppressTracing(context.active()), () => {
				const exporter = this.exporter as Partial<ExitSpanExporter>
				if (exit && exporter.exportExit) {
					unsent = exporter.exportExit(spans, settle)
				} else {
					this.exporter.export(spans, settle)
				}
			})
		})
		return { done, unsent }
	}

	// Put spans that an exit handoff never dispatched back at the head, in
	// their original order and with their original age, so a document that
	// becomes visible again exports them over the ordinary transport. They
	// were just removed, so this cannot grow the queue past its limits.
	private restore(entries: Entry[], unsent: ReadableSpan[]) {
		if (!unsent.length) {
			return
		}
		const age = new Map(entries.map(({ span, at }) => [spanKey(span), at]))
		const restored: Entry[] = []
		let bytes = 0
		for (const span of unsent) {
			const size = estimateSpan(span)
			if (
				this.queue.length + restored.length >= this.maxQueue ||
				this.bytes + bytes + size > MAX_QUEUED_BYTES
			) {
				sdkLog('debug', 'Browser span queue capacity exceeded')
				break
			}
			restored.push({
				span,
				bytes: size,
				at: age.get(spanKey(span)) ?? performance.now(),
			})
			bytes += size
		}
		this.queue.unshift(...restored)
		this.bytes += bytes
	}

	private drainActive() {
		if (this.active || !this.queue.length || this.hidden) {
			return this.active
		}
		this.clearTimer()
		this.active = this.send(this.take(this.maxBatch)).done.finally(() => {
			this.active = undefined
			this.schedule()
		})
		return this.active
	}

	flushHidden() {
		// Only queued work is eligible. An active request may already have
		// reached the collector even if we have not received its response.
		// Records the exit body cannot hold stay queued, so an ordinary hide
		// followed by visible or pageshow still exports them.
		if (this.queue.length) {
			let count = 0
			for (
				let bytes = 0;
				count < this.queue.length &&
				(count === 0 ||
					bytes + this.queue[count].bytes <= EXIT_PREFIX_BYTES);
				count++
			) {
				bytes += this.queue[count].bytes
			}
			const entries = this.queue.slice(0, count)
			const { done, unsent } = this.send(this.take(count), true)
			void done.catch((error) =>
				sdkLog('debug', 'Browser exit span export failed', error),
			)
			this.restore(entries, unsent)
		}
		this.lastExit = performance.now()
		this.clearTimer()
		this.schedule()
	}

	async forceFlush() {
		// Snapshot the amount of work so a producer cannot extend the flush
		// indefinitely. Each drain synchronously removes up to one batch.
		const batches = Math.ceil(this.queue.length / this.maxBatch)
		let failure: unknown
		const recordFailure = (error: unknown) => {
			failure ??= error
		}
		await this.active?.catch(recordFailure)
		for (let i = 0; i < batches && this.queue.length && !this.hidden; i++) {
			await this.drainActive()?.catch(recordFailure)
		}
		if (failure !== undefined) {
			throw failure
		}
	}

	shutdown() {
		if (!this.shutdownPromise) {
			this.closing = true
			this.clearTimer()
			if (this.hidden) {
				this.flushHidden()
			}
			this.shutdownPromise = this.forceFlush().finally(() => {
				this.queue = []
				this.bytes = 0
				return this.exporter.shutdown()
			})
		}
		return this.shutdownPromise
	}
}
