import { afterEach, describe, expect, it, vi } from 'vitest'
import { FirstLoadListeners } from './first-load-listeners'

afterEach(() => {
	vi.restoreAllMocks()
})

describe('FirstLoadListeners URL sanitization', () => {
	it('sanitizes resource timing names after request matching', () => {
		const hostSanitizer = (url: string) => {
			const parsed = new URL(url)
			return `${parsed.origin}${parsed.pathname}`
		}
		const listeners = new FirstLoadListeners({
			organizationID: '1',
			sessionSecureID: 'session',
			sanitizeUrl: hostSanitizer,
		})
		listeners.disableNetworkRecording = false
		listeners.lastNetworkRequestTimestamp = 0
		listeners.highlightEndpoints = []
		listeners.tracingOrigins = []
		listeners.enableRecordingNetworkContents = true
		listeners.disableRecordingWebSocketContents = false
		listeners.networkHeadersToRedact = []
		listeners.networkHeaderKeysToRecord = []
		listeners.xhrNetworkContents = []
		listeners.fetchNetworkContents = [
			{
				request: {
					sessionSecureID: 'session',
					id: 'request',
					url: 'https://api.example.com/flags?projectKey=acme',
					verb: 'GET',
					body: '{}',
				},
				response: { status: 200, body: '{}' },
				urlBlocked: false,
			},
		]
		listeners.requestResponseSanitizer = (pair) => ({
			...pair,
			request: {
				...pair.request,
				url: 'https://api.example.com/flags?environment=prod',
			},
		})
		listeners.webSocketNetworkContents = [
			{
				socketId: '1',
				initiatorType: 'websocket',
				type: 'open',
				name: 'wss://api.example.com/socket?environment=prod',
			},
		]
		listeners.webSocketEventContents = [
			{
				socketId: '1',
				type: 'sent',
				name: 'wss://api.example.com/socket?environment=prod',
				timeStamp: 1,
			},
		]

		const timing = {
			name: 'https://api.example.com/flags?projectKey=acme',
			initiatorType: 'fetch',
			startTime: 100,
			responseEnd: 120,
			fetchStart: 101,
			toJSON() {
				return {
					name: this.name,
					initiatorType: this.initiatorType,
					startTime: this.startTime,
					responseEnd: this.responseEnd,
					fetchStart: this.fetchStart,
				}
			},
		} as PerformanceResourceTiming
		vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
			timing,
		] as PerformanceEntryList)

		const resources = FirstLoadListeners.getRecordedNetworkResources(
			listeners,
			window.performance.timeOrigin,
		)

		expect((resources[0] as PerformanceResourceTiming).name).toBe(
			'https://api.example.com/flags',
		)
		expect(resources[1].name).toBe('wss://api.example.com/socket')
		expect(
			FirstLoadListeners.getRecordedWebSocketEvents(listeners)[0].name,
		).toBe('wss://api.example.com/socket')
		expect(JSON.stringify(resources)).not.toContain('projectKey=acme')
		expect(JSON.stringify(resources)).not.toContain('environment=prod')
		expect(
			JSON.parse(JSON.stringify(resources[0])).requestResponsePairs
				.request.url,
		).toBe('https://api.example.com/flags')
	})
})
