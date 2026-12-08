/**
 * Replays captured events with the rrweb Replayer built from the same
 * submodule SHA. `pause(totalTime)` applies every event synchronously, which
 * makes the resulting DOM independent of wall-clock playback timing.
 */
export async function replayEvents({ browser, rrwebUmd, events }) {
	const context = await browser.createBrowserContext()
	const page = await context.newPage()
	const consoleErrors = []
	page.on('console', (message) => {
		if (message.type() === 'error') {
			consoleErrors.push(message.text())
		}
	})
	await page.goto('about:blank')
	await page.evaluate(rrwebUmd)

	const result = await page.evaluate((events) => {
		const { Replayer } = window.rrweb
		const replayer = new Replayer(events, { mouseTail: false })
		const meta = replayer.getMetaData()
		replayer.pause(meta.totalTime)

		const doc = replayer.iframe.contentDocument
		const win = replayer.iframe.contentWindow
		if (!doc || !win) {
			throw new Error('Replayer iframe document is unavailable')
		}
		const text = (selector) =>
			doc.querySelector(selector)?.textContent ?? ''
		const rules = []
		for (const sheet of Array.from(doc.styleSheets)) {
			try {
				for (const rule of Array.from(sheet.cssRules)) {
					rules.push(rule.cssText)
				}
			} catch {
				// Ignore stylesheets the browser will not let us inspect.
			}
		}
		const target = doc.querySelector('#mutation-target')
		return {
			titleText: text('#title'),
			overrideText: text('#overridden'),
			secretText: text('#secret-text'),
			inputValue: doc.querySelector('#secret-input')?.value ?? '',
			bodyText: doc.body?.textContent ?? '',
			hasSecretText: !!doc.querySelector('#secret-text'),
			hasSecretInput: !!doc.querySelector('#secret-input'),
			hasMutationTarget: !!target,
			mutationAttr: target?.getAttribute('data-mutation') ?? null,
			itemIds: Array.from(doc.querySelectorAll('#list > li')).map(
				(node) => node.id,
			),
			hasRemoveMe: !!doc.querySelector('#remove-me'),
			hasBlocked: !!doc.querySelector('#blocked'),
			backgroundColor: target
				? win.getComputedStyle(target).backgroundColor
				: '',
			rules,
		}
	}, events)

	await context.close()
	return { result, consoleErrors }
}
