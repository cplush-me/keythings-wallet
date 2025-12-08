import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
	test: {
		environment: 'jsdom',
		globals: true,
		setupFiles: ['tests/setup/vitest.setup.ts'],
		include: [
			'tests/unit/**/*.test.ts',
			'tests/unit/**/*.test.tsx',
			'tests/integration/**/*.test.ts',
			'tests/integration/**/*.test.tsx'
		],
		exclude: [
			'**/node_modules/**',
			'**/dist/**',
			'**/security/**',
			'**/e2e/**',
			'**/app/**',
			'tests/e2e/**',
			'**/*.spec.ts',
			'**/*.mjs'
		],
		coverage: {
			provider: 'v8',
			reporter: ['text', 'lcov', 'html'],
			reportsDirectory: 'coverage',
			thresholds: {
				statements: 80,
				branches: 70,
				functions: 80,
				lines: 80
			}
		},
		alias: {
			'~': resolve(__dirname, '../apps/extension/src'),
			'@': resolve(__dirname, '../apps/extension/src'),
			'~background': resolve(__dirname, '../apps/extension/src/background')
		},
		unstubGlobals: true
	}
});
