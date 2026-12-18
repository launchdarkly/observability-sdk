import { useEffect, useRef } from 'react'
import { Platform, ScrollView, StyleSheet, View } from 'react-native'
import { LDObserve } from '@launchdarkly/observability-react-native'
import type { SpanScope } from '@launchdarkly/observability-react-native'
import { LDClick } from '@launchdarkly/session-replay-react-native'
import {
	context,
	propagation,
	SpanStatusCode,
	trace,
	type Span,
} from '@opentelemetry/api'

import {
	Btn,
	ExampleScreen,
	IS_WEB,
	OutputLog,
	SectionHeader,
	exampleStyles,
	useOutputLog,
} from './ui'

/**
 * Manual test screen that exercises every recipe from the React Native tracing guide
 * (sdk/@launchdarkly/observability-react-native/guides/tracing.md).
 *
 * Each button runs one recipe and logs the resulting trace/span IDs. `tracingOrigins` in
 * `app/observability*.ts` lists jsonplaceholder.typicode.com, so the backend-propagation recipes
 * (11, 12) inject `traceparent` / `baggage` headers. Recipes 13a/13b exercise
 * `LDObserve.getTracer()`.
 */

const short = (id?: string) => (id ? id.slice(0, 8) : 'n/a')
const traceOf = (span: Span) => short(span.spanContext().traceId)

