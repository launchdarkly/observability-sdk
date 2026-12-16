import {
	context,
	ROOT_CONTEXT,
	trace,
	type Attributes,
	type Context,
	type Exception,
	type Link,
	type Span,
	type SpanOptions,
} from '@opentelemetry/api'
import {
	AlwaysOnSampler,
	StackContextManager,
	WebTracerProvider,
	type ReadableSpan,
	type SpanProcessor,
} from '@opentelemetry/sdk-trace-web'
import {
	BROWSER_TRACER_NAME,
	PREVIOUS_SESSION_ID_ATTRIBUTE,
	SESSION_ID_ATTRIBUTE,
	createBrowserTraceResource,
	setSessionSpanAttributes,
} from '../client/otel'
import { getNoopSpan } from '../client/otel/utils'
import { getPersistentSessionSecureID } from '../client/utils/sessionStorage/highlightSession'

const MAX_SPANS = 64
const MAX_ATTRIBUTES = 16
const MAX_NESTED_ATTRIBUTES = 4
const MAX_EVENTS = 4
const MAX_LINKS = 4
const MAX_STRING = 256
const MAX_ARRAY = 4
const MAX_AGE_MS = 60_000

const startupContext = new StackContextManager().enable()
const startupGenerations = new WeakMap<Span, StartupSpans>()

function activeSpanContext(): Context {
	const active = context.active()
	return active === ROOT_CONTEXT ? startupContext.active() : active
}

function isSessionAttribute(key: string) {
	return key === SESSION_ID_ATTRIBUTE || key === PREVIOUS_SESSION_ID_ATTRIBUTE
}

function boundedAttributes(
	attributes?: Attributes,
	limit = MAX_ATTRIBUTES,
): Attributes {
	const result: Attributes = Object.create(null)
	let count = 0
	for (const key in attributes) {
		if (count++ === limit) break
		if (
			isSessionAttribute(key) ||
			!Object.prototype.hasOwnProperty.call(attributes, key)
		)
			continue
		result[key.slice(0, MAX_STRING)] = boundedValue(attributes[key])
	}
	return result
}

function boundedValue(value: Attributes[string]): Attributes[string] {
	if (typeof value === 'string') return value.slice(0, MAX_STRING)
	if (Array.isArray(value)) {
		return (value as (string | number | boolean | null | undefined)[])
			.slice(0, MAX_ARRAY)
			.map((item) =>
				typeof item === 'string' ? item.slice(0, MAX_STRING) : item,
			) as Attributes[string]
	}
	return value
}

function boundedLink(link: Link): Link {
	const { traceId, spanId, traceFlags, isRemote, traceState } = link.context
	return {
		context: {
			traceId: traceId.slice(0, 32),
			spanId: spanId.slice(0, 16),
			traceFlags,
			isRemote,
			traceState,
		},
		attributes: boundedAttributes(link.attributes, MAX_NESTED_ATTRIBUTES),
	}
}

function boundedException(exception: Exception): Exception {
	if (typeof exception === 'string') return exception.slice(0, MAX_STRING)
	const { code, name, message, stack } = exception
	const details = {
		message: message?.slice(0, MAX_STRING),
		stack: stack?.slice(0, MAX_STRING),
	}
	if (code !== undefined) {
		return {
			...details,
			code: typeof code === 'string' ? code.slice(0, MAX_STRING) : code,
			name: name?.slice(0, MAX_STRING),
		}
	}
	if (name !== undefined)
		return { ...details, name: name.slice(0, MAX_STRING) }
	return { ...details, message: details.message ?? '' }
}

/** Owns the live and completed startup spans for one project and session. */
export class StartupSpans implements SpanProcessor {
	private readonly deadline = Date.now() + MAX_AGE_MS
	private readonly timer = setTimeout(() => this.discard(), MAX_AGE_MS)
	private readonly ended: ReadableSpan[] = []
	private readonly tracer
	private admitted = 0
	private discarded = false
	private accept?: (span: ReadableSpan) => void

	constructor(
		config: Parameters<typeof createBrowserTraceResource>[0],
		private readonly sessionId: string,
	) {
		const provider = new WebTracerProvider({
			resource: createBrowserTraceResource(config),
			sampler: new AlwaysOnSampler(),
			spanLimits: {
				attributeCountLimit: MAX_ATTRIBUTES + 2, // Reserve space for session attributes.
				attributeValueLengthLimit: MAX_STRING,
				eventCountLimit: MAX_EVENTS,
				linkCountLimit: MAX_LINKS,
				attributePerEventCountLimit: MAX_NESTED_ATTRIBUTES,
				attributePerLinkCountLimit: MAX_NESTED_ATTRIBUTES,
			},
			spanProcessors: [this],
		})
		this.tracer = provider.getTracer(BROWSER_TRACER_NAME)
	}

