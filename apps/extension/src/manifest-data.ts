import { Schema } from 'effect';

import { POPUP_PAGE_PATH, SIDE_PANEL_PAGE_PATH } from './shared/config';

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
	version: '1.0.0',
	action: {
		default_popup: POPUP_PAGE_PATH,
		default_title: 'Keythings Wallet'
	},
	background: {
		service_worker: 'apps/extension/service-worker-loader.js',
		type: 'module'
	},
	permissions: ['storage', 'tabs', 'sidePanel', 'alarms', 'favicon'],
	side_panel: {
		default_path: SIDE_PANEL_PAGE_PATH
	},
	// Permissive host permissions to allow any resolver/anchor endpoint
	host_permissions: ['https://*/*', 'wss://*/*'],
	content_scripts: [
		{
			matches: [
				'https://*.keeta.com/*',
				'https://keeta.com/*',
				// Must stay in sync with DEV_ORIGINS in lib/origin-policy.ts, which
				// is the runtime gate for cleartext origins.
				'http://localhost:3000/*',
				'http://127.0.0.1:3000/*',
				'http://localhost:3001/*',
				'http://127.0.0.1:3001/*',
				'http://localhost:3002/*',
				'http://127.0.0.1:3002/*',
				'http://localhost:5173/*',
				'http://127.0.0.1:5173/*',
				// NOTE: The https wildcard intentionally mirrors MetaMask's provider injection strategy so
				// dapp compatibility checks see the wallet as a drop-in replacement. Restricting it
				// would break parity with the MetaMask integration pattern and is therefore a deliberate choice.
				// There is no http wildcard: origin-policy.ts rejects every cleartext origin outside the
				// dev list above, so injecting into arbitrary http pages only widened the attack surface.
				'https://*/*'
			],
			js: ['apps/extension/src/content-scripts/inject-provider.ts'],
			run_at: 'document_start',
			all_frames: true
		}
	],
	web_accessible_resources: [
		{
			// Exactly the transitive import closure of the two page-facing entries,
			// inpage-provider and inject-provider — nothing more. Anything listed
			// here is fetchable by every origin in `matches` below, so this list is
			// kept minimal rather than convenient.
			//
			// If a chunk is added or renamed by a build change, crxjs fails the
			// build on the stale entry; recompute the closure rather than guessing.
			//
			// NOTE: validation.js is deliberately absent — Effect Schema's JIT uses
			// the Function constructor, which violates the strict CSP on dApp pages.
			// Validation stays in extension contexts only.
			resources: [
				'inpage-provider.js',
				'inject-provider.js',
				'wallet-provider.js',
				'origin-policy.js',
				'lru-cache.js',
				'runtime-messaging.js',
				'effect.js'
			],
			matches: [
				'https://*.keeta.com/*',
				'https://keeta.com/*',
				// Keep in sync with the content_scripts matches above.
				'http://localhost:3000/*',
				'http://127.0.0.1:3000/*',
				'http://localhost:3001/*',
				'http://127.0.0.1:3001/*',
				'http://localhost:3002/*',
				'http://127.0.0.1:3002/*',
				'http://localhost:5173/*',
				'http://127.0.0.1:5173/*',
				// NOTE: https wildcard access is intentional to stay compatible with MetaMask-style provider
				// loading. When we negotiate a tighter allowlist we must coordinate with ecosystem
				// integrations first. The http wildcard is gone for the same reason as above.
				'https://*/*'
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
		// without requiring CSP updates from the extension team. That breadth is why the directives
		// below matter: base-uri and form-action stop injected markup from retargeting relative URLs
		// or posting form data outward, and frame-ancestors stops any page embedding an extension page.
		extension_pages:
			"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; img-src 'self' data: https://firebasestorage.googleapis.com; connect-src 'self' https://* wss://*; font-src 'self'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
	}
});

export type ManifestJson = Schema.Schema.Type<typeof ManifestSchema>;
