import { resolve as resolvePath } from 'path'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

// `vite build` produces the iOS/Android bundle (`dist/index.*`); `vite build --mode web`
// produces the react-native-web bundle (`dist/index.web.*`), resolving `*.web.ts` files first.
// Bundlers pick the web bundle through the `browser` field / export condition.
export default defineConfig(({ mode }) => {
	const web = mode === 'web'
	return {
		plugins: web
			? []
			: [
					dts({
						exclude: [
							'**/*.web.ts',
							'**/*.test.ts',
							'**/__mocks__/**',
						],
					}),
				],
		resolve: web
			? {
					extensions: [
						'.web.ts',
						'.web.tsx',
						'.web.js',
						'.ts',
						'.tsx',
						'.js',
						'.json',
					],
				}
			: undefined,
		build: {
			target: 'es2020',
			lib: {
				formats: ['es', 'cjs'],
				entry: resolvePath(__dirname, 'src/index.ts'),
				name: 'LDObservabilityReactNative',
				fileName: (format) =>
					`index${web ? '.web' : ''}.${format === 'es' ? 'js' : 'cjs'}`,
			},
			minify: true,
			sourcemap: true,
			emptyOutDir: !web,
			rollupOptions: {
				treeshake: 'smallest',
				output: {
					exports: 'named',
				},
				external: [
					'@launchdarkly/react-native-client-sdk',
					'react-native',
					// Resolved at runtime from the consumer app (transitive dep) so the
					// polyfill shares a single global URL and isn't duplicated in the bundle.
					/^react-native-url-polyfill/,
					// The browser SDKs the web bundle delegates to.
					/^@launchdarkly\/observability$/,
					/^@launchdarkly\/session-replay$/,
				],
			},
		},
	}
})