export default function TracingScreen() {
	const { lines, log, run, clear } = useOutputLog()
	const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

	useEffect(
		() => () => {
			if (intervalRef.current) clearInterval(intervalRef.current)
		},
		[],
	)

	// -- 1. Root span --
	const rootSpan = () => {
		LDObserve.startActiveSpan(
			'app-cold-start',
			(span) => {
				span.setAttribute('launch_type', 'cold')
				span.setAttribute('device_os', Platform.OS)
				span.addEvent('splash_rendered')
				span.addEvent('home_screen_ready')
				log(`[1] root span "app-cold-start" trace=${traceOf(span)}`)
				span.end()
			},
			{ root: true },
		)
	}

	// -- 2. Nested spans --
	// `withSpan` ends each span and `scope.child` parents off the captured context, so the
	// hierarchy survives the `await`s.
	const nestedSpans = async () => {
		const count = await LDObserve.withSpan('LoadProducts', async (load) => {
			const items = await load.child(
				'FetchFromApi',
				async (fetchScope) => {
					const response = await fetch(
						'https://jsonplaceholder.typicode.com/posts',
					)
					fetchScope.span.setAttribute(
						'http.status_code',
						response.status,
					)
					const json = await response.text()
					return fetchScope.child('DeserializeJson', (parseScope) => {
						const result = JSON.parse(json) as unknown[]
						parseScope.span.setAttribute(
							'product_count',
							result.length,
						)
						return result
					})
				},
			)
			load.child('RenderUI', (renderScope) => {
				renderScope.span.setAttribute('product_count', items.length)
			})
			return items.length
		})
		log(`[2] LoadProducts > FetchFromApi > DeserializeJson (${count})`)
	}

	// -- 3. HTTP span with manual error handling --
	const httpWithErrorHandling = async () => {
		await LDObserve.startActiveSpan('FetchUserProfile', async (span) => {
			span.setAttribute('user.id', '1')
			span.setAttribute('http.method', 'GET')
			try {
				const url = 'https://jsonplaceholder.typicode.com/users/1'
				span.setAttribute('http.url', url)
				const response = await fetch(url)
				span.setAttribute('http.status_code', response.status)
				if (!response.ok) {
					span.setStatus({ code: SpanStatusCode.ERROR })
					span.setAttribute('error.type', `HTTP ${response.status}`)
					log(`[3] FetchUserProfile failed: HTTP ${response.status}`)
					return
				}
				await response.json()
				span.setStatus({ code: SpanStatusCode.OK })
				log(`[3] FetchUserProfile OK trace=${traceOf(span)}`)
			} catch (err) {
				span.recordException(err as Error)
				span.setStatus({ code: SpanStatusCode.ERROR })
				log(`[3] FetchUserProfile threw: ${(err as Error).message}`)
			} finally {
				span.end()
			}
		})
	}

	// -- 4. Auto fetch instrumentation under a custom parent --
	const autoInstrumentedChild = async () => {
		await LDObserve.withSpan('SyncOrders', async ({ span }) => {
			span.setAttribute('sync.direction', 'pull')
			// Started before the first await, so the fetch span auto-parents to SyncOrders.
			const response = await fetch(
				'https://jsonplaceholder.typicode.com/posts?_limit=5',
			)
			span.setAttribute('http.status_code', response.status)
			const orders = (await response.json()) as unknown[]
			span.setAttribute('order_count', orders.length)
			log(`[4] SyncOrders + auto HTTP child (${orders.length} orders)`)
		})
	}

	// -- 5. Record exception and mark span failed --
	const recordException = async () => {
		await LDObserve.startActiveSpan('ProcessPayment', async (span) => {
			span.setAttribute('order.id', 'order-42')
			span.setAttribute('payment.amount', 19.99)
			try {
				throw new Error('Payment gateway timeout')
			} catch (err) {
				const error = err as Error
				span.recordException(error)
				span.setStatus({ code: SpanStatusCode.ERROR })
				span.setAttribute('error.category', error.name)
				LDObserve.recordError(
					error,
					{ 'order.id': 'order-42' },
					{ span },
				)
				log(`[5] ProcessPayment recorded exception: ${error.message}`)
			} finally {
				span.end()
			}
		})
	}

	// -- 6. Correlated logs inside the active span --
	const correlatedLogs = async () => {
		await LDObserve.withSpan('ImportCatalog', async ({ span, active }) => {
			// In the synchronous window, so it correlates automatically.
			LDObserve.recordLog('Import started', 'info', { source: 'demo' })
			let imported = 0
			for (const _row of [1, 2, 3, 4, 5]) {
				await new Promise<void>((r) => setTimeout(r, 5))
				imported++
			}
			span.setAttribute('imported_count', imported)
			// The active context is gone after the awaits; `active()` re-establishes it.
			active(() =>
				LDObserve.recordLog('Import completed', 'info', {
					imported_count: imported,
				}),
			)
			log(`[6] ImportCatalog: 2 correlated logs, trace=${traceOf(span)}`)
		})
	}

	// -- 7. Re-establish context to correlate logs across async boundaries --
	const correlateAcrossAsync = () => {
		const span = LDObserve.startSpan('UploadReport')
		span.setAttribute('report.type', 'daily')
		const capturedContext = LDObserve.getContextFromSpan(span)
		const tid = traceOf(span)
		span.end()

		setTimeout(() => {
			context.with(capturedContext, () => {
				LDObserve.recordLog(
					'Upload processing on background tick',
					'info',
					{ phase: 'start' },
				)
				LDObserve.recordLog('Upload complete', 'info', { phase: 'end' })
			})
			log(`[7] Re-established context for logs, trace=${tid}`)
		}, 0)
	}

	// -- 8a. Child span where automatic propagation won't work --
	const detachedChildSpan = () => {
		LDObserve.withSpan('ScheduleSync', ({ span, ctx }) => {
			span.setAttribute('sync.mode', 'background')
			const tid = traceOf(span)

			// setTimeout drops the active context, so pass ScheduleSync's `ctx` as `parent`.
			setTimeout(async () => {
				await LDObserve.withSpan(
					'BackgroundSync',
					async ({ span: childSpan }) => {
						const response = await fetch(
							'https://jsonplaceholder.typicode.com/posts/1',
						)
						childSpan.setAttribute(
							'http.status_code',
							response.status,
						)
						childSpan.addEvent('sync.complete')
					},
					{ parent: ctx },
				)
				log(
					`[8a] BackgroundSync re-parented to ScheduleSync trace=${tid}`,
				)
			}, 0)
		})
	}

	// -- 8b. Bounded polling with re-parented tick spans --
	const startBoundedPolling = () => {
		if (intervalRef.current) {
			log('[8b] polling already running')
			return
		}
		const span = LDObserve.startSpan('StartPolling')
		const parentContext = LDObserve.getContextFromSpan(span)
		const tid = traceOf(span)
		span.end()

		let ticks = 0
		intervalRef.current = setInterval(() => {
			ticks++
			LDObserve.withSpan(
				'PollTick',
				({ span: pollSpan }) => {
					pollSpan.setAttribute('tick.time', new Date().toISOString())
					pollSpan.setAttribute('tick.number', ticks)
				},
				{ parent: parentContext },
			)
			log(`[8b] PollTick #${ticks} parent trace=${tid}`)
			if (ticks >= 3 && intervalRef.current) {
				clearInterval(intervalRef.current)
				intervalRef.current = null
			}
		}, 1000)
	}

	// -- 9. Sequential independent root spans --
	// Created inside an active parent on purpose: with `{ root: true }` each span must start a new
	// trace, which is asserted below.
	const independentRootSpans = () => {
		const events = [
			{ type: 'view', userId: 'u1' },
			{ type: 'click', userId: 'u2' },
			{ type: 'purchase', userId: 'u3' },
		]
		LDObserve.startActiveSpan('AnalyticsBatch', (parent) => {
			const parentTrace = parent.spanContext().traceId
			const childTraces: string[] = []
			for (const evt of events) {
				LDObserve.startActiveSpan(
					`Analytics:${evt.type}`,
					(span) => {
						span.setAttribute('event.type', evt.type)
						span.setAttribute(
							'event.timestamp',
							new Date().toISOString(),
						)
						span.setAttribute('event.user_id', evt.userId)
						span.setStatus({ code: SpanStatusCode.OK })
						childTraces.push(span.spanContext().traceId)
						span.end()
					},
					{ root: true },
				)
			}
			parent.end()

			const detachedFromParent = childTraces.every(
				(t) => t !== parentTrace,
			)
			const allUnique = new Set(childTraces).size === childTraces.length
			const verdict = detachedFromParent && allUnique ? 'PASS' : 'FAIL'
			log(
				`[9] ${verdict} independence: parent=${short(parentTrace)} ` +
					`children=[${childTraces.map(short).join(', ')}] ` +
					`(detachedFromParent=${detachedFromParent}, allUnique=${allUnique})`,
			)
		})
	}

	// -- 10. Span events as lightweight checkpoints --
	const spanEvents = async () => {
		await LDObserve.withSpan('DownloadAndCacheImage', async ({ span }) => {
			// reactnative.dev sends no CORS headers, so browsers can't read it.
			const imageUrl = IS_WEB
				? `${window.location.origin}/favicon.ico`
				: 'https://reactnative.dev/img/tiny_logo.png'
			span.setAttribute('image.url', imageUrl)
			span.addEvent('download.started')
			const response = await fetch(imageUrl)
			const blob = await response.blob()
			span.addEvent('download.completed')
			span.setAttribute('image.size_bytes', blob.size)
			span.addEvent('cache.write.started')
			span.addEvent('cache.write.completed', { bytes: blob.size })
			log(`[10] DownloadAndCacheImage: ${blob.size} bytes, 4 events`)
		})
	}

	// -- 11. Connecting traces to your backend --
	const backendDistributedTrace = async () => {
		await LDObserve.withSpan('Checkout', async ({ span }) => {
			span.setAttribute('cart.id', 'cart-7')
			// The host is a tracing origin, so traceparent is injected and a backend span would
			// join this trace.
			const response = await fetch(
				'https://jsonplaceholder.typicode.com/posts',
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ cartId: 'cart-7' }),
				},
			)
			span.setAttribute('http.status_code', response.status)
			log(
				`[11] Checkout POST (traceparent propagated) trace=${traceOf(span)}`,
			)
		})
	}

	// -- 11b. Continuing a trace from incoming headers --
	const incomingHeaders = () => {
		const headers = {
			'x-session-id': 'sess-abc',
			'x-request-id': 'req-123',
		}
		LDObserve.runWithHeaders('HandlePushPayload', headers, (span) => {
			span.setAttribute('payload.kind', 'promo')
			log(`[11b] runWithHeaders span, trace=${traceOf(span)}`)
		})
		const ctx = LDObserve.parseHeaders(headers)
		log(
			`[11b] parseHeaders -> session=${ctx.sessionId} req=${ctx.requestId}`,
		)
	}

	// -- 12. Propagating baggage --
	const baggage = async () => {
		const bag = propagation.createBaggage({
			'app.tenant_id': { value: 'acme' },
			'app.user_tier': { value: 'gold' },
		})
		await context.with(
			propagation.setBaggage(context.active(), bag),
			async () => {
				const tenant = propagation
					.getActiveBaggage()
					?.getEntry('app.tenant_id')?.value

				await LDObserve.startActiveSpan(
					'LoadDashboard',
					async (span) => {
						// Baggage is not copied onto spans automatically.
						propagation
							.getActiveBaggage()
							?.getAllEntries()
							.forEach(([key, entry]) =>
								span.setAttribute(key, entry.value),
							)

						// A request to a tracing origin also carries the baggage header.
						await fetch(
							'https://jsonplaceholder.typicode.com/posts/1',
						)
						log(
							`[12] baggage tenant=${tenant} copied onto LoadDashboard span`,
						)
						span.end()
					},
				)
			},
		)
	}

	// -- 13a. Standard OpenTelemetry API via getTracer() --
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
					`[13a] tracer.startActiveSpan Checkout trace=${traceOf(span)}`,
				)
			} catch (err) {
				span.recordException(err as Error)
				span.setStatus({ code: SpanStatusCode.ERROR })
				log(`[13a] Checkout threw: ${(err as Error).message}`)
			} finally {
				span.end()
			}
		})
	}

	// -- 13b. Async-safe nested spans via tracer.withSpan --
	const tracerWithSpanNested = async () => {
		const tracer = LDObserve.getTracer()
		const count = await tracer.withSpan(
			'LoadProducts',
			async (load: SpanScope) => {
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
				return items.length
			},
		)
		log(
			`[13b] tracer.withSpan LoadProducts > FetchFromApi > DeserializeJson / RenderUI (${count})`,
		)
	}

	// -- Utilities --
	const showSessionInfo = () => {
		const info = LDObserve.getSessionInfo()
		const active = trace.getActiveSpan()
		log(
			`[i] initialized=${LDObserve.isInitialized()} session=${JSON.stringify(
				info,
			)} activeSpan=${active ? 'yes' : 'none'}`,
		)
	}

	const flush = run('flush', async () => {
		await LDObserve.flush()
		log('[i] flushed telemetry')
	})

	return (
		<ExampleScreen>
			<ScrollView contentContainerStyle={styles.scroll}>
				{/*
				  Two ways to give a tap a stable analytics id (`event.id` on the `click` event):
				    - the built-in `nativeID` prop on a single element (most buttons).
				    - <LDClick id="..."> wraps an element or subtree (Distributed tracing).
				*/}
				<SectionHeader title="Spans" />
				<View style={exampleStyles.col}>
					<Btn
						nativeID="tracing.root-span"
						label="1 · Root span"
						onPress={run('1', rootSpan)}
					/>
					<Btn
						nativeID="tracing.nested-spans"
						label="2 · Nested spans"
						onPress={run('2', nestedSpans)}
					/>
					<Btn
						nativeID="tracing.http-error"
						label="3 · HTTP span + error handling"
						onPress={run('3', httpWithErrorHandling)}
					/>
					<Btn
						nativeID="tracing.auto-fetch"
						label="4 · Auto fetch child span"
						onPress={run('4', autoInstrumentedChild)}
					/>
					<Btn
						nativeID="tracing.independent-roots"
						label="9 · Independent root spans"
						onPress={run('9', independentRootSpans)}
					/>
					<Btn
						nativeID="tracing.span-events"
						label="10 · Span events (checkpoints)"
						onPress={run('10', spanEvents)}
					/>
				</View>

				<SectionHeader title="Errors & Logs" topSpacing />
				<View style={exampleStyles.col}>
					<Btn
						nativeID="tracing.record-exception"
						label="5 · Record exception + fail span"
						onPress={run('5', recordException)}
					/>
					<Btn
						nativeID="tracing.correlated-logs"
						label="6 · Correlated logs in span"
						onPress={run('6', correlatedLogs)}
					/>
				</View>

				<SectionHeader title="Context propagation" topSpacing />
				<View style={exampleStyles.col}>
					<Btn
						nativeID="tracing.correlate-async"
						label="7 · Correlate logs across async"
						onPress={run('7', correlateAcrossAsync)}
					/>
					<Btn
						nativeID="tracing.detached-child"
						label="8a · Detached child span"
						onPress={run('8a', detachedChildSpan)}
					/>
					<Btn
						nativeID="tracing.bounded-polling"
						label="8b · Bounded polling (3 ticks)"
						onPress={() => run('8b', startBoundedPolling)()}
					/>
				</View>

				<SectionHeader title="Distributed tracing" topSpacing />
				<View style={exampleStyles.col}>
					<LDClick id="tracing.backend-trace">
						<Btn
							label="11 · Backend trace (traceparent)"
							onPress={run('11', backendDistributedTrace)}
						/>
					</LDClick>
					<LDClick id="tracing.incoming-headers">
						<Btn
							label="11b · Incoming headers"
							onPress={run('11b', incomingHeaders)}
						/>
					</LDClick>
					<LDClick id="tracing.baggage">
						<Btn
							label="12 · Baggage"
							onPress={run('12', baggage)}
						/>
					</LDClick>
				</View>

				<SectionHeader
					title="OpenTelemetry Tracer (getTracer)"
					topSpacing
				/>
				<View style={exampleStyles.col}>
					<Btn
						nativeID="tracing.tracer-active"
						label="13a · tracer.startActiveSpan"
						onPress={run('13a', tracerStartActiveSpan)}
					/>
					<Btn
						nativeID="tracing.tracer-withspan"
						label="13b · tracer.withSpan (nested)"
						onPress={run('13b', tracerWithSpanNested)}
					/>
				</View>

				<SectionHeader title="Utilities" topSpacing />
				<View style={exampleStyles.row}>
					<Btn
						nativeID="tracing.session-info"
						label="Session info"
						onPress={run('info', showSessionInfo)}
					/>
					<Btn
						nativeID="tracing.flush"
						label="Flush"
						onPress={flush}
					/>
					<Btn
						nativeID="tracing.clear-log"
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

const styles = StyleSheet.create({
	scroll: {
		padding: 16,
		paddingBottom: 24,
	},
})
