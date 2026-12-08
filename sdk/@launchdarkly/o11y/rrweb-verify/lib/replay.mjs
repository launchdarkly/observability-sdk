/**
 * Replays captured events with the rrweb Replayer built from the same
 * submodule SHA. Pausing one millisecond past totalTime applies the final
 * event synchronously. This is needed for final stylesheet-resync events,
 * whose replay is otherwise skipped exactly at totalTime.
 */
export async function replayEvents({ browser, rrwebUmd, events }) {
	const context = await browser.createBrowserContext()
	try {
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
			replayer.pause(meta.totalTime + 1)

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
			const frames = Array.from(doc.querySelectorAll('iframe')).map(
				(frame) => {
					let childDoc
					try {
						childDoc = frame.contentDocument
					} catch {
						// A cross-origin frame is not inspectable.
					}
					return {
						id: frame.id,
						src: frame.getAttribute('src'),
						childBodyText: childDoc?.body?.textContent ?? '',
						insideText:
							childDoc?.querySelector('#inside')?.textContent ??
							'',
						afterSnapshots:
							childDoc?.querySelectorAll('#after-snapshots')
								.length,
					}
				},
			)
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
				frames,
				backgroundColor: target
					? win.getComputedStyle(target).backgroundColor
					: '',
				rules,
			}
		}, events)

		return { result, consoleErrors }
	} finally {
		await context.close().catch(() => {})
	}
}
