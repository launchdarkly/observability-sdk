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
	it('only transforms rrweb modules', () => {
		const plugin = preserveInlineWorkerSourceMapNewlinePlugin()
		const transform = plugin.transform as (
			code: string,
			id: string,
		) => { code: string; map: null } | null
		const input = String.raw`var worker = "//# sourceMappingURL=worker-abc123.js.map";`

		expect(
			transform(input, '/repo/sdk/@launchdarkly/o11y/src/client.ts'),
		).toBeNull()
		expect(
			transform(input, '/repo/rrweb/packages/rrweb/dist/rrweb.js'),
		).toEqual({
			code: String.raw`var worker = "//# sourceMappingURL=worker-abc123.js.map\n";`,
			map: null,
		})
	})
})
