import {
	LDObserve,
	type ReactNativeOptions,
	type SessionReplayOptions,
} from '@launchdarkly/observability-react-native'

// @launchdarkly/react-native-client-sdk reads Platform.constants at import time, which
// react-native-web doesn't provide, so the web build starts observability without a flag client.
// Set EXPO_PUBLIC_LD_MOBILE_KEY in .env.local to send telemetry and replays to a real project.
const MOBILE_KEY = process.env.EXPO_PUBLIC_LD_MOBILE_KEY || 'mob-test-key-123'

const observabilityOptions: ReactNativeOptions = {
	serviceName: 'react-native-error-test-app',
	serviceVersion: '1.0.0',
	debug: true,
	// The Tracing and API tabs call this host; requests to it carry traceparent/baggage. The
	// browser SDK only instruments fetch/XHR, which injects those headers, with networkRecording.
	tracingOrigins: ['jsonplaceholder.typicode.com'],
	networkRecording: { enabled: true },
	resourceAttributes: {
		'test.environment': 'e2e',
		'test.app': 'react-native-error-testing',
	},
}

// Matches the session replay example app, which the Masking tab is ported from. On web,
// unmaskTestIDs is ignored (see the session replay README).
const replayOptions: SessionReplayOptions = {
	isEnabled: true,
	privacy: {
		maskTextInputs: true,
		maskLabels: false,
		maskImages: false,
		maskTestIDs: ['password', 'ssn'],
		unmaskTestIDs: ['safe'],
	},
}

let initialization: Promise<void> | undefined

export function initializeObservability(): Promise<void> {
	initialization ??= (async () => {
		console.log('🚀 Initializing LaunchDarkly Observability for web...')
		const started = await LDObserve.initStandalone(MOBILE_KEY, {
			observability: observabilityOptions,
			replay: replayOptions,
		})
		console.log(
			started
				? '✅ LaunchDarkly Observability initialized'
				: '⚠️ LaunchDarkly Observability was already initialized',
		)
		LDObserve.recordLog('Observability initialized', 'info', {
			platform: 'web',
			timestamp: new Date().toISOString(),
		})
	})()
	return initialization
}

export { LDObserve }

// No flag client on web; screens that need one check for it.
export const client = undefined

export const ErrorTestUtils = {
	triggerUnhandledException: () => {
		setTimeout(() => {
			throw new Error(
				'React Native Web: Unhandled exception from setTimeout',
			)
		}, 100)
	},

	triggerUnhandledRejection: () => {
		new Promise((_, reject) => {
			setTimeout(() => {
				reject(
					new Error('React Native Web: Unhandled promise rejection'),
				)
			}, 100)
		})
	},

	triggerConsoleError: () => {
		console.error('React Native Web: Console error', {
			errorCode: 'TEST_001',
			timestamp: new Date().toISOString(),
		})
	},

	triggerManualError: () => {
		LDObserve.recordError(
			new Error('React Native Web: Manual error report'),
			{
				'error.manual': true,
				'error.test_scenario': 'manual_reporting',
				component: 'ErrorTestUtils',
			},
		)
	},

	triggerNetworkError: async () => {
		try {
			await fetch('https://nonexistent-domain-12345.com/api/test')
		} catch (error) {
			console.log('Network error caught:', error)
		}
	},

	triggerReactError: () => {
		throw new Error('React Native Web: React component error')
	},

	triggerSamplingTest: () => {
		for (let i = 0; i < 5; i++) {
			setTimeout(() => {
				console.error(
					`React Native Web: Sampling test error ${i + 1}`,
					{
						iteration: i + 1,
					},
				)
			}, i * 500)
		}
	},
}

export default initializeObservability
