export const manifestJson = {
  name: 'Keythings Wallet - Keeta Extension Wallet',
  description: 'Secure, self-custodial Keeta extension wallet to manage assets and connect safely to Keeta dApps.',
  manifest_version: 3,
  version: '0.5.0',
  action: {
    default_popup: 'src/popup/index.html',
    default_title: 'Keythings Wallet'
  },
  background: {
    service_worker: 'service-worker-loader.js',
    type: 'module' as const
  },
  permissions: ['storage', 'tabs', 'sidePanel'],
  side_panel: {
    default_path: 'src/popup/index.html?view=sidepanel'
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
      js: ['inject-provider.js'],
      run_at: 'document_start' as const,
      all_frames: true
    }
  ],
  web_accessible_resources: [
    {
      resources: [
        'inpage-provider.js',
        'assets/*.js',
        'vendor/*.js',
        'lru-cache.js'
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
    16: 'icons/keythings-logo-padded.png',
    48: 'icons/keythings-logo-padded.png',
    128: 'icons/keythings-logo-padded.png'
  },
  content_security_policy: {
    // connect-src allows https://* and wss://* so users can add arbitrary resolver/anchor endpoints
    // without requiring CSP updates from the extension team
    extension_pages:
      "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; img-src 'self' data:; connect-src 'self' https://* wss://*; font-src 'self'; frame-src 'none'"
  }
} as const;

export type ManifestJson = typeof manifestJson;
