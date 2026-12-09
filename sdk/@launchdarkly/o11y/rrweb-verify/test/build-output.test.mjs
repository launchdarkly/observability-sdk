import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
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
const UNSAFE_INLINE_SOURCEMAP =
	/(\/\/# sourceMappingURL=[^\s"'`]+\.map)(["'`])/g
const INLINE_WORKER_SOURCEMAP =
	/\/\/# sourceMappingURL=[^\s"'`]*worker[^\s"'`]*\.map/g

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

test('built browser bundles keep inline worker sourceMappingURL terminators', async (t) => {
	if (!existsSync(DIST)) {
		t.skip('dist has not been built')
		return
	}

	const files = await currentBundleFiles()
	let inlineWorkerMaps = 0
	for (const relative of files) {
		const code = await readFile(path.join(DIST, relative), 'utf8')
		inlineWorkerMaps += code.match(INLINE_WORKER_SOURCEMAP)?.length ?? 0
		const unsafe = [...code.matchAll(UNSAFE_INLINE_SOURCEMAP)]
		assert.deepEqual(
			unsafe.map((match) => match[0]),
			[],
			`${relative}: inline sourceMappingURL must end its line before the string terminator`,
		)
	}
	assert.ok(
		inlineWorkerMaps > 0,
		'expected to inspect at least one inlined worker sourceMappingURL',
	)
})
