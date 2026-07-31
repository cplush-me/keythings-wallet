import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		environment: 'node',
		include: ['tests/**/*.test.ts'],
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json', 'html'],
			include: ['src/**/*.ts'],
			// Barrel files only re-export, so they carry no logic worth measuring.
			// keeta-sdk.ts is NOT excluded: at ~1700 lines it is the largest public
			// surface of this published package, and hiding it from coverage made
			// the reported number describe a small slice of the package.
			exclude: ['src/**/index.ts']
		}
	}
});
