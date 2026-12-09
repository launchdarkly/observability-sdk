import { EventType, IncrementalSource } from '@highlight-run/rrweb-types'
import { IFRAME_SENTINELS, MUTATED_TEXT, SENTINELS } from '../fixture.mjs'
import {
	findSerializedNode,
	flattenPayloadEvents,
	sleep,
	sortAndDedupeEvents,
	waitFor,
} from './util.mjs'

function mutationEvents(events) {
	return events.filter(
		(event) =>
			event.type === EventType.IncrementalSnapshot &&
			event.data?.source === IncrementalSource.Mutation,
	)
}

function mutationEventsContaining(events, marker) {
	return mutationEvents(events).filter(
		(event) =>
			!event.data.isAttachIframe &&
			JSON.stringify(event.data).includes(marker),
	)
}

function fullSnapshotCount(events) {
	return events.filter((event) => event.type === EventType.FullSnapshot)
		.length
}

function hasMutationAdd(events, id) {
	return events.some(
		(event) =>
			event.type === EventType.IncrementalSnapshot &&
			event.data?.source === IncrementalSource.Mutation &&
			(event.data.adds ?? []).some(
				(add) => findSerializedNode(add.node, id) !== undefined,
			),
	)
}

function hasInput(events) {
	return events.some(
		(event) =>
			event.type === EventType.IncrementalSnapshot &&
			event.data?.source === IncrementalSource.Input,
	)
}

function hasStyleSheetRule(events) {
	return events.some(
		(event) =>
			event.type === EventType.IncrementalSnapshot &&
			event.data?.source === IncrementalSource.StyleSheetRule,
	)
}

async function readIframeState(page, selector) {
	return page.evaluate((frameSelector) => {
		const frame = document.querySelector(frameSelector)
		const doc = frame?.contentDocument
		return {
			present: !!frame,
			src: frame?.getAttribute('src') ?? null,
			childReadyState: doc?.readyState ?? null,
			childHasContent: !!doc?.querySelector('#inside'),
			childText: doc?.querySelector('#inside')?.textContent ?? '',
		}
	}, selector)
}

async function waitForIframe(page, selector) {
	await waitFor(
		async () => {
			const state = await readIframeState(page, selector)
			return state.present && state.childHasContent
		},
		{ timeout: 15000, label: `${selector} child document to load` },
	)
	return readIframeState(page, selector)
}

/**
 * Drives the real built SDK in Chromium. `plugin` is the production
 * `@launchdarkly/session-replay` path (Record plugin -> RecordSDK.start ->
 * rrweb record). `legacy` is the `H.init` path exposed by highlight.run.
 */
export async function recordSession(options) {
	const context = await options.browser.createBrowserContext()
	try {
		return await recordSessionInContext(context, options)
	} finally {
		// A failed session must not leave a live recorder posting into the
		// next session's capture callback or keeping sockets open.
		await context.close().catch(() => {})
	}
}

