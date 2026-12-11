import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ObserveSDK } from './observe'
import * as otel from '../client/otel'
import type { ConsoleMethods } from '../client/types/client'
import type { ErrorMessage } from '../client/types/shared-types'
import {
	isSdkDebugLogging,
	setSdkDebugLogging,
} from '../client/utils/sdkLogger'

// base64url of a context JSON; not a real person.
const B64 =
	'eyJraW5kIjoidXNlciIsImtleSI6InUxIiwibmFtZSI6IkphbmUiLCJlbWFpbCI6ImphbmVAZXhhbXBsZS5jb20ifQ'

const baseOptions = {
	backendUrl: 'https://pub.highlight.io',
	otel: { otlpEndpoint: 'https://otel.highlight.io' },
	projectId: '1',
	sessionSecureId: 'test-session',
	environment: 'test',
}

describe('ObserveSDK log and error hygiene', () => {
	let addEvent: ReturnType<typeof vi.fn>
	let setAttributes: ReturnType<typeof vi.fn>
	let setStatus: ReturnType<typeof vi.fn>
	let startActiveSpan: ReturnType<typeof vi.fn>

	beforeEach(() => {
		addEvent = vi.fn()
		setAttributes = vi.fn()
		setStatus = vi.fn()
		const fakeSpan = {
			addEvent,
			setAttribute: vi.fn(),
			setAttributes,
			setStatus,
			recordException: vi.fn(),
			end: vi.fn(),
			isRecording: () => true,
		}
		startActiveSpan = vi.fn((_name: string, cb: (span: any) => any) =>
			cb(fakeSpan),
		)
		vi.spyOn(otel, 'getTracer').mockReturnValue({
			startActiveSpan,
		} as any)
	})

	afterEach(() => {
		setSdkDebugLogging(false)
		vi.restoreAllMocks()
	})

	it('redacts the LaunchDarkly context segment from recorded log messages', () => {
		const observe = new ObserveSDK(baseOptions)
		observe.recordLog(
			`[LaunchDarkly] Opening stream connection to https://clientstream.launchdarkly.com/eval/6ac3ffaf1d5ff3065c65987b/${B64}?h=x`,
			'info',
		)

		expect(startActiveSpan).toHaveBeenCalledWith(
			otel.LOG_SPAN_NAME,
			expect.any(Function),
		)
		expect(addEvent).toHaveBeenCalledTimes(1)
		const [eventName, attributes] = addEvent.mock.calls[0]
		expect(eventName).toBe('log')
		expect(attributes[otel.ATTR_LOG_MESSAGE]).toBe(
			'[LaunchDarkly] Opening stream connection to https://clientstream.launchdarkly.com/eval/6ac3ffaf1d5ff3065c65987b/REDACTED?h=x',
		)
		expect(attributes[otel.ATTR_LOG_SEVERITY]).toBe('info')
	})

	it('leaves other log messages untouched', () => {
		const observe = new ObserveSDK(baseOptions)
		observe.recordLog('checkout complete', 'info', { orderId: 'o-1' })

		const [, attributes] = addEvent.mock.calls[0]
		expect(attributes[otel.ATTR_LOG_MESSAGE]).toBe('checkout complete')
		expect(attributes.orderId).toBe('o-1')
	})

	it('sanitizes console error levels case-insensitively', () => {
		const sanitizeErrorMessage = vi.fn(() => 'sanitized')
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage,
		})
		;(
			observe as unknown as {
				_recordLog: (message: string, level: ConsoleMethods) => void
			}
		)._recordLog('secret key', 'Error' as ConsoleMethods)

		const logEvent = addEvent.mock.calls.find(([name]) => name === 'log')
		expect(logEvent?.[1][otel.ATTR_LOG_MESSAGE]).toBe('sanitized')
		expect(sanitizeErrorMessage).toHaveBeenCalledWith(
			'secret key',
			undefined,
		)
	})

	it('records sanitized exception messages and parsed frames', () => {
		const sanitizeErrorMessage = vi.fn(
			(message: string) => `sanitized-${message.length}`,
		)
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage,
		})
		const message = 'flag acme-key missing'
		const cause = new Error('cause-acme-key')
		const nestedCause = 'nested-acme-key'
		cause.cause = nestedCause
		const error = Object.assign(new Error(message), {
			code: 'LD_FLAG_MISSING',
			cause,
		})
		const integrationError = vi.fn()
		;(
			observe as unknown as {
				_integrations: Array<{
					error: ReturnType<typeof vi.fn>
				}>
			}
		)._integrations.push({ error: integrationError })

		observe.recordError(error, 'Failure', {
			owner: 'team-a',
			'exception.cause': 'caller-cause',
		})

		const exceptionEvent = addEvent.mock.calls.find(
			([name]) => name === 'exception',
		)?.[1] as Record<string, unknown>
		expect(exceptionEvent).toMatchObject({
			'exception.type': 'LD_FLAG_MISSING',
			'exception.message': `sanitized-${message.length}`,
			'exception.cause': JSON.stringify([
				`sanitized-${cause.message.length}`,
				`sanitized-${nestedCause.length}`,
			]),
		})
		const stackTrace = exceptionEvent['exception.stacktrace'] as string
		expect(stackTrace).toBeTruthy()
		expect(
			stackTrace
				.split('\n')
				.every((frame) => /^ {4}at .+ \(.+:\d+:\d+\)$/.test(frame)),
		).toBe(true)

		const spanAttributes = setAttributes.mock.calls
			.map(([attributes]) => attributes)
			.find((attributes) => attributes.event !== undefined)
		expect(spanAttributes).toMatchObject({
			event: `sanitized-${`Failure:${message}`.length}`,
			type: 'custom',
			source: 'frontend',
			url: expect.any(String),
			lineNumber: expect.any(Number),
			columnNumber: expect.any(Number),
			owner: 'team-a',
		})
		expect(spanAttributes).not.toHaveProperty('exception.cause')

		const integrationPayload = integrationError.mock.calls[0][1]
		expect(integrationPayload).toMatchObject({
			event: `sanitized-${`Failure:${message}`.length}`,
			stackTrace: expect.any(Array),
			payload: JSON.stringify({ owner: 'team-a' }),
		})
		expect(integrationPayload).not.toHaveProperty('error')
		expect(sanitizeErrorMessage).toHaveBeenCalledWith(message, error)
		expect(sanitizeErrorMessage).toHaveBeenCalledWith(cause.message, cause)
		expect(sanitizeErrorMessage).toHaveBeenCalledWith(
			nestedCause,
			undefined,
		)
		expect(
			JSON.stringify({
				events: addEvent.mock.calls,
				attributes: setAttributes.mock.calls,
				integrationPayload,
			}),
		).not.toContain(message)
		expect(
			JSON.stringify({
				events: addEvent.mock.calls,
				attributes: setAttributes.mock.calls,
				integrationPayload,
			}),
		).not.toContain(cause.message)
		expect(
			JSON.stringify({
				events: addEvent.mock.calls,
				attributes: setAttributes.mock.calls,
				integrationPayload,
			}),
		).not.toContain(nestedCause)
	})

	it('preserves the ErrorBoundary prefix when sanitizing the event', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage: () => 'sanitized',
		})
		observe.recordError(
			new TypeError('flag acme-key missing'),
			undefined,
			undefined,
			undefined,
			'React.ErrorBoundary',
		)

		const spanAttributes = setAttributes.mock.calls
			.map(([attributes]) => attributes)
			.find((attributes) => attributes.event !== undefined)
		expect(spanAttributes.event).toBe('ErrorBoundary: sanitized')
	})

	it('unquotes JSON string events before sanitizing them', () => {
		const sanitizeErrorMessage = vi.fn(
			(message: string) => `sanitized:${message}`,
		)
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage,
		})
		const message = 'flag acme-key missing'
		const error = new Error(message)
		const errorMessage: ErrorMessage = {
			event: JSON.stringify(message),
			type: 'window.onerror',
			url: window.location.href,
			source: 'frontend',
			lineNumber: 0,
			columnNumber: 0,
			stackTrace: [],
			timestamp: new Date().toISOString(),
			error,
			id: 'test-error',
		}
		;(
			observe as unknown as {
				_recordErrorMessage: (errorMessage: ErrorMessage) => void
			}
		)._recordErrorMessage(errorMessage)

		const spanAttributes = setAttributes.mock.calls
			.map(([attributes]) => attributes)
			.find((attributes) => attributes.event !== undefined)
		expect(sanitizeErrorMessage).toHaveBeenNthCalledWith(1, message, error)
		expect(spanAttributes.event).toBe(`sanitized:${message}`)
	})

	it('preserves JSON-like custom error messages while sanitizing them', () => {
		const sanitizeErrorMessage = vi.fn(
			(message: string) => `sanitized:${message}`,
		)
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage,
		})
		const message = '"abc"'
		const error = new Error(message)
		const errorMessage: ErrorMessage = {
			event: message,
			type: 'custom',
			url: window.location.href,
			source: 'frontend',
			lineNumber: 0,
			columnNumber: 0,
			stackTrace: [],
			timestamp: new Date().toISOString(),
			error,
			id: 'test-error',
		}
		;(
			observe as unknown as {
				_recordErrorMessage: (errorMessage: ErrorMessage) => void
			}
		)._recordErrorMessage(errorMessage)

		const spanAttributes = setAttributes.mock.calls
			.map(([attributes]) => attributes)
			.find((attributes) => attributes.event !== undefined)
		expect(sanitizeErrorMessage).toHaveBeenNthCalledWith(1, message, error)
		expect(spanAttributes.event).toBe(`sanitized:${message}`)
	})

	it('passes non-string JSON and non-JSON events unchanged to the sanitizer', () => {
		const sanitizeErrorMessage = vi.fn(
			(message: string) => `sanitized:${message}`,
		)
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage,
		})
		const events = [
			JSON.stringify({ reason: 'x' }),
			'flag acme-key missing',
		]

		for (const event of events) {
			const error = new Error('original error')
			const errorMessage: ErrorMessage = {
				event,
				type: 'window.onerror',
				url: window.location.href,
				source: 'frontend',
				lineNumber: 0,
				columnNumber: 0,
				stackTrace: [],
				timestamp: new Date().toISOString(),
				error,
				id: 'test-error',
			}
			;(
				observe as unknown as {
					_recordErrorMessage: (errorMessage: ErrorMessage) => void
				}
			)._recordErrorMessage(errorMessage)

			expect(sanitizeErrorMessage).toHaveBeenCalledWith(event, error)
			const spanAttributes = setAttributes.mock.calls.at(-1)?.[0]
			expect(spanAttributes?.event).toBe(`sanitized:${event}`)
		}
	})

	it('leaves JSON-quoted events unchanged when no sanitizer is configured', () => {
		const observe = new ObserveSDK(baseOptions)
		const event = JSON.stringify('flag acme-key missing')
		const errorMessage: ErrorMessage = {
			event,
			type: 'window.onerror',
			url: window.location.href,
			source: 'frontend',
			lineNumber: 0,
			columnNumber: 0,
			stackTrace: [],
			timestamp: new Date().toISOString(),
			error: new Error('flag acme-key missing'),
			id: 'test-error',
		}
		;(
			observe as unknown as {
				_recordErrorMessage: (errorMessage: ErrorMessage) => void
			}
		)._recordErrorMessage(errorMessage)

		const spanAttributes = setAttributes.mock.calls
			.map(([attributes]) => attributes)
			.find((attributes) => attributes.event !== undefined)
		expect(spanAttributes.event).toBe(event)
	})

	it('sanitizes a payload cause when the error has no cause', () => {
		const sanitizeErrorMessage = vi.fn((message: string) =>
			message.replace('acme-key', 'safe-key'),
		)
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage,
		})
		const cause = 'cause-acme-key'
		const errorMessage: ErrorMessage = {
			event: 'outer error',
			type: 'custom',
			url: window.location.href,
			source: 'frontend',
			lineNumber: 0,
			columnNumber: 0,
			stackTrace: [],
			timestamp: new Date().toISOString(),
			error: new Error('outer error'),
			payload: JSON.stringify({
				'exception.cause': cause,
			}),
			id: 'test-error',
		}
		const integrationError = vi.fn()
		;(
			observe as unknown as {
				_integrations: Array<{ error: ReturnType<typeof vi.fn> }>
			}
		)._integrations.push({ error: integrationError })
		;(
			observe as unknown as {
				_recordErrorMessage: (errorMessage: ErrorMessage) => void
			}
		)._recordErrorMessage(errorMessage)

		const spanAttributes = setAttributes.mock.calls
			.map(([attributes]) => attributes)
			.find((attributes) => attributes.event !== undefined)
		const integrationPayload = integrationError.mock.calls[0][1]
		expect(spanAttributes['exception.cause']).toBe(
			JSON.stringify('cause-safe-key'),
		)
		expect(integrationPayload.payload).toBe(
			JSON.stringify({
				'exception.cause': JSON.stringify('cause-safe-key'),
			}),
		)
		expect(sanitizeErrorMessage).toHaveBeenCalledWith(cause, undefined)
		expect(
			JSON.stringify({
				events: addEvent.mock.calls,
				spanAttributes,
				integrationPayload,
			}),
		).not.toContain(cause)
	})

	it('sanitizes numeric-like payload causes as strings', () => {
		const sanitizeErrorMessage = vi.fn(
			(message: string) => `sanitized:${message}`,
		)
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage,
		})
		const cause = '123'
		const errorMessage: ErrorMessage = {
			event: 'outer error',
			type: 'custom',
			url: window.location.href,
			source: 'frontend',
			lineNumber: 0,
			columnNumber: 0,
			stackTrace: [],
			timestamp: new Date().toISOString(),
			error: new Error('outer error'),
			payload: JSON.stringify({
				'exception.cause': cause,
			}),
			id: 'test-error',
		}
		;(
			observe as unknown as {
				_recordErrorMessage: (errorMessage: ErrorMessage) => void
			}
		)._recordErrorMessage(errorMessage)

		const spanAttributes = setAttributes.mock.calls
			.map(([attributes]) => attributes)
			.find((attributes) => attributes.event !== undefined)
		expect(sanitizeErrorMessage).toHaveBeenCalledWith(cause, undefined)
		expect(spanAttributes['exception.cause']).toBe(
			JSON.stringify('sanitized:123'),
		)
	})

	it('preserves quotes in payload cause strings', () => {
		const sanitizeErrorMessage = vi.fn(
			(message: string) => `sanitized:${message}`,
		)
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage,
		})
		const cause = '"acme"'
		const errorMessage: ErrorMessage = {
			event: 'outer error',
			type: 'custom',
			url: window.location.href,
			source: 'frontend',
			lineNumber: 0,
			columnNumber: 0,
			stackTrace: [],
			timestamp: new Date().toISOString(),
			error: new Error('outer error'),
			payload: JSON.stringify({
				'exception.cause': cause,
			}),
			id: 'test-error',
		}
		;(
			observe as unknown as {
				_recordErrorMessage: (errorMessage: ErrorMessage) => void
			}
		)._recordErrorMessage(errorMessage)

		const spanAttributes = setAttributes.mock.calls
			.map(([attributes]) => attributes)
			.find((attributes) => attributes.event !== undefined)
		expect(sanitizeErrorMessage).toHaveBeenCalledWith(cause, undefined)
		expect(spanAttributes['exception.cause']).toBe(
			JSON.stringify('sanitized:"acme"'),
		)
	})

	it('drops a payload cause when the error has its own cause', () => {
		const sanitizeErrorMessage = vi.fn((message: string) =>
			message.replace('acme-key', 'safe-key'),
		)
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage,
		})
		const ownCause = new Error('own-cause-acme-key')
		const error = new Error('outer error')
		error.cause = ownCause
		const payloadCause = 'payload-cause-acme-key'
		const errorMessage: ErrorMessage = {
			event: 'outer error',
			type: 'custom',
			url: window.location.href,
			source: 'frontend',
			lineNumber: 0,
			columnNumber: 0,
			stackTrace: [],
			timestamp: new Date().toISOString(),
			error,
			payload: JSON.stringify({
				'exception.cause': payloadCause,
			}),
			id: 'test-error',
		}
		const integrationError = vi.fn()
		;(
			observe as unknown as {
				_integrations: Array<{ error: ReturnType<typeof vi.fn> }>
			}
		)._integrations.push({ error: integrationError })
		;(
			observe as unknown as {
				_recordErrorMessage: (errorMessage: ErrorMessage) => void
			}
		)._recordErrorMessage(errorMessage)

		const exceptionEvent = addEvent.mock.calls.find(
			([name]) => name === 'exception',
		)?.[1] as Record<string, unknown>
		const spanAttributes = setAttributes.mock.calls
			.map(([attributes]) => attributes)
			.find((attributes) => attributes.event !== undefined)
		const integrationPayload = integrationError.mock.calls[0][1]
		expect(exceptionEvent['exception.cause']).toBe(
			JSON.stringify('own-cause-safe-key'),
		)
		expect(spanAttributes).not.toHaveProperty('exception.cause')
		expect(JSON.parse(integrationPayload.payload)).not.toHaveProperty(
			'exception.cause',
		)
		expect(sanitizeErrorMessage).toHaveBeenCalledWith(
			ownCause.message,
			ownCause,
		)
		expect(sanitizeErrorMessage).not.toHaveBeenCalledWith(
			payloadCause,
			undefined,
		)
		expect(
			JSON.stringify({
				events: addEvent.mock.calls,
				spanAttributes,
				integrationPayload,
			}),
		).not.toContain(ownCause.message)
		expect(
			JSON.stringify({
				events: addEvent.mock.calls,
				spanAttributes,
				integrationPayload,
			}),
		).not.toContain(payloadCause)
	})

	it('sanitizes string exceptions as Errors', () => {
		const sanitizeErrorMessage = vi.fn(() => 'sanitized')
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage,
		})
		const message = 'flag acme-key missing'
		observe.recordError(message)

		const exceptionEvent = addEvent.mock.calls.find(
			([name]) => name === 'exception',
		)?.[1] as Record<string, unknown>
		expect(exceptionEvent['exception.type']).toBe('Error')
		expect(exceptionEvent['exception.message']).toBe('sanitized')
		expect(sanitizeErrorMessage).toHaveBeenCalledWith(
			message,
			expect.any(Error),
		)
		expect(JSON.stringify(addEvent.mock.calls)).not.toContain(message)
	})

	it('records the error type when the sanitizer throws for a missing message', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage: () => {
				throw new Error('sanitizer failed')
			},
		})

		expect(() => observe.recordError({ code: 'E1' })).not.toThrow()

		const exceptionEvent = addEvent.mock.calls.find(
			([name]) => name === 'exception',
		)?.[1] as Record<string, unknown>
		expect(exceptionEvent['exception.type']).toBe('E1')
		expect(exceptionEvent['exception.message']).toBe('E1')
	})

	it('sanitizes the exception message and omits an unavailable stacktrace', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			sanitizeErrorMessage: () => 'sanitized',
		})
		const errorMessage: ErrorMessage = {
			event: 'flag acme-key missing',
			type: 'custom',
			url: window.location.href,
			source: 'frontend',
			lineNumber: 0,
			columnNumber: 0,
			stackTrace: [],
			timestamp: new Date().toISOString(),
			error: new Error('flag acme-key missing'),
			id: 'test-error',
		}
		;(
			observe as unknown as {
				_recordErrorMessage: (errorMessage: ErrorMessage) => void
			}
		)._recordErrorMessage(errorMessage)

		const exceptionEvent = addEvent.mock.calls.find(
			([name]) => name === 'exception',
		)?.[1] as Record<string, unknown>
		expect(exceptionEvent['exception.type']).toBe('Error')
		expect(exceptionEvent).not.toHaveProperty('exception.stacktrace')
		expect(exceptionEvent['exception.message']).toBe('sanitized')
	})

	it('sanitizes console errors and their status message', () => {
		const sanitizeErrorMessage = vi.fn(() => 'sanitized')
		const observe = new ObserveSDK({
			...baseOptions,
			reportConsoleErrors: true,
			sanitizeErrorMessage,
		})
		const message = 'flag acme-key missing'
		observe.recordLog(message, 'error')

		const logEvent = addEvent.mock.calls.find(([name]) => name === 'log')
		expect(logEvent?.[1]).toMatchObject({
			'log.message': 'sanitized',
		})
		const exceptionEvents = addEvent.mock.calls.filter(
			([name]) => name === 'exception',
		)
		expect(exceptionEvents).toHaveLength(2)
		for (const [, attributes] of exceptionEvents) {
			expect(attributes).toMatchObject({ 'exception.type': 'Error' })
			expect(attributes['exception.message']).toBe('sanitized')
		}
		expect(setStatus).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'sanitized' }),
		)
		expect(sanitizeErrorMessage).toHaveBeenCalledWith(
			message,
			expect.any(Error),
		)
		expect(
			JSON.stringify({
				events: addEvent.mock.calls,
				attributes: setAttributes.mock.calls,
			}),
		).not.toContain(message)
	})

	it('preserves the Error type while sanitizing console errors', () => {
		const sanitizeErrorMessage = vi.fn(() => 'sanitized')
		const observe = new ObserveSDK({
			...baseOptions,
			reportConsoleErrors: true,
			sanitizeErrorMessage,
		})
		const error = new TypeError('secret')
		observe.recordLog(error, 'error')

		const exceptionEvents = addEvent.mock.calls.filter(
			([name]) => name === 'exception',
		)
		expect(exceptionEvents).toHaveLength(2)
		for (const [, attributes] of exceptionEvents) {
			expect(attributes).toMatchObject({
				'exception.type': 'TypeError',
				'exception.message': 'sanitized',
			})
		}
		expect(setStatus).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'sanitized' }),
		)
		expect(sanitizeErrorMessage).toHaveBeenCalledWith('secret', error)
		expect(JSON.stringify(addEvent.mock.calls)).not.toContain('secret')
	})

	it('leaves exception messages unchanged when no sanitizer is configured', () => {
		const observe = new ObserveSDK(baseOptions)
		const message = 'flag acme-key missing'
		const error = Object.assign(new Error(message), {
			cause: 'cause-acme-key',
		})
		observe.recordError(error)

		const exceptionEvent = addEvent.mock.calls.find(
			([name]) => name === 'exception',
		)?.[1] as Record<string, unknown>
		expect(exceptionEvent['exception.message']).toBe(message)
		expect(exceptionEvent['exception.stacktrace']).toBe(error.stack)

		const spanAttributes = setAttributes.mock.calls
			.map(([attributes]) => attributes)
			.find((attributes) => attributes.event !== undefined)
		expect(spanAttributes.event).toBe(message)
		expect(spanAttributes['exception.cause']).toBe(
			JSON.stringify('cause-acme-key'),
		)
	})

	it('turns on SDK-internal console diagnostics only when debug is set', () => {
		new ObserveSDK(baseOptions)
		expect(isSdkDebugLogging()).toBe(false)

		new ObserveSDK({ ...baseOptions, debug: true })
		expect(isSdkDebugLogging()).toBe(true)
	})
})
