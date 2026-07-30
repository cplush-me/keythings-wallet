#!/usr/bin/env node

const fs = require('node:fs/promises');
const path = require('node:path');

const budgets = [
	{ file: 'apps/extension/dist/keeta-sdk.js', maxBytes: 2_100_000, label: 'KeetaNet SDK bundle' },
	// Raised from 705_000 when the lockfile was regenerated: effect 3.19->3.22,
	// react-query 5.90->5.101 and the Radix packages all moved forward within
	// their existing caret ranges. The old ceiling only held because the
	// lockfile was pinned to stale resolutions, so any clean install broke it.
	{ file: 'apps/extension/dist/vendor.js', maxBytes: 775_000, label: 'Shared vendor chunk' },
	{ file: 'apps/extension/dist/popup.js', maxBytes: 780_000, label: 'Popup UI bundle' },
	{ file: 'apps/extension/dist/currency-info.js', maxBytes: 3_700_000, label: 'Currency info flags bundle' },
	{ file: 'apps/extension/dist/service-worker.js', maxBytes: 250_000, label: 'Service worker bundle' },
	{ file: 'apps/extension/dist/style.css', maxBytes: 433_000, label: 'Popup styles' },
	{ file: 'apps/extension/dist/processing-animation.mp4', maxBytes: 800_000, label: 'Onboarding animation asset' },
	{ file: 'apps/extension/dist/keythings-logo.png', maxBytes: 1_600_000, label: 'Primary logo asset' }
];

const aggregateBudget = {
	label: 'Total JavaScript payload',
	pattern: /\.js$/i,
	// Updated aggregate JS budget to reflect current KeetaNet/Anchor/currency-info footprint
	maxBytes: 11_500_000
};

const formatBytes = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`;

const collectFiles = async (root) => {
	const entries = await fs.readdir(root, { withFileTypes: true });
	const files = [];

	for (const entry of entries) {
		const fullPath = path.join(root, entry.name);
		if (entry.isDirectory()) {
			files.push(...(await collectFiles(fullPath)));
		} else if (entry.isFile()) {
			const { size } = await fs.stat(fullPath);
			files.push({ path: fullPath, size });
		}
	}

	return files;
};

const main = async () => {
	const distDir = path.resolve(process.cwd(), 'apps/extension/dist');

	try {
		await fs.access(distDir);
	} catch (error) {
		throw new Error('Missing apps/extension/dist/. Run bun run build before checking bundle budgets.');
	}

	const files = await collectFiles(distDir);
	const errors = [];

	for (const budget of budgets) {
		const targetPath = path.resolve(process.cwd(), budget.file);
		const match = files.find((item) => item.path === targetPath);

		if (!match) {
			errors.push(`Missing expected artifact: ${budget.file}`);
			continue;
		}

		if (match.size > budget.maxBytes) {
			errors.push(
				`${budget.label} (${budget.file}) is ${formatBytes(match.size)}; budget is ${formatBytes(budget.maxBytes)}.`
			);
		}
	}

	const totalJsBytes = files
		.filter((item) => aggregateBudget.pattern.test(item.path))
		.reduce((sum, item) => sum + item.size, 0);

	if (totalJsBytes > aggregateBudget.maxBytes) {
		errors.push(
			`${aggregateBudget.label} is ${formatBytes(totalJsBytes)}; budget is ${formatBytes(
				aggregateBudget.maxBytes
			)}.`
		);
	}

	if (errors.length > 0) {
		console.error('[bundle-budget] Budget check failed:');
		for (const message of errors) {
			console.error(`- ${message}`);
		}
		process.exit(1);
	}

	console.log('[bundle-budget] All bundle size budgets are within limits.');
	console.log(
		`[bundle-budget] Total JavaScript payload: ${formatBytes(totalJsBytes)} (budget ${formatBytes(
			aggregateBudget.maxBytes
		)}).`
	);
};

main().catch((error) => {
	console.error('[bundle-budget] Unexpected failure:', error.message);
	process.exit(1);
});
