import fs from 'node:fs';

import path from 'node:path';

import { z } from 'zod';

// ANSI colors for output
const colors = {
	reset: '\x1b[0m',
	red: '\x1b[31m',
	green: '\x1b[32m',
	yellow: '\x1b[33m',
	blue: '\x1b[34m',
	bold: '\x1b[1m'
};

const ROOT_DIR = process.cwd();
const PACKAGE_JSON_PATH = path.join(ROOT_DIR, 'package.json');

const PackageJsonSchema = z.object({
	dependencies: z.record(z.string(), z.string()).optional(),
	devDependencies: z.record(z.string(), z.string()).optional(),
	overrides: z.record(z.string(), z.string()).optional()
}).catchall(z.unknown());

type PackageJson = z.infer<typeof PackageJsonSchema>;

function readPackageJson(): PackageJson {
	try {
		const content = fs.readFileSync(PACKAGE_JSON_PATH, 'utf-8');
		const raw: unknown = JSON['parse'](content);
		const result = PackageJsonSchema.safeParse(raw);
		if (!result.success) {
			throw (new Error(`Invalid package.json format: ${result.error.message}`));
		}
		return (result.data);
	} catch (error) {
		console.error(`${colors.red}Error reading package.json: ${error}${colors.reset}`);
		process.exit(1);
	}
}

function checkTypescriptEslintVersions(pkg: PackageJson) {
	console.log(`${colors.blue}${colors.bold}Checking typescript-eslint versions...${colors.reset}`);

	const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
	const tsEslintPackages = [
		'typescript-eslint',
		'@typescript-eslint/eslint-plugin',
		'@typescript-eslint/parser',
		'@typescript-eslint/utils',
		'@typescript-eslint/types'
	];

	const foundVersions: { [key: string]: string } = {};

	for (const p of tsEslintPackages) {
		const version = allDeps[p];
		if (typeof version === 'string') {
			foundVersions[p] = version;
		}
	}

	const versions = Object.values(foundVersions);
	const uniqueVersions = new Set(versions);

	if (uniqueVersions.size > 1) {
		console.error(`${colors.red}❌ Mismatch detected in typescript-eslint packages!${colors.reset}`);
		Object.entries(foundVersions).forEach(([name, version]) => {
			console.log(`  ${name}: ${colors.yellow}${version}${colors.reset}`);
		});
		return (false);
	} else if (uniqueVersions.size === 1) {
		console.log(`${colors.green}✅ All typescript-eslint packages are on version: ${versions[0]}${colors.reset}`);
		return (true);
	} else {
		console.log(`${colors.yellow}⚠️ No typescript-eslint packages found.${colors.reset}`);
		return (true); // Not a failure, just weird
	}
}

function checkZodVersion(pkg: PackageJson) {
	console.log(`\n${colors.blue}${colors.bold}Checking Zod version consistency...${colors.reset}`);
	const rootZod = pkg.dependencies?.['zod'] ?? pkg.devDependencies?.['zod'];

	if (typeof rootZod !== 'string') {
		console.log(`${colors.yellow}⚠️ Zod not found in root package.json${colors.reset}`);
		return (true);
	}

	// Check if we are pinning 3.x
	if (rootZod.startsWith('3.')) {
		console.log(`${colors.green}✅ Zod pinned to v3 (${rootZod}) to avoid v4 compat issues.${colors.reset}`);
	} else {
		console.log(`${colors.yellow}⚠️ Zod version is ${rootZod}. Be aware of potential v4 compatibility issues with @keetanetwork packages.${colors.reset}`);
	}

	// Check override
	const overrides = pkg.overrides;
	const validationErrorOverride = overrides?.['zod-validation-error'];
	if (validationErrorOverride === '3.4.0') {
		console.log(`${colors.green}✅ zod-validation-error overridden to 3.4.0 for compat.${colors.reset}`);
	} else if (typeof validationErrorOverride === 'string') {
		console.log(`${colors.yellow}⚠️ zod-validation-error override missing or different. Current: ${validationErrorOverride}${colors.reset}`);
	} else {
		console.log(`${colors.yellow}⚠️ zod-validation-error override missing.${colors.reset}`);
	}

	return (true);
}

function runAudit() {
	console.log(`${colors.bold}🔍 Starting Dependency Audit...${colors.reset}\n`);

	const pkg = readPackageJson();
	let success = true;

	if (!checkTypescriptEslintVersions(pkg)) { success = false; }
	checkZodVersion(pkg); // Warning only for now

	console.log(`\n${colors.bold}----------------------------------------${colors.reset}`);
	if (success) {
		console.log(`${colors.green}${colors.bold}✨ Audit passed!${colors.reset}`);
		process.exit(0);
	} else {
		console.error(`${colors.red}${colors.bold}Bzzt! Audit failed. Please fix the issues above.${colors.reset}`);
		process.exit(1);
	}
}

runAudit();
