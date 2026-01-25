import { Schema } from 'effect';

const ManifestSchema = Schema.Struct({
	name: Schema.String,
	description: Schema.String,
	manifest_version: Schema.Literal(3),
	version: Schema.String,
	action: Schema.Struct({
		default_popup: Schema.String,
		default_title: Schema.String
	}),
	background: Schema.Struct({
		service_worker: Schema.String,
		type: Schema.Literal('module')
	}),
	permissions: Schema.Array(Schema.String),
	side_panel: Schema.Struct({
		default_path: Schema.String
	}),
	host_permissions: Schema.Array(Schema.String),
	content_scripts: Schema.Array(
		Schema.Struct({
			matches: Schema.Array(Schema.String),
			js: Schema.Array(Schema.String),
			run_at: Schema.Union(Schema.Literal('document_start'), Schema.Literal('document_end'), Schema.Literal('document_idle')),
			all_frames: Schema.optional(Schema.Boolean)
		})
	),
	web_accessible_resources: Schema.Array(
		Schema.Struct({
			resources: Schema.Array(Schema.String),
			matches: Schema.Array(Schema.String)
		})
	),
	icons: Schema.Record({ key: Schema.String, value: Schema.String }),
	content_security_policy: Schema.Struct({
		extension_pages: Schema.String
	})
});

export const manifestJson = Schema.decodeSync(ManifestSchema)({
	name: 'Keythings Wallet - Keeta Extension Wallet',
	description: 'Secure Keeta wallet: Encrypted messaging, native swaps, ID management, and dApp connection.',
	manifest_version: 3,
	version: '0.7.0',
	action: {
		default_popup: 'apps/extension/src/popup/index.html',
		default_title: 'Keythings Wallet'
	},
	background: {
		service_worker: 'apps/extension/service-worker-loader.js',
		type: 'module'
	},
	permissions: ['storage', 'tabs', 'sidePanel', 'alarms', 'favicon'],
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
				// NOTE: validation.js removed - Zod/Effect Schema JIT uses Function constructor
				// which violates strict CSP on dapp pages. Validation remains in extension context only.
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
			"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; img-src 'self' data: https://firebasestorage.googleapis.com https://www.google.com https://t2.gstatic.com; connect-src 'self' https://* wss://*; font-src 'self'; frame-src 'none'"
	}
});

export type ManifestJson = Schema.Schema.Type<typeof ManifestSchema>;
