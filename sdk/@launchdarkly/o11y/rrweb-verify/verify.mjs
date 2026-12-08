#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import {
	mkdir,
	readFile,
	readdir,
	realpath,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import puppeteer from 'puppeteer-core'
import { SENTINELS } from './fixture.mjs'
import {
	assertControlSession,
	assertIframeBlockedSession,
	assertIframeDuplicatesSession,
	assertIframeReplay,
	assertReplay,
	assertStrictSession,
	assertStylesheetResyncSession,
} from './lib/assertions.mjs'
import { recordSession } from './lib/record.mjs'
import { replayEvents } from './lib/replay.mjs'
import { startVerifierServer } from './lib/server.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const O11Y_DIR = path.resolve(HERE, '..')
const REPO_ROOT = path.resolve(O11Y_DIR, '../../..')
const RRWEB_DIR = path.join(REPO_ROOT, 'rrweb')
const SDK_UMD_PATH = path.join(O11Y_DIR, 'dist/index.umd.js')
const SESSION_REPLAY_UMD_PATH = path.join(
	O11Y_DIR,
	'../session-replay/dist/index.umd.js',
)
const OBSERVABILITY_UMD_PATH = path.join(
	O11Y_DIR,
	'../observability/dist/index.umd.js',
)
const HIGHLIGHT_RUN_UMD_PATH = path.join(
	O11Y_DIR,
	'../../highlight-run/dist/index.umd.js',
)
const RRWEB_UMD_PATH = path.join(RRWEB_DIR, 'packages/rrweb/dist/rrweb.umd.cjs')
const BASELINE_PATH = path.join(
	HERE,
	'fixtures/baseline-strict-session.json.gz',
)
// Yarn runs workspace scripts with the package as cwd and may expose the
// caller's directory as INIT_CWD. Resolve user-supplied paths from whichever
// is available so `--replay` works from the repo root and package directory.
const INVOCATION_CWD = process.env.INIT_CWD || process.cwd()

function parseArgs(argv) {
	const args = {
		replay: [],
		artifactsDir: path.join(HERE, '.artifacts'),
		updateBaseline: false,
		skipBaseline: false,
		skipRecord: false,
		headful: false,
		allowDirty: false,
		allowPinMismatch: false,
		candidateFixes: process.env.RRWEB_VERIFY_CANDIDATE_FIXES === '1',
	}
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]
		if (arg === '--replay') {
			args.replay.push(path.resolve(INVOCATION_CWD, argv[++i]))
		} else if (arg === '--artifacts-dir') {
			args.artifactsDir = path.resolve(INVOCATION_CWD, argv[++i])
		} else if (arg === '--update-baseline') {
			args.updateBaseline = true
		} else if (arg === '--skip-baseline') {
			args.skipBaseline = true
		} else if (arg === '--skip-record') {
			args.skipRecord = true
		} else if (arg === '--headful') {
			args.headful = true
		} else if (arg === '--allow-dirty') {
			args.allowDirty = true
		} else if (arg === '--allow-pin-mismatch') {
			args.allowPinMismatch = true
		} else if (arg === '--candidate-fixes') {
			args.candidateFixes = true
		} else if (arg === '--help' || arg === '-h') {
			console.log(`Usage: node rrweb-verify/verify.mjs [options]

Options:
  --replay <file>          Replay a saved session (.json or .json.gz). Repeatable.
  --artifacts-dir <dir>    Where to write run.json, events and replay results.
  --update-baseline        Replace fixtures/baseline-strict-session.json.gz
                           with the strict session captured by this run.
  --skip-baseline          Do not replay the committed baseline fixture.
  --skip-record            Only replay the baseline and/or --replay sessions.
  --headful                Run Chromium with a visible window.
  --allow-dirty            Allow a dirty rrweb working tree (provenance is
                           then not an exact submodule SHA).
  --allow-pin-mismatch     Allow rrweb HEAD to differ from the superproject
                           gitlink (useful while preparing a pin bump).
  --candidate-fixes        Require the iframe fixes from the fork candidate:
                           selector- and class-blocked iframes must not
                           serialize their documents, and repeated full
                           snapshots must not duplicate iframe observers.
  -h, --help               Show this help.

Environment:
  RRWEB_VERIFY_CHROME      Chromium/Chrome executable to use.
  PUPPETEER_EXECUTABLE_PATH
                           Fallback Chromium/Chrome executable.
  RRWEB_VERIFY_CANDIDATE_FIXES=1
                           Same as --candidate-fixes.
`)
			process.exit(0)
		} else {
			throw new Error(`Unknown argument: ${arg}`)
		}
	}
	return args
}

