import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { generatedPositionFor, TraceMap } from '@jridgewell/trace-mapping'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.resolve(HERE, '../../dist')
const ENTRY_FILES = [
	'index.js',
	'record.js',
	'observe.js',
	'LDRecord.js',
	'LDObserve.js',
	'index.umd.js',
]
const INLINE_WORKER_SOURCEMAP =
	/\/\/# sourceMappingURL=[^\s"'`]*worker[^\s"'`]*\.map/g
const WORKER_WRAPPER_MARKER =
	'"(self.URL || self.webkitURL).revokeObjectURL(self.location.href);"'

async function currentBundleFiles() {
	const pending = [...ENTRY_FILES]
	const seen = new Set()
	while (pending.length) {
		const relative = pending.pop()
		if (seen.has(relative)) continue
		seen.add(relative)
		const file = path.join(DIST, relative)
		const code = await readFile(file, 'utf8')
		for (const match of code.matchAll(
			/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+\.js)["']/g,
		)) {
			const dependency = path.normalize(
				path.join(path.dirname(relative), match[1]),
			)
			assert.ok(
				!dependency.startsWith('..'),
				`bundle import escapes dist: ${dependency}`,
			)
			if (!seen.has(dependency)) pending.push(dependency)
		}
	}
	return [...seen]
}

test('built browser bundles omit unresolvable inline worker sourcemaps', async (t) => {
	if (!existsSync(DIST)) {
		t.skip('dist has not been built')
		return
	}

	const files = await currentBundleFiles()
	let verifiedSourceMaps = 0
	for (const relative of files) {
		const code = await readFile(path.join(DIST, relative), 'utf8')
		const inlineWorkerMaps = code.match(INLINE_WORKER_SOURCEMAP) ?? []
		assert.deepEqual(
			inlineWorkerMaps,
			[],
			`${relative}: inline worker sourceMappingURL must not be left for Angular to strip`,
		)
		assert.match(
			code,
			/\/\/# sourceMappingURL=/,
			`${relative}: the bundle's own sourceMappingURL must remain`,
		)

		const mapFile = path.join(DIST, `${relative}.map`)
		if (!existsSync(mapFile)) continue
		const map = JSON.parse(await readFile(mapFile, 'utf8'))
		const sourceIndex = map.sources?.findIndex(
			(source, index) =>
				map.sourcesContent?.[index]?.includes('var jsContent =') &&
				map.sourcesContent[index].includes(
					'image-bitmap-data-url-worker',
				),
		)
		if (sourceIndex === undefined || sourceIndex < 0) continue
		const sourceLines = map.sourcesContent[sourceIndex].split('\n')
		const sourceLine = sourceLines.findIndex(
			(line) =>
				line.includes('var blob =') &&
				line.includes('revokeObjectURL(self.location.href)'),
		)
		assert.ok(sourceLine >= 0, `${relative}: worker wrapper source found`)
		const generated = generatedPositionFor(new TraceMap(map), {
			source: map.sources[sourceIndex],
			line: sourceLine + 1,
			column: sourceLines[sourceLine].indexOf(WORKER_WRAPPER_MARKER),
		})
		const generatedLine = code.split('\n')[generated.line - 1]
		assert.equal(
			generatedLine?.slice(
				generated.column,
				generated.column + WORKER_WRAPPER_MARKER.length,
			),
			WORKER_WRAPPER_MARKER,
			`${relative}: sourcemap must follow source removed before bundling`,
		)
		verifiedSourceMaps++
	}
	assert.ok(
		verifiedSourceMaps > 0,
		'expected to validate at least one inline-worker source map',
	)
})
