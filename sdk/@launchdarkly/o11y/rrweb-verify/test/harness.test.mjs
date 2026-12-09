import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

import { EventType, IncrementalSource } from '@highlight-run/rrweb-types'
import { assertStylesheetResyncSession } from '../lib/assertions.mjs'
import { closeBrowserThenServer } from '../lib/lifecycle.mjs'
import { recordSession } from '../lib/record.mjs'
import { replayEvents } from '../lib/replay.mjs'
import { resolveSavedPrivacy, writeBaselineFixture } from '../lib/session.mjs'
import { isIframeScenario } from '../lib/util.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '../../../../..')

function throwingContext(error) {
	let closeCalls = 0
	return {
		closeCalls: () => closeCalls,
		newPage: async () => {
			throw error
		},
		close: async () => {
			closeCalls++
		},
	}
}

test('turbo rrweb tasks forward both Chrome path variables', async () => {
	const turbo = JSON.parse(
		await readFile(path.join(REPO_ROOT, 'turbo.json'), 'utf8'),
	)
	for (const task of [
		'test:rrweb',
		'test:rrweb:candidate',
		'@launchdarkly/o11y#test:rrweb',
		'@launchdarkly/o11y#test:rrweb:candidate',
	]) {
		assert.deepEqual(
			turbo.tasks[task].passThroughEnv,
			['RRWEB_VERIFY_CHROME', 'PUPPETEER_EXECUTABLE_PATH'],
			`${task} must pass browser path overrides through strict env`,
		)
	}
})

test('recordSession closes its browser context when recording fails', async () => {
	const context = throwingContext(new Error('recording exploded'))
	await assert.rejects(
		recordSession({
			browser: { createBrowserContext: async () => context },
			server: { setCapture() {} },
		}),
		/recording exploded/,
	)
	assert.equal(context.closeCalls(), 1)
})

test('replayEvents closes its browser context when replay fails', async () => {
	const context = throwingContext(new Error('replay exploded'))
	await assert.rejects(
		replayEvents({
			browser: { createBrowserContext: async () => context },
			rrwebUmd: '',
			events: [],
		}),
		/replay exploded/,
	)
	assert.equal(context.closeCalls(), 1)
})

test('shutdown closes the browser before the server, even on error', async () => {
	const calls = []
	await closeBrowserThenServer({
		browser: {
			close: async () => {
				calls.push('browser')
			},
		},
		server: {
			close: async () => {
				calls.push('server')
			},
		},
	})
	assert.deepEqual(calls, ['browser', 'server'])

	calls.length = 0
	await assert.rejects(
		closeBrowserThenServer({
			browser: {
				close: async () => {
					calls.push('browser')
					throw new Error('browser close failed')
				},
			},
			server: {
				close: async () => {
					calls.push('server')
				},
			},
		}),
		/browser close failed/,
	)
	assert.deepEqual(calls, ['browser', 'server'])
})

test('saved replay resolves nested privacy and preserves top-level override', () => {
	assert.equal(
		resolveSavedPrivacy({ metadata: { privacySetting: 'none' } }),
		'none',
	)
	assert.equal(
		resolveSavedPrivacy({
			privacySetting: 'none',
			metadata: { privacySetting: 'strict' },
		}),
		'none',
	)
	assert.equal(resolveSavedPrivacy({}), 'strict')
})

test('failed strict validation leaves the existing baseline bytes untouched', async () => {
	const original = await readFile(
		path.join(HERE, '../fixtures/baseline-strict-session.json.gz'),
	)
	const dir = await mkdtemp(path.join(tmpdir(), 'rrweb-baseline-'))
	const file = path.join(dir, 'baseline.json.gz')
	await writeFile(file, original)

	await assert.rejects(
		writeBaselineFixture({
			file,
			events: [{ type: EventType.FullSnapshot }],
			validationFailed: true,
			metadata: { format: 1 },
		}),
		/--update-baseline refused: strict session failed validation/,
	)
	assert.deepEqual(await readFile(file), original)
})

test('successful baseline update writes a strict gzip session', async () => {
	const dir = await mkdtemp(path.join(tmpdir(), 'rrweb-baseline-'))
	const file = path.join(dir, 'baseline.json.gz')
	const events = [{ type: EventType.FullSnapshot }]
	await writeBaselineFixture({
		file,
		events,
		validationFailed: false,
		metadata: { format: 1, createdBy: { sdkVersion: 'test' } },
	})
	const saved = JSON.parse(gunzipSync(await readFile(file)).toString())
	assert.deepEqual(saved.events, events)
	assert.equal(saved.privacySetting, 'strict')
	assert.deepEqual(saved.createdBy, { sdkVersion: 'test' })
})

test('stylesheet replay is not treated as an iframe scenario', () => {
	assert.equal(isIframeScenario('iframe-blocked'), true)
	assert.equal(isIframeScenario('iframe-duplicates'), true)
	assert.equal(isIframeScenario('stylesheet-resync'), false)
	assert.equal(isIframeScenario('stylesheet-resync-disabled'), false)
})

test('stylesheet resync assertions handle replay results explicitly', () => {
	assert.throws(
		() => assertStylesheetResyncSession([], undefined),
		/stylesheet-resync session: replay result unavailable/,
	)

	const result = assertStylesheetResyncSession(
		[
			{ type: EventType.FullSnapshot },
			{
				type: EventType.IncrementalSnapshot,
				data: {
					source: IncrementalSource.StyleSheetRule,
					adds: [{ rule: '.first { color: red; }' }],
				},
			},
		],
		{
			rules: [
				'.first { color: red; }',
				'.second { color: green; }',
				'.third { color: blue; }',
			],
		},
		{ expectResync: false, scenario: 'stylesheet-resync-disabled' },
	)
	assert.deepEqual(result.replayedRuleOrder, ['.first', '.second', '.third'])
})