async function recordSessionInContext(
	context,
	{
		server,
		sdkUmd,
		sdkGlobal,
		privacySetting,
		mode = 'plugin',
		scenario = 'standard',
		blockSelector = '#blocked',
		blockClass = 'highlight-block',
		styleSheetResyncInterval = 100,
	},
) {
	const page = await context.newPage()
	const payloads = []
	const pageErrors = []
	const consoleErrors = []
	server.setCapture((payload) => payloads.push(payload))
	page.on('pageerror', (error) => pageErrors.push(String(error)))
	page.on('console', (message) => {
		if (message.type() === 'error') {
			consoleErrors.push(message.text())
		}
	})

	await page.setViewport({ width: 1024, height: 768, deviceScaleFactor: 1 })
	// The SDK intentionally does not record automation browsers. The
	// supported Cypress escape hatch lets this real-browser verifier exercise
	// the exact production code path.
	await page.evaluateOnNewDocument(() => {
		window.Cypress = {}
	})
	if (scenario.startsWith('stylesheet-resync')) {
		// Preserve native CSSOM methods so a synthetic "other script" can
		// displace the recorder's patch before a mid-sheet insertion.
		await page.evaluateOnNewDocument(() => {
			window.__rrwebVerifyNativeInsertRule =
				CSSStyleSheet.prototype.insertRule
			window.__rrwebVerifyNativeDeleteRule =
				CSSStyleSheet.prototype.deleteRule
		})
	}

	const iframeScenario = [
		'iframe-blocked',
		'iframe-blocked-class',
		'iframe-duplicates',
	].includes(scenario)
	const iframeRole =
		scenario === 'iframe-duplicates'
			? 'observed'
			: scenario.replace('iframe-', '')
	const pageUrl = iframeScenario
		? `${server.url}/iframe?role=${iframeRole}`
		: server.url
	await page.goto(pageUrl, { waitUntil: 'load' })
	await page.addScriptTag({ content: sdkUmd })
	await waitFor(
		() =>
			page.evaluate(
				({ mode, sdkGlobal }) => {
					const api = window[sdkGlobal]
					if (mode === 'plugin') {
						return (
							typeof (api?.Record ?? api?.default) === 'function'
						)
					}
					return typeof window.H?.init === 'function'
				},
				{ mode, sdkGlobal },
			),
		{ label: `${sdkGlobal} built SDK to load` },
	)

	await page.evaluate(
		({
			privacySetting,
			mode,
			sdkGlobal,
			blockSelector,
			blockClass,
			styleSheetResyncInterval,
		}) => {
			const api = window[sdkGlobal]
			const options = {
				backendUrl: window.location.origin,
				privacySetting,
				sendMode: 'local',
				inlineStylesheet: true,
				styleSheetResyncInterval,
				blockSelector,
				blockClass,
				ignoreClass: 'highlight-ignore',
				enableCanvasRecording: false,
			}
			if (mode === 'plugin') {
				const metadata = {
					sdkKey: 'rrweb-verify',
					clientSideId: 'rrweb-verify',
					sdk: { name: 'rrweb-verify', version: '1.0.0' },
					application: {
						id: 'rrweb-verify',
						version: '1.0.0',
					},
				}
				const RecordPlugin = api.Record ?? api.default
				if (typeof RecordPlugin !== 'function') {
					throw new Error(
						`${sdkGlobal} does not expose a Record plugin`,
					)
				}
				const record = new RecordPlugin(options)
				// The LaunchDarkly client calls getHooks() to initialize the
				// plugin, then register() to attach LD context.
				record.getHooks(metadata)
				record.register({}, metadata)
				window.__rrwebVerifyRecord = record
			} else {
				window.H.init('rrweb-verify', options)
			}
		},
		{
			privacySetting,
			mode,
			sdkGlobal,
			blockSelector,
			blockClass,
			styleSheetResyncInterval,
		},
	)

	await waitFor(
		() =>
			page.evaluate(
				({ mode, sdkGlobal }) => {
					if (mode === 'plugin') {
						return (
							window[sdkGlobal].LDRecord?.getRecordingState() ===
							'Recording'
						)
					}
					return window.H.getRecordingState() === 'Recording'
				},
				{ mode, sdkGlobal },
			),
		{ timeout: 20000, label: 'SDK recording to start' },
	)

	// Wait for the initial checkout/full snapshot to leave the SDK before
	// mutating the page. This keeps the mutation assertions unambiguous.
	await waitFor(
		() =>
			flattenPayloadEvents(payloads).some(
				(event) => event.type === EventType.FullSnapshot,
			),
		{ timeout: 20000, label: 'initial full snapshot upload' },
	)

	let scenarioState = {}
	if (scenario === 'iframe-blocked' || scenario === 'iframe-blocked-class') {
		// The child is really loaded, so a missing attach mutation cannot be
		// explained by a fixture that never finished loading.
		scenarioState = await waitForIframe(page, '#blocked-frame')
		await sleep(750)
	} else if (scenario === 'iframe-duplicates') {
		scenarioState = await waitForIframe(page, '#observed-frame')
		await page.evaluate((marker) => {
			const doc =
				document.querySelector('#observed-frame').contentDocument
			doc.querySelector('#inside').textContent = marker
		}, IFRAME_SENTINELS.firstMutation)
		await waitFor(
			() =>
				mutationEventsContaining(
					flattenPayloadEvents(payloads),
					IFRAME_SENTINELS.firstMutation,
				).length >= 1,
			{ label: 'first iframe mutation upload' },
		)

		for (let index = 0; index < 3; index++) {
			const previousSnapshots = fullSnapshotCount(
				flattenPayloadEvents(payloads),
			)
			await page.evaluate(() => {
				window.__rrwebVerifyRecord.record.takeFullSnapshot()
			})
			await waitFor(
				() =>
					fullSnapshotCount(flattenPayloadEvents(payloads)) >=
					previousSnapshots + 1,
				{ label: `full snapshot ${index + 1} after iframe mutation` },
			)
			await sleep(150)
		}

		await page.evaluate((marker) => {
			const doc =
				document.querySelector('#observed-frame').contentDocument
			const added = doc.createElement('div')
			added.id = 'after-snapshots'
			added.textContent = marker
			doc.body.appendChild(added)
		}, IFRAME_SENTINELS.secondMutation)
		await waitFor(
			() =>
				mutationEventsContaining(
					flattenPayloadEvents(payloads),
					IFRAME_SENTINELS.secondMutation,
				).length >= 1,
			{ label: 'second iframe mutation upload' },
		)
		// Duplicate observers emit the same real mutation more than once.
		// Wait long enough to collect every copy before stopping.
		await sleep(1000)
	} else if (scenario.startsWith('stylesheet-resync')) {
		await page.evaluate(() => {
			const style = document.createElement('style')
			style.id = 'resync-style'
			document.head.appendChild(style)
		})
		await sleep(250)
		await page.evaluate(() => {
			const sheet = document.getElementById('resync-style').sheet
			sheet.insertRule('.first { color: rgb(1, 1, 1); }', 0)
			sheet.insertRule('.second { color: rgb(2, 2, 2); }', 1)
			sheet.insertRule('.third { color: rgb(3, 3, 3); }', 2)
		})
		await sleep(250)
		await page.evaluate(() => {
			CSSStyleSheet.prototype.insertRule =
				window.__rrwebVerifyNativeInsertRule
			CSSStyleSheet.prototype.deleteRule =
				window.__rrwebVerifyNativeDeleteRule
			const sheet = document.getElementById('resync-style').sheet
			sheet.insertRule('.missed { color: rgb(4, 5, 6); }', 1)
		})
		if (styleSheetResyncInterval > 0) {
			await waitFor(
				() =>
					flattenPayloadEvents(payloads).some(
						(event) =>
							event.type === EventType.IncrementalSnapshot &&
							event.data?.source ===
								IncrementalSource.StyleSheetRule &&
							JSON.stringify(event.data).includes('.missed'),
					),
				{ timeout: 10000, label: 'stylesheet resync event upload' },
			)
		} else {
			// The opt-out still uses the CSSOM patch for ordinary insertRule
			// calls; only periodic resync is disabled. Wait for that upload,
			// then cover another SDK send interval so an erroneous .missed
			// resync would have reached the captured payload too.
			await waitFor(
				() =>
					flattenPayloadEvents(payloads).some(
						(event) =>
							event.type === EventType.IncrementalSnapshot &&
							event.data?.source ===
								IncrementalSource.StyleSheetRule &&
							JSON.stringify(event.data).includes('.first'),
					),
				{
					timeout: 10000,
					label: 'initial CSSOM rule upload with resync disabled',
				},
			)
			await sleep(2100)
		}
		await sleep(250)
		scenarioState = { styleSheetResyncInterval }
	} else {
		await page.type('#secret-input', SENTINELS.input, { delay: 0 })
		await page.evaluate((mutatedText) => {
			const target = document.getElementById('mutation-target')
			target.textContent = mutatedText
			target.setAttribute('data-mutation', 'applied')
			document.getElementById('remove-me').remove()
			const item = document.createElement('li')
			item.id = 'item-2'
			item.className = 'item'
			item.textContent = 'two'
			document.getElementById('list').appendChild(item)
			const sheet = document.getElementById('fixture-style').sheet
			sheet.insertRule(
				'#mutation-target { background-color: rgb(4, 5, 6); }',
				1,
			)
		}, MUTATED_TEXT)

		await waitFor(
			() => {
				const events = flattenPayloadEvents(payloads)
				return (
					hasMutationAdd(events, 'item-2') &&
					hasInput(events) &&
					hasStyleSheetRule(events)
				)
			},
			{ timeout: 20000, label: 'mutation, input and stylesheet uploads' },
		)

		// Let any already-queued mutation flush before stopping.
		await sleep(250)
	}

	await page.evaluate((mode) => {
		if (mode === 'plugin') {
			window.__rrwebVerifyRecord.record.stop(true)
		} else {
			window.H.stop()
		}
	}, mode)
	await sleep(250)

	const events = sortAndDedupeEvents(flattenPayloadEvents(payloads))
	return {
		events,
		payloads,
		pageErrors,
		consoleErrors,
		scenario,
		scenarioState,
	}
}
