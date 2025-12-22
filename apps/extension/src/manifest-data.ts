import { z } from 'zod';

const ManifestSchema = z.object({
	name: z.string(),
	description: z.string(),
	manifest_version: z.literal(3),
	version: z.string(),
	action: z.object({
		default_popup: z.string(),
		default_title: z.string()
	}),
	background: z.object({
		service_worker: z.string(),
		type: z.literal('module')
	}),
	permissions: z.array(z.string()),
	side_panel: z.object({
		default_path: z.string()
	}),
	host_permissions: z.array(z.string()),
	content_scripts: z.array(
		z.object({
			matches: z.array(z.string()),
			js: z.array(z.string()),
			run_at: z.enum(['document_start', 'document_end', 'document_idle']),
			all_frames: z.boolean().optional()
		})
	),
	web_accessible_resources: z.array(
		z.object({
			resources: z.array(z.string()),
			matches: z.array(z.string())
		})
	),
	icons: z.record(z.string(), z.string()),
	content_security_policy: z.object({
		extension_pages: z.string()
	})
});

export const manifestJson = ManifestSchema.parse({
	name: 'Keythings Wallet - Keeta Extension Wallet',
	description: 'Secure, self-custodial Keeta extension wallet to manage assets and connect safely to Keeta dApps.',
	manifest_version: 3,
	version: '0.6.0',
	action: {
		default_popup: 'apps/extension/src/popup/index.html',
		default_title: 'Keythings Wallet'
	},
	background: {
		service_worker: 'apps/extension/service-worker-loader.js',
		type: 'module'
	},
	permissions: ['storage', 'tabs', 'sidePanel', 'alarms'],
	side_panel: {
		default_path: 'apps/extension/src/popup/index.html?view=sidepanel'
	},
	// Permissive host permissions to allow any resolver/anchor endpoint
	host_permissions: ['https://*/*', 'wss://*/*'],
	content_scripts: [
		{
			matches: [
				'https://*.keeta.com/*',
				'https://keeta.com/*',
				'http://localhost:3000/*',
				'http://127.0.0.1:3000/*',
				'http://localhost:3001/*',
				'http://127.0.0.1:3001/*',
				'http://localhost:5173/*',
				'http://127.0.0.1:5173/*',
				// NOTE: These wildcard matches intentionally mirror MetaMask's provider injection strategy so
				// dapp compatibility checks see the wallet as a drop-in replacement. Restricting the allowlist
				// would break parity with the MetaMask integration pattern and is therefore a deliberate choice.
				'https://*/*',
				'http://*/*'
			],
			js: ['apps/extension/src/content-scripts/inject-provider.ts'],
			run_at: 'document_start',
			all_frames: true
		}
	],
	web_accessible_resources: [
		{
			resources: [
				'inpage-provider.js',
				'wallet-provider.js',
				'safe-json.js',
				'assets/*.js',
				'vendor/*.js',
				'lru-cache.js',
				'origin-policy.js',
				'validation.js',
				'keeta-sdk.js',
				'vendor.js',
				'indexeddb.js'
			],
			matches: [
				'https://*.keeta.com/*',
				'https://keeta.com/*',
				'http://localhost:3000/*',
				'http://127.0.0.1:3000/*',
				'http://localhost:3001/*',
				'http://127.0.0.1:3001/*',
				'http://localhost:5173/*',
				'http://127.0.0.1:5173/*',
				// NOTE: Wildcard access is intentional to stay compatible with MetaMask-style provider loading.
				// When we negotiate a tighter allowlist we must coordinate with ecosystem integrations first.
				'https://*/*',
				'http://*/*'
			]
		}
	],
	icons: {
		'16': 'icons/keythings-logo-padded.png',
		'48': 'icons/keythings-logo-padded.png',
		'128': 'icons/keythings-logo-padded.png'
	},
	content_security_policy: {
		// connect-src allows https://* and wss://* so users can add arbitrary resolver/anchor endpoints
		// without requiring CSP updates from the extension team
		extension_pages:
			"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; img-src 'self' data: https://firebasestorage.googleapis.com; connect-src 'self' https://* wss://*; font-src 'self'; frame-src 'none'"
	}
});

export type ManifestJson = z.infer<typeof ManifestSchema>;
