import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeBridge, type FakeBridge } from '../__mocks__/fakeBridge'
import { _setNativeBridgeForTesting } from '../native/bridge'
import { nativeObservability } from '../native/NativeObservability'

vi.mock('./ObservabilityClient', () => ({
	ObservabilityClient: class {},
}))

import { createStandaloneClient } from './standalone'

let bridge: FakeBridge

beforeEach(() => {
	bridge = createFakeBridge()
	_setNativeBridgeForTesting(bridge as any)
	nativeObservability._resetForTesting()
})

afterEach(() => {
	_setNativeBridgeForTesting(undefined)
	nativeObservability._resetForTesting()
})

describe('createStandaloneClient', () => {
	it('starts native replay with the LDMask / LDUnmask testIDs', async () => {
		await createStandaloneClient(
			'mob-key',
			{},
			{ privacy: { maskTestIDs: ['password'] } },
		)
		nativeObservability.setMobileKey('mob-key')
		await nativeObservability.start()

		expect(bridge.start).toHaveBeenCalledWith(
			'mob-key',
			expect.any(String),
			expect.anything(),
			expect.objectContaining({
				privacy: expect.objectContaining({
					maskTestIDs: ['__LD_INTERNAL_MASK__', 'password'],
					unmaskTestIDs: ['__LD_INTERNAL_UNMASK__'],
				}),
			}),
		)
	})
})
