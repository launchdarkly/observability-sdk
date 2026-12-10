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

	it('redacts console error levels case-insensitively', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			redactErrorMessages: true,
		})
		;(
			observe as unknown as {
				_recordLog: (message: string, level: ConsoleMethods) => void
			}
		)._recordLog('secret key', 'Error' as ConsoleMethods)

		const logEvent = addEvent.mock.calls.find(([name]) => name === 'log')
		expect(logEvent?.[1][otel.ATTR_LOG_MESSAGE]).toBe('Error')
	})

	it('records only the exception type and parsed frames when enabled', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			redactErrorMessages: true,
		})
		const message = 'flag acme-key missing'
		const error = Object.assign(new Error(message), {
			code: 'LD_FLAG_MISSING',
			cause: 'cause-acme-key',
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
		})
		expect(exceptionEvent).not.toHaveProperty('exception.message')
		expect(exceptionEvent).not.toHaveProperty('exception.cause')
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
			event: 'LD_FLAG_MISSING',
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
			event: 'LD_FLAG_MISSING',
			stackTrace: expect.any(Array),
			payload: JSON.stringify({ owner: 'team-a' }),
		})
		expect(integrationPayload).not.toHaveProperty('error')
		expect(
			JSON.stringify({
				events: addEvent.mock.calls,
				attributes: setAttributes.mock.calls,
				integrationPayload,
			}),
		).not.toContain(message)
	})

	it('preserves the ErrorBoundary prefix when minimizing the event', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			redactErrorMessages: true,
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
		expect(spanAttributes.event).toBe('ErrorBoundary: TypeError')
	})

	it('turns string exceptions into Error types when minimizing', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			redactErrorMessages: true,
		})
		const message = 'flag acme-key missing'
		observe.recordError(message)

		const exceptionEvent = addEvent.mock.calls.find(
			([name]) => name === 'exception',
		)?.[1] as Record<string, unknown>
		expect(exceptionEvent['exception.type']).toBe('Error')
		expect(exceptionEvent).not.toHaveProperty('exception.message')
		expect(JSON.stringify(addEvent.mock.calls)).not.toContain(message)
	})

	it('handles error records without a message when minimizing', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			redactErrorMessages: true,
		})

		expect(() => observe.recordError({ code: 'E1' })).not.toThrow()

		const exceptionEvent = addEvent.mock.calls.find(
			([name]) => name === 'exception',
		)?.[1] as Record<string, unknown>
		expect(exceptionEvent['exception.type']).toBe('E1')
		expect(exceptionEvent).not.toHaveProperty('exception.message')
	})

	it('omits the stacktrace when no parsed frames are available', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			redactErrorMessages: true,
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
		expect(exceptionEvent).not.toHaveProperty('exception.message')
	})

	it('minimizes console errors and their status message', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			reportConsoleErrors: true,
			redactErrorMessages: true,
		})
		const message = 'flag acme-key missing'
		observe.recordLog(message, 'error')

		const logEvent = addEvent.mock.calls.find(([name]) => name === 'log')
		expect(logEvent?.[1]).toMatchObject({
			'log.message': 'Error',
		})
		const exceptionEvents = addEvent.mock.calls.filter(
			([name]) => name === 'exception',
		)
		expect(exceptionEvents).toHaveLength(2)
		for (const [, attributes] of exceptionEvents) {
			expect(attributes).toMatchObject({ 'exception.type': 'Error' })
			expect(attributes).not.toHaveProperty('exception.message')
		}
		expect(setStatus).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'Error' }),
		)
		expect(
			JSON.stringify({
				events: addEvent.mock.calls,
				attributes: setAttributes.mock.calls,
			}),
		).not.toContain(message)
	})

	it('preserves the Error type when minimizing console errors', () => {
		const observe = new ObserveSDK({
			...baseOptions,
			reportConsoleErrors: true,
			redactErrorMessages: true,
		})
		observe.recordLog(new TypeError('secret'), 'error')

		const exceptionEvents = addEvent.mock.calls.filter(
			([name]) => name === 'exception',
		)
		expect(exceptionEvents).toHaveLength(2)
		for (const [, attributes] of exceptionEvents) {
			expect(attributes).toMatchObject({ 'exception.type': 'TypeError' })
			expect(attributes).not.toHaveProperty('exception.message')
		}
		expect(setStatus).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'TypeError' }),
		)
		expect(JSON.stringify(addEvent.mock.calls)).not.toContain('secret')
	})

	it('leaves exception messages unchanged when minimization is disabled', () => {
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
