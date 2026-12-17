import { ScrollView, StyleSheet, View } from 'react-native'
import { LDObserve } from '@launchdarkly/observability-react-native'
import type { SpanScope } from '@launchdarkly/observability-react-native'
import { LDClick } from '@launchdarkly/session-replay-react-native'
import { context, SpanStatusCode, type Span } from '@opentelemetry/api'
import { client } from '@/app/observability'

import {
	Btn,
	ExampleScreen,
	IS_WEB,
	OutputLog,
	SectionHeader,
	WebNote,
	exampleStyles,
	useOutputLog,
} from './ui'

// The web build has no flag client (see app/observability.web.ts).
const ldClient = client as typeof client | undefined

const SERVICE_VERSION = '1.0.0'

// Browsers block cross-origin reads from sites without CORS headers, so web uses endpoints that
// send them.
const NESTED_FETCH_URLS = IS_WEB
	? [
			'https://jsonplaceholder.typicode.com/todos/1',
			'https://jsonplaceholder.typicode.com/users/1',
		]
	: ['https://www.google.com', 'https://www.android.com/']
const NETWORK_URL = IS_WEB
	? 'https://jsonplaceholder.typicode.com/comments/1'
	: 'https://launchdarkly.com/'

// Hermes/V8 truncate `error.stack` at Error.stackTraceLimit (often ~10 frames).
;(Error as ErrorConstructor & { stackTraceLimit?: number }).stackTraceLimit = 50

// Throws several frames deep so the recorded error carries a real, multi-frame stack.
function loadAppVersion(version: string): never {
	return parseVersionResponse(version)
}

function parseVersionResponse(version: string): never {
	return decodeVersionField(version)
}

function decodeVersionField(version: string): never {
	throw new Error(`Demo failure: crash while decoding app version ${version}`)
}

/**
 * Manual test screen that mirrors the iOS TestApp `MainMenuViewModel`, exercising the public
 * Observability + LaunchDarkly client APIs.
 *   - `LDObserve.track(...)` records a `track` span directly through the Observability API.
 *   - `ldClient.track(...)` goes through the LaunchDarkly client; the Observability plugin turns
 *     it into the same `track` span via its afterTrack hook. Native only.
 */