	private isCurrent() {
		if (this.discarded) return false
		if (
			Date.now() >= this.deadline ||
			!this.sessionId ||
			this.sessionId !== getPersistentSessionSecureID()
		) {
			this.discard()
			return false
		}
		return true
	}

	startActiveSpan(
		name: string,
		options: SpanOptions | undefined,
		parent: Context | undefined,
		defaults: readonly (Attributes | undefined)[],
		callback: (span: Span) => any,
	) {
		if (!this.isCurrent() || this.admitted >= MAX_SPANS) {
			return callback(getNoopSpan())
		}
		this.admitted++
		let parentContext = parent ?? activeSpanContext()
		const parentSpan = trace.getSpan(parentContext)
		const generation = parentSpan && startupGenerations.get(parentSpan)
		if (generation && generation !== this) {
			// An identify or plugin replacement can happen inside a callback.
			parentContext = trace.deleteSpan(parentContext)
		}
		const spanAttributes = boundedAttributes(options?.attributes)
		const attributes = Object.assign(
			Object.create(null),
			spanAttributes,
			...defaults.map((values) => boundedAttributes(values)),
			spanAttributes,
		)
		const span = this.tracer.startSpan(
			name.slice(0, MAX_STRING),
			{
				...options,
				attributes: boundedAttributes(attributes),
				links: options?.links?.slice(0, MAX_LINKS).map(boundedLink),
			},
			parentContext,
		)
		const handle = this.boundedSpan(span)
		startupGenerations.set(handle, this)
		const active = trace.setSpan(parentContext, handle)
		return startupContext.with(active, () =>
			context.with(active, callback, undefined, handle),
		)
	}

	private boundedSpan(span: Span): Span {
		const mutate = (fn: () => void) => {
			if (this.isCurrent() && span.isRecording()) fn()
			return handle
		}
		const handle: Span = {
			spanContext: () => span.spanContext(),
			isRecording: () => this.isCurrent() && span.isRecording(),
			end: (time) => span.end(time),
			setAttribute: (key, value) =>
				mutate(() => {
					if (!isSessionAttribute(key)) {
						span.setAttribute(
							key.slice(0, MAX_STRING),
							boundedValue(value)!,
						)
					}
				}),
			setAttributes: (attributes) =>
				mutate(() => span.setAttributes(boundedAttributes(attributes))),
			updateName: (name) =>
				mutate(() => span.updateName(name.slice(0, MAX_STRING))),
			setStatus: (status) =>
				mutate(() =>
					span.setStatus({
						code: status.code,
						message: status.message?.slice(0, MAX_STRING),
					}),
				),
			addEvent: (name, attributesOrTime, time) =>
				mutate(() =>
					span.addEvent(
						name.slice(0, MAX_STRING),
						typeof attributesOrTime === 'number' ||
							attributesOrTime instanceof Date ||
							Array.isArray(attributesOrTime)
							? attributesOrTime
							: boundedAttributes(
									attributesOrTime,
									MAX_NESTED_ATTRIBUTES,
								),
						time,
					),
				),
			recordException: (exception, time) => {
				mutate(() =>
					span.recordException(boundedException(exception), time),
				)
			},
			addLink: (link) => mutate(() => span.addLink(boundedLink(link))),
			addLinks: (links) =>
				mutate(() =>
					span.addLinks(links.slice(0, MAX_LINKS).map(boundedLink)),
				),
		}
		return handle
	}

	promote(accept: (span: ReadableSpan) => void) {
		if (!this.isCurrent()) return
		this.accept = accept
		for (const span of this.ended.splice(0)) accept(span)
	}

	discard() {
		clearTimeout(this.timer)
		this.discarded = true
		this.accept = undefined
		this.ended.length = 0
	}

	onStart(span: Span) {
		setSessionSpanAttributes(span)
	}

	onEnd(span: ReadableSpan) {
		if (!this.isCurrent()) return
		if (this.accept) this.accept(span)
		else this.ended.push(span)
	}

	async forceFlush() {}
	async shutdown() {
		this.discard()
	}
}
