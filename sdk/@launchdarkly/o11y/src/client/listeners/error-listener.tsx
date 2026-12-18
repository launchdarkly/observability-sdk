import type { StackFrame } from 'error-stack-parser'
import stringify from 'json-stringify-safe'
import { ErrorMessage } from '../types/shared-types'
import { parseError } from '../utils/errors'
import randomUuidV4 from '../utils/randomUuidV4'
import type { SanitizeUrlFn } from '../types/types'
import {
	recordedSource,
	recordedStackTrace,
	recordedUrl,
} from '../utils/recorded-url'

interface HighlightPromise<T> extends Promise<T> {
	promiseCreationError: Error
	getStack(): Error | undefined
}

function handleError(
	callback: (e: ErrorMessage) => void,
	event: any,
	source: string | undefined,
	error?: Error,
	sanitizeUrl?: SanitizeUrlFn,
) {
	let e: Error = error ?? event
	let res = parseError(e)
	let payload: Object = {}
	if (event instanceof Error) {
		const cause = event.cause
		event = event.message
		if (cause) {
			payload = { 'exception.cause': cause }
		}
	}
	const framesToUse = removeHighlightFrameIfExists(res)
	callback({
		error: e,
		event: stringify(event),
		type: 'window.onerror',
		url: recordedUrl(window.location.href, sanitizeUrl),
		source: recordedSource(source, sanitizeUrl) ?? '',
		lineNumber: framesToUse[0]?.lineNumber ? framesToUse[0]?.lineNumber : 0,
		columnNumber: framesToUse[0]?.columnNumber
			? framesToUse[0]?.columnNumber
			: 0,
		stackTrace: recordedStackTrace(framesToUse, sanitizeUrl),
		timestamp: new Date().toISOString(),
		payload: payload ? stringify(payload) : undefined,
		id: randomUuidV4(),
	})
}

export const ErrorListener = (
	callback: (e: ErrorMessage) => void,
	{
		enablePromisePatch,
		sanitizeUrl,
	}: { enablePromisePatch: boolean; sanitizeUrl?: SanitizeUrlFn },
) => {
	if (typeof window === 'undefined') return () => {}

	const initialOnError = window.onerror
	window.onerror = (
		event: any,
		source: string | undefined,
		_lineno: number | undefined,
		_colno: number | undefined,
		error: Error | undefined,
	): void => {
		handleError(callback, event, source, error, sanitizeUrl)
	}

	const initialOnUnhandledRejection = window.onunhandledrejection
	window.onunhandledrejection = (event: PromiseRejectionEvent) => {
		if (event.reason) {
			const hPromise = event.promise as HighlightPromise<any>
			if (hPromise.getStack) {
				handleError(
					callback,
					event.reason,
					event.type,
					hPromise.getStack(),
					sanitizeUrl,
				)
			} else {
				handleError(
					callback,
					event.reason,
					event.type,
					undefined,
					sanitizeUrl,
				)
			}
		}
	}

	const initialPromise = window.Promise
	const highlightPromise = class Promise<T> extends initialPromise<T> {
		private readonly promiseCreationError: Error

		constructor(
			executor: (
				resolve: (value: T | PromiseLike<T>) => void,
				reject: (reason?: Error) => void,
			) => void,
		) {
			super(executor)
			this.promiseCreationError = new Error()
		}

		getStack() {
			return this.promiseCreationError
		}

		static shouldPatch() {
			// @ts-ignore
			const zoneUndefined = typeof window.Zone === 'undefined'
			return enablePromisePatch && zoneUndefined
		}
	}
	if (highlightPromise.shouldPatch()) {
		window.Promise = highlightPromise
	}
	return () => {
		window.Promise = initialPromise
		window.onunhandledrejection = initialOnUnhandledRejection
		window.onerror = initialOnError
	}
}

const removeHighlightFrameIfExists = (frames: StackFrame[]): StackFrame[] => {
	if (frames.length === 0) {
		return frames
	}

	const firstFrame = frames[0]
	if (
		firstFrame.fileName?.includes('highlight.run') ||
		firstFrame.fileName?.includes('highlight.io') ||
		firstFrame.functionName === 'new highlightPromise'
	) {
		return frames.slice(1)
	}
	return frames
}
