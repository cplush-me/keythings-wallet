#!/usr/bin/env node

const { spawn } = require('node:child_process');
const { join } = require('node:path');
const { existsSync } = require('node:fs');

const resolvedTscPath = (() => {
	try {
		return require.resolve('typescript/bin/tsc');
	} catch {
		return null;
	}
})();

const projectRoot = process.cwd();
const tsconfigPath = join(projectRoot, 'tsconfig.json');

if (!existsSync(tsconfigPath)) {
	console.error(`[typecheck] tsconfig.json not found at ${tsconfigPath}`);
	process.exit(1);
}

const cliArgs = process.argv.slice(2);

const tscArgs = ['-b', tsconfigPath, '--noEmit', '--pretty', '--incremental', ...cliArgs];

const command = resolvedTscPath
	? process.execPath
	: process.platform === 'win32'
		? 'tsc.cmd'
		: 'tsc';

const args = resolvedTscPath ? [resolvedTscPath, ...tscArgs] : tscArgs;

const child = spawn(command, args, {
	stdio: 'inherit',
	shell: !resolvedTscPath && process.platform === 'win32',
	env: {
		...process.env,
		FORCE_COLOR: process.env.FORCE_COLOR ?? '1'
	}
});

child.on('error', (error) => {
	console.error('[typecheck] Failed to run TypeScript compiler:', error);
	process.exit(1);
});

child.on('exit', (code, signal) => {
	if (signal) {
		process.kill(process.pid, signal);
		return;
	}
	process.exit(code ?? 1);
});

