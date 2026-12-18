import { type ExportResult, ExportResultCode } from '@opentelemetry/core'
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-base'
import type { NativeBridge } from './bridge'
import { toWireSpan } from './wire'

/**
 * Hands finished spans to the native SDK, which re-creates them on its tracer so they get the
 * native `session.id`, sampling, batching, persistence, and delivery. Mirrors Flutter's
 * `_NativeSpanExporter`.
 */
export class NativeSpanExporter implements SpanExporter {
	private stopped = false

	constructor(private readonly bridge: NativeBridge) {}

	export(
		spans: ReadableSpan[],
		resultCallback: (result: ExportResult) => void,
	): void {
		if (this.stopped) {
			resultCallback({ code: ExportResultCode.FAILED })
			return
		}
		try {
			this.bridge.exportSpans(spans.map(toWireSpan))
			resultCallback({ code: ExportResultCode.SUCCESS })
		} catch (error) {
			resultCallback({
				code: ExportResultCode.FAILED,
				error: error as Error,
			})
		}
	}

	shutdown(): Promise<void> {
		this.stopped = true
		return Promise.resolve()
	}

	forceFlush(): Promise<void> {
		return Promise.resolve()
	}
}
