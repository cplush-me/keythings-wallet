import fs from 'node:fs';

import path from 'node:path';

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

interface PackageJson {
	dependencies?: { [key: string]: string };
	devDependencies?: { [key: string]: string };
	overrides?: { [key: string]: string };
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	[key: string]: any;
}

function isPackageJson(val: unknown): val is PackageJson {
	return (typeof val === 'object' && val !== null);
}

function readPackageJson(): PackageJson {
	try {
		const content = fs.readFileSync(PACKAGE_JSON_PATH, 'utf-8');
		// eslint-disable-next-line no-restricted-syntax
		const parsed: unknown = JSON.parse(content);
		if (!isPackageJson(parsed)) {
			throw (new Error('Invalid package.json format'));
		}
		return (parsed);
	} catch (error) {
		console.error(`${colors.red}Error reading package.json: ${error}${colors.reset}`);
		process.exit(1);
	}
}

function checkTypescriptEslintVersions(pkg: PackageJson) {
	console.log(`${colors.blue}${colors.bold}Checking typescript-eslint versions...${colors.reset}`);

	const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
	const tsEslintPackages = [
		'typescript-eslint',
		'@typescript-eslint/eslint-plugin',
		'@typescript-eslint/parser',
		'@typescript-eslint/utils',
		'@typescript-eslint/types'
	];

	const foundVersions: { [key: string]: string } = {};

	for (const p of tsEslintPackages) {
		if (allDeps[p]) {
			foundVersions[p] = allDeps[p];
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

	if (!rootZod) {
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
	const validationErrorOverride = pkg.overrides?.['zod-validation-error'];
	if (validationErrorOverride === '3.4.0') {
		console.log(`${colors.green}✅ zod-validation-error overridden to 3.4.0 for compat.${colors.reset}`);
	} else {
		console.log(`${colors.yellow}⚠️ zod-validation-error override missing or different. Current: ${validationErrorOverride}${colors.reset}`);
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
