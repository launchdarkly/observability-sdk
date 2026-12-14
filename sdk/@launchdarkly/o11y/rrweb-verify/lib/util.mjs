import assert from 'node:assert/strict'

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function waitFor(
	fn,
	{ timeout = 15000, interval = 50, label = 'condition' } = {},
) {
	const start = Date.now()
	let lastError
	while (Date.now() - start < timeout) {
		try {
			if (await fn()) {
				return
			}
		} catch (error) {
			lastError = error
		}
		await sleep(interval)
	}
	const suffix = lastError ? ` (last error: ${lastError.message})` : ''
	throw new assert.AssertionError({
		message: `Timed out after ${timeout}ms waiting for ${label}${suffix}`,
	})
}

export function findSerializedNode(node, id) {
	if (!node || typeof node !== 'object') {
		return undefined
	}
	if (node.attributes?.id === id) {
		return node
	}
	for (const child of node.childNodes ?? []) {
		const found = findSerializedNode(child, id)
		if (found) {
			return found
		}
	}
	return undefined
}

export function flattenPayloadEvents(payloads) {
	return payloads.flatMap(({ payload }) => payload.events?.events ?? [])
}

export function sortAndDedupeEvents(events) {
	const bySid = new Map()
	const withoutSid = []
	for (const event of events) {
		if (Number.isInteger(event._sid)) {
			if (!bySid.has(event._sid)) {
				bySid.set(event._sid, event)
			}
		} else {
			withoutSid.push(event)
		}
	}
	return [
		...withoutSid,
		...[...bySid.values()].sort((a, b) => a._sid - b._sid),
	]
}

export function isIframeScenario(scenario) {
	return scenario.startsWith('iframe-')
}
