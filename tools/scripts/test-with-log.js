#!/usr/bin/env node
/**
 * Test Logging Helper
 * 
 * This script helps ensure test output files are created in temp/ directory.
 * Usage: node tools/scripts/test-with-log.js [test-command] [log-name]
 * 
 * Example:
 *   node tools/scripts/test-with-log.js "bun run test tests/unit/lib/secure-store.test.ts" secure-store-debug
 * 
 * This will run the test and save output to temp/secure-store-debug.txt
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const [, , testCommand, logName] = process.argv;

if (!testCommand || !logName) {
    console.error('Usage: node test-with-log.js [test-command] [log-name]');
    console.error('Example: node test-with-log.js "bun run test:unit" unit-tests');
    process.exit(1);
}

// Ensure temp directory exists
const tempDir = path.join(__dirname, '../../temp');
if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
}

const logPath = path.join(tempDir, `${logName}.txt`);

console.log(`Running: ${testCommand}`);
console.log(`Output will be saved to: ${logPath}`);

try {
    const output = execSync(testCommand, {
        encoding: 'utf8',
        stdio: 'pipe'
    });

    fs.writeFileSync(logPath, output);
    console.log(`✅ Test completed. Log saved to ${logPath}`);
    process.exit(0);
} catch (error) {
    const output = error.stdout + '\n\n' + error.stderr;
    fs.writeFileSync(logPath, output);
    console.error(`❌ Test failed. Log saved to ${logPath}`);
    process.exit(error.status || 1);
}
