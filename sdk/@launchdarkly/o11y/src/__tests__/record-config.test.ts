import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { RecordSDK } from '../sdk/record'

const recordSpy = vi.fn((...args: any[]) => {
	return vi.fn()
})
vi.mock('@highlight-run/rrweb', () => ({
	addCustomEvent: vi.fn(),
	record: (...args: any[]) => recordSpy(...args),
}))

// Mock GraphQL generated SDK used inside RecordSDK.initializeSession
vi.mock('../client/graph/generated/operations', () => ({
	getSdk: () => ({
		initializeSession: vi.fn().mockResolvedValue({
			initializeSession: {
				secure_id: 'test-session',
				project_id: '1',
			},
		}),
	}),
}))

// Provide a minimal worker mock used by RecordSDK
vi.mock('../client/workers/highlight-client-worker?worker&inline', () => ({
	default: class MockWorker {
		onmessage: any
		postMessage() {}
	},
}))

describe('RecordSDK -> rrweb.record config wiring', () => {
	const originalWindow = global.window

	function clickPayloadFor(privacySetting: 'strict' | 'none') {
		const sdk = new RecordSDK({
			organizationID: '1',
			sessionSecureID: 'seed',
			privacySetting,
		})
		const addCustomEvent = vi.spyOn(sdk, 'addCustomEvent')
		const button = document.createElement('button')
		button.id = 'private-click-target'
		button.className = 'private-class'
		button.textContent = 'clicked text'
		document.body.append(button)

		let clickCall: unknown[] | undefined
		try {
			sdk._setupWindowListeners()
			button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
			clickCall = addCustomEvent.mock.calls.find(
				([eventName]) => eventName === 'Click',
			)
		} finally {
			sdk.stop()
			button.remove()
		}

		return clickCall?.[1] as
			| {
					clickTarget: string
					clickTextContent: string | null
					clickSelector: string | null
			  }
			| undefined
	}

	beforeEach(() => {
		vi.useFakeTimers()
		recordSpy.mockClear()
	})

	afterEach(() => {
		vi.useRealTimers()
		global.window = originalWindow
	})

	it('passes default ignore/block/mask options to rrweb.record', async () => {
		const sdk = new RecordSDK({
			organizationID: '1',
			sessionSecureID: 'seed',
		})

		await sdk.start()

		expect(recordSpy).toHaveBeenCalledTimes(1)
		const arg = (recordSpy.mock.calls as any[])[0][0]
		// Defaults
		expect(arg.ignoreClass).toBe('highlight-ignore')
		expect(arg.blockClass).toBe('highlight-block')
		expect(arg.ignoreSelector).toBeUndefined()
		expect(arg.blockSelector).toBeUndefined()
		expect(arg.maskTextClass).toBeUndefined()
		expect(arg.maskTextSelector).toBeUndefined()
	})

	it('respects overridden ignore/block/mask options', async () => {
		const sdk = new RecordSDK({
			organizationID: '1',
			sessionSecureID: 'seed',
			ignoreClass: 'custom-ignore',
			ignoreSelector: '.ignore-me',
			blockClass: 'custom-block',
			blockSelector: '.block-me',
			maskTextClass: 'mask-this',
			maskTextSelector: '.mask-me',
		})

		await sdk.start()

		expect(recordSpy).toHaveBeenCalledTimes(1)
		const arg = (recordSpy.mock.calls as any[])[0][0]
		expect(arg.ignoreClass).toBe('custom-ignore')
		expect(arg.ignoreSelector).toBe('.ignore-me')
		expect(arg.blockClass).toBe('custom-block')
		expect(arg.blockSelector).toBe('.block-me')
		expect(arg.maskTextClass).toBe('mask-this')
		expect(arg.maskTextSelector).toBe('.mask-me')
	})

	it('omits click text in strict privacy', () => {
		expect(clickPayloadFor('strict')?.clickTextContent).toBeNull()
	})

	it('records click text with none privacy', () => {
		expect(clickPayloadFor('none')?.clickTextContent).toBe('clicked text')
	})

	it('uses the lowercase tag name for click identifiers in strict privacy', () => {
		const payload = clickPayloadFor('strict')

		expect(payload?.clickTarget).toBe('button')
		expect(payload?.clickSelector).toBe('button')
	})

	it('preserves click identifiers with none privacy', () => {
		const payload = clickPayloadFor('none')

		expect(payload?.clickTarget).not.toBe('button')
		expect(payload?.clickSelector).toBe('#private-click-target')
	})
})
