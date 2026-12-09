import {
	preserveInlineWorkerSourceMapNewline,
	preserveInlineWorkerSourceMapNewlinePlugin,
} from '../../vite.inline-worker-sourcemap'

describe('preserveInlineWorkerSourceMapNewline', () => {
	it('keeps a double-quoted inlined worker string terminated', () => {
		const input = String.raw`var worker = "(function(){})()\n//# sourceMappingURL=worker-abc123.js.map";`
		const output = preserveInlineWorkerSourceMapNewline(input)

		expect(output).toBe(
			String.raw`var worker = "(function(){})()\n//# sourceMappingURL=worker-abc123.js.map\n";`,
		)
	})

	it('keeps a template-literal inlined worker string terminated', () => {
		const input =
			'const worker = `(function(){})()\n//# sourceMappingURL=worker-abc123.js.map`;'
		const output = preserveInlineWorkerSourceMapNewline(input)

		expect(output).toBe(
			'const worker = `(function(){})()\n//# sourceMappingURL=worker-abc123.js.map\n`;',
		)
	})

	it('leaves an already-safe inline worker string unchanged', () => {
		const input = String.raw`var worker = "(function(){})()\n//# sourceMappingURL=worker-abc123.js.map\n";`

		expect(preserveInlineWorkerSourceMapNewline(input)).toBe(input)
	})

	it('does not change a normal emitted sourceMappingURL comment', () => {
		const input = '//# sourceMappingURL=index.js.map\n'

		expect(preserveInlineWorkerSourceMapNewline(input)).toBe(input)
	})
})

describe('preserveInlineWorkerSourceMapNewlinePlugin', () => {
	it('repairs final chunks for workers from any source package', () => {
		const plugin = preserveInlineWorkerSourceMapNewlinePlugin()
		const renderChunk = plugin.renderChunk as (
			code: string,
		) => { code: string; map: null } | null
		const input = [
			'const worker = `(function(){})()',
			'//# sourceMappingURL=highlight-client-worker-abc123.js.map`;',
			'const other = "//# sourceMappingURL=image-bitmap-data-url-worker-abc123.js.map";',
			'const alreadySafe = "//# sourceMappingURL=index.js.map\\n";',
		].join('\n')

		expect(renderChunk(input)).toEqual({
			code: [
				'const worker = `(function(){})()',
				'//# sourceMappingURL=highlight-client-worker-abc123.js.map',
				'`;',
				'const other = "//# sourceMappingURL=image-bitmap-data-url-worker-abc123.js.map\\n";',
				'const alreadySafe = "//# sourceMappingURL=index.js.map\\n";',
			].join('\n'),
			map: null,
		})
	})

	it('leaves final chunks without inline worker sourcemaps unchanged', () => {
		const plugin = preserveInlineWorkerSourceMapNewlinePlugin()
		const renderChunk = plugin.renderChunk as (
			code: string,
		) => { code: string; map: null } | null

		expect(renderChunk('const answer = 42\n')).toBeNull()
	})
})
