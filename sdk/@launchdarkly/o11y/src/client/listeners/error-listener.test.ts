import { afterEach, describe, expect, it, vi } from 'vitest'
import { sanitizeUrl } from './network-listener/utils/network-sanitizer'
import { ErrorListener } from './error-listener'

let stopListening: (() => void) | undefined

afterEach(() => {
	stopListening?.()
	stopListening = undefined
	vi.restoreAllMocks()
})

describe('ErrorListener URL sanitization', () => {
	it('sanitizes the recorded error URL', () => {
		const hostSanitizer = vi.fn(() => 'https://app.example.com/safe')
		const callback = vi.fn()
		stopListening = ErrorListener(callback, {
			enablePromisePatch: false,
			sanitizeUrl: hostSanitizer,
		})
		;(window.onerror as any)(
			new Error('recorded error'),
			'https://app.example.com/source.js?flagKey=private',
			1,
			1,
			new Error('recorded error'),
		)

		expect(callback).toHaveBeenCalledWith(
			expect.objectContaining({
				url: 'https://app.example.com/safe',
				source: 'https://app.example.com/safe',
			}),
		)
		expect(hostSanitizer).toHaveBeenCalledWith(
			sanitizeUrl(window.location.href),
		)
		expect(hostSanitizer).toHaveBeenCalledWith(
			sanitizeUrl('https://app.example.com/source.js?flagKey=private'),
		)
	})
})
