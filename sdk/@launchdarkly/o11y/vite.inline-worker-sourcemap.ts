import MagicString from 'magic-string'
import type { Plugin } from 'vite'

// An inline worker is a JavaScript string, not a separate file the browser can
// resolve a relative source map from. Its sourceMappingURL comment is also
// hazardous: Angular's production transform removes sourceMappingURL lines
// with a multiline regex, and can remove the worker string's closing quote
// when the two share a physical line. Minifiers may emit that string with
// escaped newlines.
//
// Strip the comment during transform, before the parent bundle and its
// sourcemap are generated. Editing the final chunk in generateBundle would
// leave the already-sealed bundle map describing the longer pre-strip code and
// desynchronize later columns. For prebuilt modules (such as the rrweb bundle
// consumed by this package) return an adjusted sourcemap as well.
const WORKER_MODULE = /[?&](?:worker|sharedworker)(?:&|$)/
const INLINE_WORKER_SOURCEMAP =
	/\/\/# sourceMappingURL=[^\s"'`]+\.map(?:(?:\\n|\r?\n)(?=["'`])|(?=["'`]))/g

export function stripInlineWorkerSourceMapComments(code: string): string {
	return code.replace(INLINE_WORKER_SOURCEMAP, '')
}

function stripInlineWorkerSourceMaps(code: string, id: string) {
	let transformed: MagicString | undefined
	for (const match of code.matchAll(INLINE_WORKER_SOURCEMAP)) {
		transformed ??= new MagicString(code)
		transformed.remove(match.index, match.index + match[0].length)
	}
	if (!transformed) return null

	return {
		code: transformed.toString(),
		// Vite's worker wrapper has no useful original sourcemap of its own. For
		// prebuilt modules, carry a map for the characters removed here so the
		// bundler can compose it with the module's existing map.
		map: WORKER_MODULE.test(id)
			? { version: 3, names: [], sources: [], mappings: '' }
			: transformed.generateMap({
					hires: true,
					source: id,
					includeContent: true,
				}),
	}
}

export function stripInlineWorkerSourceMapsPlugin(): Plugin {
	return {
		name: 'strip-inline-worker-sourcemaps',
		enforce: 'post',
		transform: {
			order: 'post',
			handler(code, id) {
				return stripInlineWorkerSourceMaps(code, id)
			},
		},
	}
}
