import type { Plugin } from 'vite'

// Vite can emit an inlined worker whose sourceMappingURL comment is
// immediately followed by the closing quote of the JavaScript string. Angular's
// production JavaScript transform strips sourceMappingURL lines with a
// multiline regex; when the closing quote is on that same line it is stripped
// too, leaving an unterminated string. Keep the newline that older Vite output
// had so Angular can safely remove only the comment.
const INLINE_SOURCEMAP_AT_STRING_END =
	/(\/\/# sourceMappingURL=[^\s"'`]+\.map)(["'`])/g

export function preserveInlineWorkerSourceMapNewline(code: string): string {
	return code.replace(
		INLINE_SOURCEMAP_AT_STRING_END,
		(_match, comment: string, terminator: string) => {
			const newline = terminator === '`' ? '\n' : '\\n'
			return `${comment}${newline}${terminator}`
		},
	)
}

export function preserveInlineWorkerSourceMapNewlinePlugin(): Plugin {
	return {
		name: 'preserve-inline-worker-sourcemap-newline',
		// Worker bundles are emitted after normal module transforms and can come
		// from either this package or rrweb. Repair the final chunk so the check
		// covers every inline worker regardless of which source module produced it.
		enforce: 'post',
		renderChunk(code) {
			const transformed = preserveInlineWorkerSourceMapNewline(code)
			return transformed === code
				? null
				: { code: transformed, map: null }
		},
	}
}
