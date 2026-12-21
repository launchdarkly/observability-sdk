import { describe, expect, it, vi } from 'vitest'

// A fresh bridge module (and its react-native mock) per test, so the cached lookup starts empty.
async function loadBridge() {
	vi.resetModules()
	const { TurboModuleRegistry } = await import('react-native')
	const bridge = await import('./bridge')
	return { ...bridge, get: vi.mocked(TurboModuleRegistry.get) }
}

describe('getNativeBridge', () => {
	it('looks the module up on first use, not at import', async () => {
		const { getNativeBridge, get } = await loadBridge()
		expect(get).not.toHaveBeenCalled()

		getNativeBridge()
		getNativeBridge()
		expect(get).toHaveBeenCalledTimes(1)
		expect(get).toHaveBeenCalledWith('LDObservabilityReactNative')
	})

	it('reports no native module when the registry throws', async () => {
		const { getNativeBridge, get } = await loadBridge()
		get.mockImplementation(() => {
			throw new Error('no TurboModules here')
		})
		expect(getNativeBridge()).toBeNull()
	})
})
