import { describe, expect, it, vi } from 'vitest'

const recordOptions: unknown[] = []

vi.mock('@launchdarkly/observability', () => ({
	default: class {
		getHooks() {
			return []
		}
		register() {}
	},
	LDObserve: { setAttributes: vi.fn() },
}))

vi.mock('@launchdarkly/session-replay', () => ({
	default: class {
		constructor(options: unknown) {
			recordOptions.push(options)
		}
		getHooks() {
			return []
		}
	},
}))

vi.mock('../client/ObservabilityClient', () => ({
	ObservabilityClient: class {},
}))

import { Observability } from '../plugin/observability.web'
import { createStandaloneClient } from '../client/standalone.web'
import { DEFAULT_BACKEND_URL } from '../client/resolveOptions'
import { toWebRecordOptions, webBackendUrl } from './webRecordOptions'

describe('web session replay backend', () => {
	it('uploads to the given backend, or keeps the web SDK default', () => {
		expect(
			toWebRecordOptions({}, 'https://pub.example.com').backendUrl,
		).toBe('https://pub.example.com')
		expect(toWebRecordOptions({})).not.toHaveProperty('backendUrl')
	})

	it('is shared by the Observability plugin as soon as it is created', () => {
		new Observability({ backendUrl: 'https://pub.staging.example.com' })
		expect(webBackendUrl()).toBe('https://pub.staging.example.com')

		new Observability()
		expect(webBackendUrl()).toBe(DEFAULT_BACKEND_URL)
	})

	it('routes standalone session replay to the observability backend', async () => {
		recordOptions.length = 0
		await createStandaloneClient(
			'mob-key',
			{ backendUrl: 'https://pub.proxy.example.com' },
			{ isEnabled: true },
		)
		expect(recordOptions).toEqual([
			expect.objectContaining({
				backendUrl: 'https://pub.proxy.example.com',
			}),
		])
		expect(webBackendUrl()).toBe('https://pub.proxy.example.com')
	})
})
