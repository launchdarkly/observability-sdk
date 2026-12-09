import {
	stripInlineWorkerSourceMapsPlugin,
	stripInlineWorkerSourceMapComments,
} from '../../vite.inline-worker-sourcemap'

describe('stripInlineWorkerSourceMapComments', () => {
	it('removes a quoted inline worker sourceMappingURL and its escape', () => {
		const input =
			'var worker = "(function(){})()\\n//# sourceMappingURL=worker-abc123.js.map\\n";'

		expect(stripInlineWorkerSourceMapComments(input)).toBe(
			'var worker = "(function(){})()\\n";',
		)
	})

	it('removes a template-literal inline worker sourceMappingURL line', () => {
		const input = [
			'const worker = `(function(){})()',
			'//# sourceMappingURL=image-bitmap-data-url-worker-abc123.js.map',
			'`;',
		].join('\n')

		expect(stripInlineWorkerSourceMapComments(input)).toBe(
			['const worker = `(function(){})()', '`;'].join('\n'),
		)
	})

	it('keeps normal bundle sourceMappingURL comments', () => {
		const input = '//# sourceMappingURL=index.js.map\n'

		expect(stripInlineWorkerSourceMapComments(input)).toBe(input)
	})
})

describe('stripInlineWorkerSourceMapsPlugin', () => {
	it('strips inline worker sourcemaps after minification', () => {
		const plugin = stripInlineWorkerSourceMapsPlugin()
		const generateBundle = plugin.generateBundle as (
			options: unknown,
			bundle: Record<string, { type: string; code: string }>,
		) => void
		const bundle = {
			'index.js': {
				type: 'chunk',
				code: 'var worker = "(function(){})()\\n//# sourceMappingURL=highlight-client-worker-abc123.js.map\\n";',
			},
			'index.js.map': {
				type: 'asset',
				code: '//# sourceMappingURL=worker-abc123.js.map\\n',
			},
		}

		generateBundle({}, bundle)

		expect(bundle['index.js'].code).toBe(
			'var worker = "(function(){})()\\n";',
		)
		expect(bundle['index.js.map'].code).toBe(
			'//# sourceMappingURL=worker-abc123.js.map\\n',
		)
	})
})
