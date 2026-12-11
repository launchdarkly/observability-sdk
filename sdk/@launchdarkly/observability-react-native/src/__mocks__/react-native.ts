import { type Mock, vi } from 'vitest'

export const Platform = {
	OS: 'ios' as const,
	select: (config: any) => config.ios || config.default,
}

export const AppState: {
	currentState: string
	addEventListener: Mock
	removeEventListener: Mock
} = {
	currentState: 'active',
	addEventListener: vi.fn(),
	removeEventListener: vi.fn(),
}

export const NativeModules = {}

export const TurboModuleRegistry: { get: Mock; getEnforcing: Mock } = {
	get: vi.fn(() => null),
	getEnforcing: vi.fn(() => {
		throw new Error('TurboModuleRegistry.getEnforcing is not mocked')
	}),
}

export const PixelRatio = {
	get: () => 1,
}

export const DeviceEventEmitter: {
	addListener: Mock
	removeListener: Mock
} = {
	addListener: vi.fn(),
	removeListener: vi.fn(),
}

export const NativeEventEmitter: Mock = vi.fn().mockImplementation(() => ({
	addListener: vi.fn(),
	removeListener: vi.fn(),
}))

export default {
	Platform,
	AppState,
	NativeModules,
	TurboModuleRegistry,
	PixelRatio,
	DeviceEventEmitter,
	NativeEventEmitter,
} as const

// Mock global ErrorUtils (React Native global)
;(globalThis as any).ErrorUtils = {
	getGlobalHandler: vi.fn(() => undefined),
	setGlobalHandler: vi.fn(),
}
