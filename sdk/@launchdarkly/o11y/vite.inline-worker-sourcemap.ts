import type { Plugin } from 'vite'

// An inline worker is a JavaScript string, not a separate file the browser can
// resolve a relative source map from. Its sourceMappingURL comment is also
// hazardous: Angular's production transform removes sourceMappingURL lines
// with a multiline regex, and can remove the worker string's closing quote
// when the two share a physical line. Minifiers may emit that string with
// escaped newlines, so repair the final chunk after minification rather than
// relying on a transform hook.
const INLINE_WORKER_SOURCEMAP =
	/\/\/# sourceMappingURL=[^\s"'`]*worker[^\s"'`]*\.map(?:(?:\\n|\r?\n)(?=["'`])|(?=["'`]))/g

export function stripInlineWorkerSourceMapComments(code: string): string {
	return code.replace(INLINE_WORKER_SOURCEMAP, '')
}

export function stripInlineWorkerSourceMapsPlugin(): Plugin {
	return {
		name: 'strip-inline-worker-sourcemaps',
		enforce: 'post',
		generateBundle(_options, bundle) {
			for (const output of Object.values(bundle)) {
				if (output.type !== 'chunk') continue
				output.code = stripInlineWorkerSourceMapComments(output.code)
			}
		},
	}
}
