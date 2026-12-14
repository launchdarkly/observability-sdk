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
	it('rewrites Vite worker wrappers before the parent bundle map is sealed', () => {
		const plugin = stripInlineWorkerSourceMapsPlugin()
		const transform = plugin.transform as {
			handler: (
				code: string,
				id: string,
			) => { code: string; map: { mappings: string } } | null
		}
		const input =
			'const jsContent = "(function(){})()\\n//# sourceMappingURL=highlight-client-worker-abc123.js.map\\n";'

		expect(
			transform.handler(input, '/src/worker.ts?worker&inline'),
		).toEqual({
			code: 'const jsContent = "(function(){})()\\n";',
			map: { version: 3, names: [], sources: [], mappings: '' },
		})
	})

	it('returns an adjusted sourcemap for prebuilt modules', () => {
		const plugin = stripInlineWorkerSourceMapsPlugin()
		const transform = plugin.transform as {
			handler: (
				code: string,
				id: string,
			) => { code: string; map: { mappings: string } } | null
		}
		const input = [
			'const before = true',
			'var jsContent = "(function(){})()\\n//# sourceMappingURL=worker-abc123.js.map\\n";',
			'const after = true',
		].join('\n')
		const result = transform.handler(
			input,
			'/node_modules/@highlight-run/rrweb/dist/rrweb.js',
		)

		expect(result?.code).not.toContain('sourceMappingURL=worker-abc123')
		expect(result?.code).toContain('const after = true')
		expect(result?.map.mappings).not.toBe('')
	})

	it('does not rewrite modules without inline worker sourcemaps', () => {
		const plugin = stripInlineWorkerSourceMapsPlugin()
		const transform = plugin.transform as {
			handler: (code: string, id: string) => unknown
		}

		expect(
			transform.handler('const answer = 42\n', '/src/index.ts'),
		).toBeNull()
	})
})