export default function ApiScreen() {
	const { lines, log, run, clear } = useOutputLog()

	const requireClient = () => {
		if (!ldClient) throw new Error('no LaunchDarkly client on web')
		return ldClient
	}

	// -- Errors --
	const recordError = () => {
		try {
			loadAppVersion(SERVICE_VERSION)
		} catch (err) {
			LDObserve.recordError(err as Error, {})
			log(`[error] recordError(${(err as Error).message})`)
		}
	}

	// -- Span + flag variation --
	const recordSpanAndVariation = () => {
		const span = LDObserve.startSpan('button-pressed')
		const value = requireClient().boolVariation('feature1', false)
		span.setAttribute('feature1', value)
		span.end()
		log(`[span] button-pressed + boolVariation(feature1)=${value}`)
	}

	// Exercises the afterEvaluation hook (a `feature_flag` exposure span). Tapping repeatedly
	// shows exposure deduplication.
	const evaluateFlag = () => {
		const value = requireClient().boolVariation('feature1', false)
		log(`[flag] boolVariation(feature1)=${value}`)
	}

	// -- Nested spans (counter + log + network inside) --
	// `withSpan` / `scope.child` keep the hierarchy across `await`s; the active OTel context is
	// only tracked synchronously.
	const triggerNestedSpans = async () => {
		await LDObserve.withSpan('NestedSpan', async (scope0) => {
			scope0.span.setAttribute('test-true', true)
			scope0.span.setAttribute('test-double', 3.14)
			await scope0.child('NestedSpan1', async (scope1) => {
				await scope1.child('NestedSpan2', async (scope2) => {
					LDObserve.recordCount({
						name: 'NestedCounter',
						value: 10.0,
					})
					LDObserve.recordLog('NestedLog', 'info', {})
					await fetchUrlsForNestedSpanDemo(scope2)
				})
			})
		})
		log(
			'[nested] NestedSpan > NestedSpan1 > NestedSpan2 (+ counter, log, http)',
		)
	}

	// Fetch spans only attach to the active span when `fetch` is invoked synchronously, so each
	// call is wrapped in `scope.active(...)`.
	const fetchUrlsForNestedSpanDemo = async (scope: SpanScope) => {
		try {
			for (const url of NESTED_FETCH_URLS) {
				await scope.active(() => fetch(url))
			}
		} catch {
			// ignore network errors in the demo
		}
	}

	// -- getTracer(): standard OpenTelemetry startActiveSpan --
	const tracerStartActiveSpan = async () => {
		const tracer = LDObserve.getTracer()
		await tracer.startActiveSpan('Checkout', async (span: Span) => {
			span.setAttribute('cart.id', 'cart-7')
			try {
				const response = await fetch(
					'https://jsonplaceholder.typicode.com/posts',
				)
				span.setAttribute('http.status_code', response.status)
				span.setStatus({ code: SpanStatusCode.OK })
				log(
					`[tracer] startActiveSpan Checkout status=${response.status}`,
				)
			} catch (err) {
				span.recordException(err as Error)
				span.setStatus({ code: SpanStatusCode.ERROR })
				log(`[tracer] Checkout threw: ${(err as Error).message}`)
			} finally {
				span.end()
			}
		})
	}

	// -- getTracer(): async-safe nested spans via tracer.withSpan --
	const tracerWithSpanNested = async () => {
		const tracer = LDObserve.getTracer()
		await tracer.withSpan('LoadProducts', async (load: SpanScope) => {
			const items = await load.child(
				'FetchFromApi',
				async (fetchScope: SpanScope) => {
					const response = await fetch(
						'https://jsonplaceholder.typicode.com/posts',
					)
					fetchScope.span.setAttribute(
						'http.status_code',
						response.status,
					)
					const json = await response.text()
					return fetchScope.child(
						'DeserializeJson',
						(parseScope: SpanScope) => {
							const result = JSON.parse(json) as unknown[]
							parseScope.span.setAttribute(
								'product_count',
								result.length,
							)
							return result
						},
					)
				},
			)
			load.child('RenderUI', (renderScope: SpanScope) => {
				renderScope.span.setAttribute('product_count', items.length)
			})
			log(
				`[tracer] withSpan LoadProducts > FetchFromApi > DeserializeJson / RenderUI (${items.length})`,
			)
		})
	}

	// -- Metrics --
	const recordMetric = () => {
		LDObserve.recordMetric({ name: 'test-gauge', value: 50.0 })
		log('[metric] gauge test-gauge=50')
	}

	const recordHistogramMetric = () => {
		LDObserve.recordHistogram({ name: 'test-histogram', value: 15.0 })
		log('[metric] histogram test-histogram=15')
	}

	const recordCounterMetric = () => {
		LDObserve.recordCount({ name: 'test-counter', value: 10.0 })
		log('[metric] counter test-counter=10')
	}

	const recordIncrementalMetric = () => {
		LDObserve.recordIncr({ name: 'test-incremental-counter', value: 12.0 })
		log('[metric] incr test-incremental-counter=12')
	}

	const recordUpDownCounterMetric = () => {
		LDObserve.recordUpDownCounter({
			name: 'test-up-down-counter',
			value: 25.0,
		})
		log('[metric] up/down test-up-down-counter=25')
	}

	// -- Logs --
	const recordLogWithContext = () => {
		const span = LDObserve.startSpan('log-context-demo', {
			attributes: { demo: 'log-with-context' },
		})
		const capturedContext = LDObserve.getContextFromSpan(span)
		span.end()

		// A detached task loses the active context; re-attach the captured one so the log stays
		// correlated to the span.
		setTimeout(() => {
			context.with(capturedContext, () => {
				LDObserve.recordLog('Log with span context', 'warn', {
					source: 'detached-queue-demo',
				})
			})
			log('[log] recordLog correlated to log-context-demo span')
		}, 0)
	}

	const recordLogs = () => {
		LDObserve.recordLog('logs-button-pressed', 'info', {
			'test-string': 'react-native',
			'test-true': true,
			'test-false': false,
			'test-integer': 42,
			'test-long': 9_000_000_000,
			'test-double': 3.14,
			// OTel attributes only allow primitives or homogeneous arrays of primitives.
			'test-array': [3.14],
			'test-nested': JSON.stringify({ array: [1] }),
		})
		log('[log] recordLog(logs-button-pressed) with mixed attributes')
	}

	// -- Track (via Observability API) --
	// Nested maps and arrays of objects are flattened to dotted keys (e.g. `products.0.price`).
	const trackViaLDObserve = () => {
		LDObserve.track('track-via-ld-observe', {
			'test-string': 'react-native',
			'test-true': true,
			'test-false': false,
			'test-integer': 42,
			// A 64-bit value beyond Int32 range (e.g. epoch nanoseconds).
			'test-long': 9_000_000_000_123,
			'test-double': 3.14,
			'test-map': { 'test-string': 'val' },
		})
		log('[track] LDObserve.track(track-via-ld-observe)')
	}

	const trackNestedViaLDObserve = () => {
		LDObserve.track('checkout-started', CHECKOUT_PAYLOAD)
		log('[track] LDObserve.track(checkout-started) nested payload')
	}

	const trackViaLDObserveWithMetric = () => {
		// The third argument is the numeric metric value used by experimentation.
		LDObserve.track('purchase-completed', { currency: 'USD' }, 72.0)
		log('[track] LDObserve.track(purchase-completed, value=72)')
	}

	// -- Track (via LaunchDarkly client) --
	const trackViaLDClient = () => {
		requireClient().track('track-via-ld-client', {
			'test-string': 'react-native',
			'test-true': true,
			'test-false': false,
			'test-integer': 42,
			'test-double': 3.14,
			'test-long-number': 9_000_000_000_123,
		})
		log('[track] ldClient.track(track-via-ld-client)')
	}

	const trackNested = () => {
		requireClient().track('checkout-started', CHECKOUT_PAYLOAD)
		log('[track] ldClient.track(checkout-started) nested payload')
	}

	// Both `track` spans should be children of `TrackParent`.
	const trackInsideSpan = () => {
		LDObserve.withSpan('TrackParent', () => {
			LDObserve.track('track-in-span', { source: 'ld-observe' })
			ldClient?.track('track-in-span-client', { source: 'ld-client' })
		})
		log(
			ldClient
				? '[track] TrackParent > track-in-span, track-in-span-client'
				: '[track] TrackParent > track-in-span (no LD client on web)',
		)
	}

	// -- Network --
	const performNetworkRequest = async () => {
		try {
			await fetch(NETWORK_URL)
			log(`[network] GET ${NETWORK_URL}`)
		} catch {
			log(`[network] GET ${NETWORK_URL} (failed, ignored)`)
		}
	}

	// -- Identify --
	const identifyUser = async () => {
		await requireClient().identify({
			kind: 'user',
			key: 'single-userkey',
			firstName: 'Bob',
			lastName: 'Bobberson',
		})
		log('[identify] user single-userkey')
	}

	const identifyAnonymous = async () => {
		await requireClient().identify({ kind: 'user', anonymous: true })
		log('[identify] anonymous user')
	}

	const identifyMulti = async () => {
		await requireClient().identify({
			kind: 'multi',
			user: {
				key: 'multi-username',
				name: 'multi-username',
				anonymous: false,
				customerNumber: '654321',
				firstName: 'Bob',
				lastName: 'Bobberson',
				email: 'multi@multi.com',
			},
			device: {
				key: 'iphone',
				name: 'iphone',
				anonymous: false,
				platform: 'ios',
				appVersion: '10.3.2.1',
			},
		})
		log('[identify] multi (user + device)')
	}

	// -- Crash --
	const crash = () => {
		// Thrown outside `run` so it surfaces as an unhandled error.
		setTimeout(() => {
			throw new Error('Forced crash from API demo')
		}, 0)
		log('[crash] scheduling unhandled error…')
	}

	const flush = run('flush', async () => {
		await LDObserve.flush()
		log('[i] flushed telemetry')
	})

	const noClient = !ldClient

	return (
		<ExampleScreen>
			<ScrollView contentContainerStyle={styles.scroll}>
				{/*
				  Two ways to give a tap a stable analytics id (`event.id` on the `click` event):
				    - <LDClick id="..."> wraps an element or subtree (Identify row).
				    - the built-in `nativeID` prop on a single element (every other button).
				*/}
				<SectionHeader title="Identify" />
				<WebNote>
					identify, flag evaluation and ldClient.track need the
					LaunchDarkly React Native client, which doesn't load on
					react-native-web.
				</WebNote>
				<View style={exampleStyles.row}>
					<LDClick id="api.identify.user">
						<Btn
							label="User"
							variant="identify"
							disabled={noClient}
							onPress={run('identify', identifyUser)}
						/>
					</LDClick>
					<LDClick id="api.identify.multi">
						<Btn
							label="Multi"
							variant="identify"
							disabled={noClient}
							onPress={run('identify-multi', identifyMulti)}
						/>
					</LDClick>
					<LDClick id="api.identify.anon">
						<Btn
							label="Anon"
							variant="identify"
							disabled={noClient}
							onPress={run('identify-anon', identifyAnonymous)}
						/>
					</LDClick>
				</View>

				<SectionHeader
					title="Track (via Observability API)"
					topSpacing
				/>
				<View style={exampleStyles.col}>
					<Btn
						nativeID="api.track-observe"
						label="Track via LDObserve"
						onPress={run('track-observe', trackViaLDObserve)}
					/>
					<Btn
						nativeID="api.track-observe-nested"
						label="Track nested via LDObserve"
						onPress={run(
							'track-observe-nested',
							trackNestedViaLDObserve,
						)}
					/>
					<Btn
						nativeID="api.track-observe-metric"
						label="Track via LDObserve + metric value"
						onPress={run(
							'track-observe-metric',
							trackViaLDObserveWithMetric,
						)}
					/>
				</View>

				<SectionHeader title="Track (via LD client)" topSpacing />
				<View style={exampleStyles.col}>
					<Btn
						nativeID="api.track-client"
						label="Track via LD client"
						disabled={noClient}
						onPress={run('track-client', trackViaLDClient)}
					/>
					<Btn
						nativeID="api.track-nested"
						label="Track nested"
						disabled={noClient}
						onPress={run('track-nested', trackNested)}
					/>
				</View>

				<SectionHeader title="Spans" topSpacing />
				<View style={exampleStyles.col}>
					<Btn
						nativeID="api.span-variation"
						label="Record span + variation"
						disabled={noClient}
						onPress={run('span+variation', recordSpanAndVariation)}
					/>
					<Btn
						nativeID="api.flag-eval"
						label="Flag Eval"
						disabled={noClient}
						onPress={run('flag-eval', evaluateFlag)}
					/>
					<Btn
						nativeID="api.nested-spans"
						label="Nested spans"
						onPress={run('nested', triggerNestedSpans)}
					/>
					<Btn
						nativeID="api.track-in-span"
						label="Track inside span"
						onPress={run('track-in-span', trackInsideSpan)}
					/>
				</View>

				<SectionHeader
					title="OpenTelemetry Tracer (getTracer)"
					topSpacing
				/>
				<View style={exampleStyles.col}>
					<Btn
						nativeID="api.tracer-active"
						label="Tracer · startActiveSpan"
						onPress={run('tracer-active', tracerStartActiveSpan)}
					/>
					<Btn
						nativeID="api.tracer-withspan"
						label="Tracer · withSpan (nested)"
						onPress={run('tracer-withSpan', tracerWithSpanNested)}
					/>
				</View>

				<SectionHeader title="Metrics" topSpacing />
				<View style={exampleStyles.col}>
					<Btn
						nativeID="api.metric-gauge"
						label="Gauge metric"
						onPress={run('gauge', recordMetric)}
					/>
					<Btn
						nativeID="api.metric-histogram"
						label="Histogram metric"
						onPress={run('histogram', recordHistogramMetric)}
					/>
					<Btn
						nativeID="api.metric-counter"
						label="Counter metric"
						onPress={run('counter', recordCounterMetric)}
					/>
					<Btn
						nativeID="api.metric-incr"
						label="Incremental counter"
						onPress={run('incr', recordIncrementalMetric)}
					/>
					<Btn
						nativeID="api.metric-updown"
						label="Up/Down counter"
						onPress={run('updown', recordUpDownCounterMetric)}
					/>
				</View>

				<SectionHeader title="Errors & Logs" topSpacing />
				<View style={exampleStyles.col}>
					<Btn
						nativeID="api.error"
						label="Record error"
						onPress={run('error', recordError)}
					/>
					<Btn
						nativeID="api.logs"
						label="Record logs"
						onPress={run('logs', recordLogs)}
					/>
					<Btn
						nativeID="api.log-context"
						label="Log with span context"
						onPress={run('log-context', recordLogWithContext)}
					/>
				</View>

				<SectionHeader title="Utilities" topSpacing />
				<View style={exampleStyles.row}>
					<Btn
						nativeID="api.network"
						label="Network request"
						onPress={run('network', performNetworkRequest)}
					/>
					<Btn nativeID="api.flush" label="Flush" onPress={flush} />
					<Btn
						nativeID="api.crash"
						label="Crash"
						onPress={run('crash', crash)}
						variant="danger"
					/>
					<Btn
						nativeID="api.clear-log"
						label="Clear log"
						onPress={clear}
						variant="danger"
					/>
				</View>
			</ScrollView>

			<OutputLog lines={lines} />
		</ExampleScreen>
	)
}

const CHECKOUT_PAYLOAD = {
	name: 'Checkout Started',
	order_id: 'ord_5521',
	value: 72.0,
	currency: 'USD',
	products: [
		{ product_id: 'SKU-1234', quantity: 2, price: 24.0 },
		{ product_id: 'SKU-9876', quantity: 1, price: 24.0 },
	],
}

const styles = StyleSheet.create({
	scroll: {
		padding: 16,
		paddingBottom: 24,
	},
})
