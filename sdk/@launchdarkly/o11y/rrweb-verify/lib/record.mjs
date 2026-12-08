import { EventType, IncrementalSource } from '@highlight-run/rrweb-types'
import { MUTATED_TEXT, SENTINELS } from '../fixture.mjs'
import {
	findSerializedNode,
	flattenPayloadEvents,
	sleep,
	sortAndDedupeEvents,
	waitFor,
} from './util.mjs'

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

/**
 * Drives the real built SDK in Chromium. `plugin` is the production
 * `@launchdarkly/session-replay` path (Record plugin -> RecordSDK.start ->
 * rrweb record). `legacy` is the `H.init` path exposed by highlight.run.
 */
export async function recordSession({
	browser,
	server,
	sdkUmd,
	sdkGlobal,
	privacySetting,
	mode = 'plugin',
}) {
	const context = await browser.createBrowserContext()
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
	await page.goto(server.url, { waitUntil: 'load' })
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
		({ privacySetting, mode, sdkGlobal }) => {
			const api = window[sdkGlobal]
			const options = {
				backendUrl: window.location.origin,
				privacySetting,
				sendMode: 'local',
				inlineStylesheet: true,
				styleSheetResyncInterval: 100,
				blockSelector: '#blocked',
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
		{ privacySetting, mode, sdkGlobal },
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
	await page.evaluate((mode) => {
		if (mode === 'plugin') {
			window.__rrwebVerifyRecord.record.stop(true)
		} else {
			window.H.stop()
		}
	}, mode)
	await sleep(250)

	const events = sortAndDedupeEvents(flattenPayloadEvents(payloads))
	await context.close()
	return { events, payloads, pageErrors, consoleErrors }
}
