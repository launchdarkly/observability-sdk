import { describe, expect, it, vi } from 'vitest'
import { sanitizeUrl } from '../listeners/network-listener/utils/network-sanitizer'
import { recordedUrl } from './recorded-url'

describe('recordedUrl', () => {
	it('passes the SDK-sanitized URL to the host callback', () => {
		const url = 'https://example.com/flags?sig=secret'
		const hostSanitizer = vi.fn((value: string) => value)

		expect(recordedUrl(url, hostSanitizer)).toBe(sanitizeUrl(url))
		expect(hostSanitizer).toHaveBeenCalledWith(sanitizeUrl(url))
		expect(hostSanitizer.mock.calls[0][0]).toContain('sig=REDACTED')
	})

	it('falls back to the page origin when the host callback throws', () => {
		const hostSanitizer = () => {
			throw new Error('sanitizer failed')
		}

		expect(recordedUrl('https://example.com/flags', hostSanitizer)).toBe(
			window.location.origin,
		)
	})

	it('preserves the provided URL when no host callback is set', () => {
		const url = 'https://example.com/flags?project=acme'

		expect(recordedUrl(url)).toBe(url)
	})
})
