#!/usr/bin/env node

const { spawn } = require('node:child_process');
const { join } = require('node:path');
const { existsSync } = require('node:fs');

const tscPath = (() => {
  try {
    return require.resolve('typescript/bin/tsc');
  } catch (error) {
    console.error('[typecheck] Unable to resolve local TypeScript binary.', error);
    process.exit(1);
  }
})();

const projectRoot = process.cwd();
const tsconfigPath = join(projectRoot, 'tsconfig.json');

if (!existsSync(tsconfigPath)) {
  console.error(`[typecheck] tsconfig.json not found at ${tsconfigPath}`);
  process.exit(1);
}

const cliArgs = process.argv.slice(2);

const child = spawn(
  process.execPath,
  [tscPath, '-b', tsconfigPath, '--noEmit', '--pretty', '--incremental', ...cliArgs],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      FORCE_COLOR: process.env.FORCE_COLOR ?? '1'
    }
  }
);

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