function git(args, cwd = REPO_ROOT) {
	return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

async function readJson(file) {
	return JSON.parse(await readFile(file, 'utf8'))
}

async function getProvenance() {
	const superprojectPin = git(['ls-tree', 'HEAD', 'rrweb']).split(/\s+/)[2]
	const rrwebSha = git(['rev-parse', 'HEAD'], RRWEB_DIR)
	const rrwebTree = git(['rev-parse', 'HEAD^{tree}'], RRWEB_DIR)
	const rrwebDirty = git(['status', '--porcelain'], RRWEB_DIR)
	const sdkVersion = (await readJson(path.join(O11Y_DIR, 'package.json')))
		.version
	const rrwebVersion = (
		await readJson(path.join(RRWEB_DIR, 'packages/rrweb/package.json'))
	).version
	const rrwebWorkspace = await realpath(
		path.join(REPO_ROOT, 'node_modules/@highlight-run/rrweb'),
	)
	return {
		superprojectPin,
		rrwebSha,
		rrwebTree,
		rrwebDirty,
		sdkVersion,
		rrwebVersion,
		rrwebWorkspace,
		node: process.version,
		platform: `${process.platform}/${process.arch}`,
	}
}

async function newestMtime(dir) {
	let newest = 0
	let entries
	try {
		entries = await readdir(dir, { withFileTypes: true })
	} catch {
		return 0
	}
	for (const entry of entries) {
		const full = path.join(dir, entry.name)
		if (entry.isDirectory()) {
			newest = Math.max(newest, await newestMtime(full))
		} else if (/\.(ts|tsx|js|json|css)$/.test(entry.name)) {
			newest = Math.max(newest, (await stat(full)).mtimeMs)
		}
	}
	return newest
}

async function checkBuildArtifacts() {
	const artifacts = [
		['@launchdarkly/o11y UMD bundle', SDK_UMD_PATH],
		['@launchdarkly/session-replay UMD bundle', SESSION_REPLAY_UMD_PATH],
		['@launchdarkly/observability UMD bundle', OBSERVABILITY_UMD_PATH],
		['highlight.run UMD bundle', HIGHLIGHT_RUN_UMD_PATH],
		['rrweb UMD bundle', RRWEB_UMD_PATH],
	]
	for (const [label, file] of artifacts) {
		if (!existsSync(file)) {
			throw new Error(
				`${label} is missing at ${file}. Run \`yarn test:rrweb\` from the repository root so Turborepo builds it first.`,
			)
		}
	}
	// These are the browser artifacts that expose recording APIs. The
	// observability wrapper is Observe-only and tree-shakes the recorder.
	for (const [label, file] of artifacts.filter(([, file]) =>
		[
			SDK_UMD_PATH,
			SESSION_REPLAY_UMD_PATH,
			HIGHLIGHT_RUN_UMD_PATH,
		].includes(file),
	)) {
		const bundle = await readFile(file, 'utf8')
		for (const marker of [
			'highlight-block',
			'highlight-ignore',
			'rrweb/sequential-id@1',
		]) {
			assert.ok(
				bundle.includes(marker),
				`${label} does not contain the bundled rrweb marker ${marker}`,
			)
		}
	}
	const sources = [
		path.join(O11Y_DIR, 'src'),
		path.join(RRWEB_DIR, 'packages/rrweb/src'),
		path.join(RRWEB_DIR, 'packages/rrweb-snapshot/src'),
		path.join(RRWEB_DIR, 'packages/types/src'),
		path.join(RRWEB_DIR, 'packages/utils/src'),
		path.join(
			RRWEB_DIR,
			'packages/plugins/rrweb-plugin-sequential-id-record/src',
		),
	]
	const newestSource = Math.max(
		...(await Promise.all(sources.map((dir) => newestMtime(dir)))),
	)
	const oldestBuild = Math.min(
		...(await Promise.all(
			artifacts.map(([, file]) =>
				stat(file).then((info) => info.mtimeMs),
			),
		)),
	)
	return {
		newestSourceMtime: new Date(newestSource).toISOString(),
		oldestBuildMtime: new Date(oldestBuild).toISOString(),
		// Turborepo restores cached builds with their original mtimes, so
		// these are diagnostics only. The supported `yarn test:rrweb` entry
		// point builds through Turborepo first, which keys the build on the
		// submodule sources.
	}
}

async function findChrome() {
	const fromEnv =
		process.env.RRWEB_VERIFY_CHROME ?? process.env.PUPPETEER_EXECUTABLE_PATH
	if (fromEnv) {
		if (!existsSync(fromEnv)) {
			throw new Error(`Chrome executable does not exist: ${fromEnv}`)
		}
		return fromEnv
	}
	const candidates = [
		'/usr/bin/chromium',
		'/usr/bin/chromium-browser',
		'/usr/bin/google-chrome',
		'/usr/bin/google-chrome-stable',
	]
	for (const root of ['/opt/ms-playwright', '/opt/google/chrome']) {
		try {
			for (const entry of await readdir(root)) {
				candidates.push(
					path.join(root, entry, 'chrome-linux-arm64/chrome'),
					path.join(root, entry, 'chrome-linux/chrome'),
					path.join(root, entry, 'chrome'),
				)
			}
		} catch {
			// optional location
		}
	}
	for (const root of [
		path.join(os.homedir(), '.cache/puppeteer/chrome'),
		path.join(RRWEB_DIR, '.cache/puppeteer/chrome'),
	]) {
		try {
			for (const entry of await readdir(root)) {
				candidates.push(
					path.join(root, entry, 'chrome-linux-arm64/chrome'),
					path.join(root, entry, 'chrome-linux64/chrome'),
				)
			}
		} catch {
			// optional location
		}
	}
	return candidates.find((candidate) => existsSync(candidate))
}

async function readSession(file) {
	const buffer = await readFile(file)
	const text =
		file.endsWith('.gz') || file.endsWith('.gzip')
			? gunzipSync(buffer).toString('utf8')
			: buffer.toString('utf8')
	return JSON.parse(text)
}

function privacyReport(events) {
	const json = JSON.stringify(events)
	return {
		textSentinelCaptured: json.includes(SENTINELS.text),
		blockSentinelCaptured: json.includes(SENTINELS.block),
		inputSentinelCaptured: json.includes(SENTINELS.input),
		overrideCaptured: json.includes(SENTINELS.override),
	}
}

function summarize(events) {
	return {
		events: events.length,
		fullSnapshots: events.filter((event) => event.type === 2).length,
		incrementalSnapshots: events.filter((event) => event.type === 3).length,
		firstTimestamp: events[0]?.timestamp,
		lastTimestamp: events.at(-1)?.timestamp,
	}
}

async function main() {
	const args = parseArgs(process.argv.slice(2))
	await mkdir(args.artifactsDir, { recursive: true })
	await rm(path.join(args.artifactsDir, 'failure.json'), { force: true })
	const startedAt = new Date()
	const provenance = await getProvenance()
	const build = await checkBuildArtifacts()
	const results = {}
	const failures = []

	console.log(`rrweb verifier`)
	console.log(
		`  behavior mode: ${args.candidateFixes ? 'candidate fixes required' : 'current pin baseline (issues reported)'}`,
	)
	console.log(
		`  SDK: @launchdarkly/o11y ${provenance.sdkVersion}; recording artifacts: @launchdarkly/session-replay + highlight.run`,
	)
	console.log(
		`  rrweb: ${provenance.rrwebVersion} @ ${provenance.rrwebSha} (tree ${provenance.rrwebTree})`,
	)
	console.log(`  superproject pin: ${provenance.superprojectPin}`)
	console.log(`  artifacts: ${args.artifactsDir}`)

	if (
		provenance.rrwebWorkspace !== RRWEB_DIR &&
		!provenance.rrwebWorkspace.startsWith(RRWEB_DIR + path.sep)
	) {
		throw new Error(
			`@highlight-run/rrweb resolves to ${provenance.rrwebWorkspace}, not the submodule at ${RRWEB_DIR}`,
		)
	}
	if (provenance.rrwebDirty && !args.allowDirty) {
		throw new Error(
			`rrweb working tree is dirty, so the build cannot be tied to ${provenance.rrwebSha}:\n${provenance.rrwebDirty}\nCommit/stash it or pass --allow-dirty.`,
		)
	}
	if (provenance.superprojectPin !== provenance.rrwebSha) {
		const message = `rrweb HEAD (${provenance.rrwebSha}) does not match the superproject gitlink (${provenance.superprojectPin})`
		if (!args.allowPinMismatch) {
			throw new Error(
				`${message}. Commit the submodule pin or pass --allow-pin-mismatch.`,
			)
		}
		console.warn(`  WARNING: ${message}`)
	}
	const [sessionReplayUmd, highlightRunUmd, rrwebUmd] = await Promise.all([
		readFile(SESSION_REPLAY_UMD_PATH, 'utf8'),
		readFile(HIGHLIGHT_RUN_UMD_PATH, 'utf8'),
		readFile(RRWEB_UMD_PATH, 'utf8'),
	])
	const executablePath = await findChrome()
	if (!executablePath) {
		throw new Error(
			'No Chromium/Chrome executable found. Set RRWEB_VERIFY_CHROME to a Chromium or Chrome binary.',
		)
	}
	console.log(`  browser: ${executablePath}`)
	const browser = await puppeteer.launch({
		executablePath,
		headless: !args.headful,
		defaultViewport: null,
		args: [
			'--no-sandbox',
			'--disable-setuid-sandbox',
			'--disable-dev-shm-usage',
		],
	})
	const server = await startVerifierServer({ rrwebUmd })
	let strictEvents
	let strictValidationFailed = false

	try {
		if (!args.skipRecord) {
			for (const session of [
				{
					name: 'strict',
					mode: 'plugin',
					privacySetting: 'strict',
					sdkArtifact: '@launchdarkly/session-replay',
					sdkUmd: sessionReplayUmd,
					sdkGlobal: 'SessionReplay',
				},
				{
					name: 'control',
					mode: 'plugin',
					privacySetting: 'none',
					sdkArtifact: '@launchdarkly/session-replay',
					sdkUmd: sessionReplayUmd,
					sdkGlobal: 'SessionReplay',
				},
				{
					name: 'legacy',
					mode: 'legacy',
					privacySetting: 'strict',
					sdkArtifact: 'highlight.run',
					sdkUmd: highlightRunUmd,
					sdkGlobal: 'LD',
				},
				{
					name: 'iframe-blocked',
					mode: 'plugin',
					privacySetting: 'none',
					sdkArtifact: '@launchdarkly/session-replay',
					sdkUmd: sessionReplayUmd,
					sdkGlobal: 'SessionReplay',
					scenario: 'iframe-blocked',
					blockSelector: '#blocked-frame',
				},
				{
					name: 'iframe-blocked-class',
					mode: 'plugin',
					privacySetting: 'none',
					sdkArtifact: '@launchdarkly/session-replay',
					sdkUmd: sessionReplayUmd,
					sdkGlobal: 'SessionReplay',
					scenario: 'iframe-blocked-class',
					blockSelector: '#selector-does-not-match',
					blockClass: 'highlight-block',
				},
				{
					name: 'iframe-duplicates',
					mode: 'plugin',
					privacySetting: 'none',
					sdkArtifact: '@launchdarkly/session-replay',
					sdkUmd: sessionReplayUmd,
					sdkGlobal: 'SessionReplay',
					scenario: 'iframe-duplicates',
					blockSelector: '#blocked',
				},
				{
					name: 'stylesheet-resync-disabled',
					mode: 'plugin',
					privacySetting: 'none',
					sdkArtifact: '@launchdarkly/session-replay',
					sdkUmd: sessionReplayUmd,
					sdkGlobal: 'SessionReplay',
					scenario: 'stylesheet-resync-disabled',
					styleSheetResyncInterval: 0,
				},
				{
					name: 'stylesheet-resync',
					mode: 'plugin',
					privacySetting: 'none',
					sdkArtifact: '@launchdarkly/session-replay',
					sdkUmd: sessionReplayUmd,
					sdkGlobal: 'SessionReplay',
					scenario: 'stylesheet-resync',
					styleSheetResyncInterval: 50,
				},
			]) {
				const {
					name,
					mode,
					privacySetting,
					sdkArtifact,
					sdkGlobal,
					scenario = 'standard',
					blockSelector = '#blocked',
					blockClass = 'highlight-block',
					styleSheetResyncInterval = 100,
				} = session
				let captured
				try {
					captured = await recordSession({
						browser,
						server,
						sdkUmd: session.sdkUmd,
						sdkGlobal,
						privacySetting,
						mode,
						scenario,
						blockSelector,
						blockClass,
						styleSheetResyncInterval,
					})
				} catch (error) {
					const failure = {
						session: name,
						check: 'record',
						error: error?.message ?? String(error),
						stack: error?.stack,
					}
					failures.push(failure)
					results[name] = { status: 'failed', error: failure.error }
					console.error(`  FAIL ${name} (record): ${failure.error}`)
					continue
				}
				let replay
				const sessionFailures = []
				try {
					replay = await replayEvents({
						browser,
						rrwebUmd,
						events: captured.events,
					})
				} catch (error) {
					sessionFailures.push({
						check: 'replay',
						error: error?.message ?? String(error),
						stack: error?.stack,
					})
				}

				const behavior = {}
				const runAssertion = (check, fn) => {
					try {
						return fn()
					} catch (error) {
						sessionFailures.push({
							check,
							error: error?.message ?? String(error),
							stack: error?.stack,
						})
						return undefined
					}
				}

				if (name === 'strict' || name === 'legacy') {
					runAssertion('events', () =>
						assertStrictSession(captured.events),
					)
				} else if (name === 'control') {
					runAssertion('events', () =>
						assertControlSession(captured.events),
					)
				} else if (
					scenario === 'iframe-blocked' ||
					scenario === 'iframe-blocked-class'
				) {
					behavior.events = runAssertion(scenario, () =>
						assertIframeBlockedSession(
							captured.events,
							captured.scenarioState,
							{
								candidateFixes: args.candidateFixes,
								scenario,
							},
						),
					)
				} else if (scenario === 'iframe-duplicates') {
					behavior.events = runAssertion('iframe-duplicates', () =>
						assertIframeDuplicatesSession(
							captured.events,
							captured.scenarioState,
							{ candidateFixes: args.candidateFixes },
						),
					)
				} else if (scenario.startsWith('stylesheet-resync')) {
					behavior.events = runAssertion(scenario, () =>
						assertStylesheetResyncSession(
							captured.events,
							replay?.result,
							{
								expectResync: scenario === 'stylesheet-resync',
								scenario,
							},
						),
					)
				}

				if (replay) {
					if (scenario === 'standard') {
						runAssertion('replay', () =>
							assertReplay(
								replay.result,
								privacySetting === 'strict'
									? 'strict'
									: 'control',
							),
						)
					} else {
						behavior.replay = runAssertion('iframe-replay', () =>
							assertIframeReplay(replay.result, scenario, {
								candidateFixes: args.candidateFixes,
							}),
						)
					}
				}

				const baselineIssue =
					behavior.events?.baselineIssue === true ||
					behavior.replay?.baselineIssue === true
				const baselineIssueSummary =
					(scenario === 'iframe-blocked' ||
						scenario === 'iframe-blocked-class') &&
					baselineIssue
						? `blocked iframe serialized its child document (${behavior.events?.attachMutations ?? 0} attach mutation(s))`
						: scenario === 'iframe-duplicates' && baselineIssue
							? `first mutation=${behavior.events?.firstMutationEvents}, second mutation=${behavior.events?.secondMutationEvents} after ${behavior.events?.fullSnapshots} full snapshots`
							: ''
				const status = sessionFailures.length
					? 'failed'
					: baselineIssue
						? 'baseline-issue'
						: 'passed'
				results[name] = {
					status,
					sdkArtifact,
					scenario,
					behaviorMode: args.candidateFixes
						? 'candidate-fixes'
						: 'baseline',
					...summarize(captured.events),
					privacy: privacyReport(captured.events),
					payloads: captured.payloads.length,
					compressedBytes: captured.payloads.reduce(
						(sum, payload) => sum + (payload.compressedBytes ?? 0),
						0,
					),
					pageErrors: captured.pageErrors,
					consoleErrors: captured.consoleErrors,
					scenarioState: captured.scenarioState,
					behavior,
					baselineIssue,
					baselineIssueSummary,
					replay: replay?.result,
					replayConsoleErrors: replay?.consoleErrors,
				}
				await writeFile(
					path.join(args.artifactsDir, `${name}-events.json`),
					JSON.stringify(
						{
							metadata: {
								...provenance,
								privacySetting,
								mode,
								scenario,
								behaviorMode: args.candidateFixes
									? 'candidate-fixes'
									: 'baseline',
								sdkArtifact,
							},
							events: captured.events,
						},
						null,
						2,
					),
				)

				for (const failure of sessionFailures) {
					failures.push({ session: name, ...failure })
					console.error(
						`  FAIL ${name} (${failure.check}): ${failure.error}`,
					)
				}
				if (baselineIssue) {
					console.log(
						`  BASELINE ISSUE ${name}: ${baselineIssueSummary}`,
					)
				} else if (!sessionFailures.length) {
					console.log(
						`  PASS ${name}: ${captured.events.length} events, ${captured.payloads.length} payload(s)`,
					)
				}
				if (name === 'strict') {
					strictValidationFailed = sessionFailures.length > 0
					if (!sessionFailures.length) {
						strictEvents = captured.events
					}
				}
			}
		}

		if (args.updateBaseline) {
			assert.ok(
				strictEvents,
				strictValidationFailed
					? '--update-baseline refused: strict session failed validation'
					: '--update-baseline requires a strict recording',
			)
			await mkdir(path.dirname(BASELINE_PATH), { recursive: true })
			await writeFile(
				BASELINE_PATH,
				gzipSync(
					JSON.stringify({
						format: 1,
						createdBy: {
							sdkVersion: provenance.sdkVersion,
							rrwebSha: provenance.rrwebSha,
							rrwebVersion: provenance.rrwebVersion,
							date: startedAt.toISOString(),
						},
						privacySetting: 'strict',
						events: strictEvents,
					}),
				),
			)
			console.log(`  wrote baseline fixture ${BASELINE_PATH}`)
		}

		const savedSessions = []
		if (!args.skipBaseline && existsSync(BASELINE_PATH)) {
			savedSessions.push({ name: 'baseline', file: BASELINE_PATH })
		}
		for (const [index, file] of args.replay.entries()) {
			savedSessions.push({ name: `replay-${index + 1}`, file })
		}
		for (const { name, file } of savedSessions) {
			const saved = await readSession(file)
			const savedEvents = saved.events ?? saved
			const privacy =
				saved.privacySetting ??
				saved.metadata?.privacySetting ??
				'strict'
			if (privacy === 'strict') {
				assertStrictSession(savedEvents)
			} else if (privacy === 'none') {
				assertControlSession(savedEvents)
			} else {
				assertStrictSession(savedEvents)
			}
			const replay = await replayEvents({
				browser,
				rrwebUmd,
				events: savedEvents,
			})
			assertReplay(
				replay.result,
				privacy === 'none' ? 'control' : 'strict',
			)
			results[name] = {
				status: 'passed',
				file,
				savedBy: saved.createdBy,
				...summarize(savedEvents),
				replay: replay.result,
				replayConsoleErrors: replay.consoleErrors,
			}
			console.log(
				`  PASS ${name}: replayed ${savedEvents.length} events from ${path.relative(REPO_ROOT, file)}`,
			)
		}
	} finally {
		// Close the browser first so keep-alive recording/replay sockets do
		// not hold up server shutdown.
		try {
			await browser.close()
		} finally {
			await server.close()
		}
	}

	const summary = {
		status: failures.length ? 'failed' : 'passed',
		behaviorMode: args.candidateFixes ? 'candidate-fixes' : 'baseline',
		startedAt: startedAt.toISOString(),
		finishedAt: new Date().toISOString(),
		provenance,
		build,
		results,
		failures,
	}
	await writeFile(
		path.join(args.artifactsDir, 'run.json'),
		JSON.stringify(summary, null, 2),
	)
	const resultLabel = (result) =>
		result.status === 'failed'
			? 'FAIL'
			: result.status === 'baseline-issue'
				? 'BASELINE ISSUE'
				: 'PASS'
	const lines = [
		'# rrweb verifier run',
		'',
		`- Status: ${summary.status === 'passed' ? 'PASS' : 'FAIL'}`,
		`- Behavior mode: ${summary.behaviorMode}`,
		`- Started: ${summary.startedAt}`,
		`- SDK: @launchdarkly/o11y ${provenance.sdkVersion}`,
		`- rrweb: ${provenance.rrwebVersion} @ ${provenance.rrwebSha}`,
		`- Superproject pin: ${provenance.superprojectPin}`,
		'',
		'| Session | Events | Payloads | Result | Detail |',
		'| --- | ---: | ---: | --- | --- |',
	]
	for (const [name, result] of Object.entries(results)) {
		lines.push(
			`| ${name} | ${result.events ?? '-'} | ${result.payloads ?? 'saved'} | ${resultLabel(result)} | ${result.baselineIssueSummary ?? result.error ?? ''} |`,
		)
	}
	await writeFile(
		path.join(args.artifactsDir, 'summary.md'),
		lines.join('\n') + '\n',
	)
	if (failures.length) {
		const error = new Error(
			`${failures.length} verifier check(s) failed:\n${failures
				.map(
					(failure) =>
						`- ${failure.session} (${failure.check}): ${failure.error}`,
				)
				.join('\n')}`,
		)
		error.failures = failures
		throw error
	}
	console.log('rrweb verifier: PASS')
}

main().catch(async (error) => {
	console.error('rrweb verifier: FAIL')
	console.error(error?.stack ?? error)
	try {
		const args = parseArgs(process.argv.slice(2))
		await mkdir(args.artifactsDir, { recursive: true })
		await writeFile(
			path.join(args.artifactsDir, 'failure.json'),
			JSON.stringify(
				{
					status: 'failed',
					finishedAt: new Date().toISOString(),
					error: error?.message ?? String(error),
					stack: error?.stack,
					failures: error?.failures,
				},
				null,
				2,
			),
		)
	} catch {
		// Preserve the original failure.
	}
	process.exitCode = 1
})
