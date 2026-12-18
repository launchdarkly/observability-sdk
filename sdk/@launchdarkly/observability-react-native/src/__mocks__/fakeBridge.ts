import { vi } from 'vitest'
import type { NativeBridge } from '../native/bridge'

export type FakeBridge = { [K in keyof NativeBridge]: ReturnType<typeof vi.fn> }

/** A native module double that records every call. */
export function createFakeBridge(
	startResult: object = {
		nativeVersion: '0.70.2',
		sessionId: 'native-session',
		alreadyStarted: false,
	},
): FakeBridge {
	return {
		start: vi.fn().mockResolvedValue(startResult),
		exportSpans: vi.fn(),
		recordLog: vi.fn(),
		recordMetric: vi.fn(),
		track: vi.fn(),
		identify: vi.fn(),
		trackScreenView: vi.fn(),
		trackClick: vi.fn(),
		startSessionReplay: vi.fn().mockResolvedValue(undefined),
		stopSessionReplay: vi.fn().mockResolvedValue(undefined),
		flush: vi.fn().mockResolvedValue(undefined),
		shutdown: vi.fn().mockResolvedValue(undefined),
		getSessionId: vi.fn(() => 'native-session'),
		getConstants: vi.fn(() => ({})),
	} as unknown as FakeBridge
}
