#!/usr/bin/env node

const fs = require('node:fs/promises');
const path = require('node:path');

async function loadManifest() {
	const candidates = [
		path.resolve(process.cwd(), 'apps/extension/dist/manifest.json'),
		path.resolve(process.cwd(), 'dist/manifest.json'),
		path.resolve(process.cwd(), 'manifest.json'),
		path.resolve(process.cwd(), 'src/manifest.json')
	];

	for (const candidate of candidates) {
		try {
			const raw = await fs.readFile(candidate, 'utf8');
			return{ manifest: JSON.parse(raw), manifestPath: candidate };
		} catch (error) {
			if (error.code !== 'ENOENT') {
				throw new Error(`Unable to read ${candidate}: ${error.message}`);
			}
		}
	}

	throw new Error('Could not locate a manifest.json file to validate.');
}

function assert(condition, message) {
	if (!condition) {
		throw new Error(message);
	}
}

/**
 * Assert that a path declared in the manifest was actually emitted.
 *
 * A manifest can reference a page that the build never produced, and Chrome
 * only surfaces that at runtime as a blank popup or a dead side panel. Any
 * query string is stripped first, since `side_panel.default_path` carries one.
 */
async function assertEmitted(manifestDir, declaredPath, field) {
	const [relativePath] = declaredPath.split('?');
	const resolved = path.resolve(manifestDir, relativePath);

	try {
		await fs.access(resolved);
	} catch {
		throw new Error(`${field} points at "${declaredPath}", which the build did not emit (looked for ${resolved}).`);
	}
}

(async () => {
	const { manifest, manifestPath } = await loadManifest();

	assert(manifest.manifest_version === 3, 'Manifest version must be set to 3.');
	assert(typeof manifest.name === 'string' && manifest.name.trim(), 'Extension name is required.');
	assert(typeof manifest.version === 'string' && manifest.version.trim(), 'Extension version is required.');
	assert(manifest.action && typeof manifest.action.default_popup === 'string', 'default_popup must be defined.');
	assert(
		manifest.background && typeof manifest.background.service_worker === 'string',
		'background.service_worker must reference the service worker entry.'
	);
	if (manifest.background?.type) {
		assert(manifest.background.type === 'module', 'background.type must be "module" when specified.');
	}
	if (Array.isArray(manifest.permissions)) {
		const forbidden = manifest.permissions.filter((permission) => permission === 'unsafe-eval');
		assert(forbidden.length === 0, 'Manifest permissions must not request unsafe-eval.');
	}
	if (manifest.content_security_policy?.extension_pages) {
		assert(
			!manifest.content_security_policy.extension_pages.includes('unsafe-eval'),
			'Extension page CSP must not allow unsafe-eval.'
		);
	}
	if (manifest.host_permissions !== undefined) {
		assert(Array.isArray(manifest.host_permissions), 'host_permissions must be an array when provided.');
	}

	const icons = manifest.icons || {};
	['16', '48', '128'].forEach((size) => {
		assert(typeof icons[size] === 'string' && icons[size].trim(), `Icon ${size} must be defined.`);
	});

	// Declared pages must exist in the bundle. Chrome reports a missing page as
	// a blank popup rather than an error, so this is only caught here.
	const manifestDir = path.dirname(manifestPath);
	await assertEmitted(manifestDir, manifest.action.default_popup, 'action.default_popup');
	await assertEmitted(manifestDir, manifest.background.service_worker, 'background.service_worker');
	if (typeof manifest.side_panel?.default_path === 'string') {
		await assertEmitted(manifestDir, manifest.side_panel.default_path, 'side_panel.default_path');
	}

	console.log(`Manifest validation passed for ${manifestPath}`);
})().catch((error) => {
	console.error('[manifest:validation] failed:', error.message);
	process.exit(1);
});
