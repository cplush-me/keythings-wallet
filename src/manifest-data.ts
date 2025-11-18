export const manifestJson = {
  name: 'Keythings Wallet',
  description: 'A simple, fast, and secure Keeta extension wallet (MV3)',
  manifest_version: 3,
  version: '0.3.4',
  action: {
    default_popup: 'src/popup/index.html',
    default_title: 'Keythings Wallet',
  },
  background: {
    service_worker: 'service-worker-loader.js',
    type: 'module' as const,
  },
  permissions: ['storage', 'tabs'],
  host_permissions: [
    'https://api.coingecko.com/*',
    'https://*.keeta.network/*',
    'https://*.api.keeta.com/*',
    'https://*.network.api.keeta.com/*',
    'https://localhost/*',
    'wss://*.keeta.network/*',
    'wss://*.api.keeta.com/*',
    'wss://*.network.api.keeta.com/*',
  ],
  content_scripts: [
    {
      matches: [
        'https://*.keeta.network/*',
        'https://keeta.network/*',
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
        'http://*/*',
      ],
      js: ['inject-provider.js'],
      run_at: 'document_start' as const,
      all_frames: true,
    },
  ],
  web_accessible_resources: [
    {
      resources: [
        'inpage-provider.js',
        'assets/*.js',
        'vendor/*.js'
      ],
      matches: [
        'https://*.keeta.network/*',
        'https://keeta.network/*',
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
        'http://*/*',
      ],
    },
  ],
  icons: {
    16: 'icons/kethingslogopng.png',
    48: 'icons/kethingslogopng.png',
    128: 'icons/kethingslogopng.png',
  },
  content_security_policy: {
    extension_pages:
      "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; img-src 'self' data:; connect-src 'self' https://api.coingecko.com https://*.keeta.network https://*.api.keeta.com https://*.network.api.keeta.com wss://*.keeta.network wss://*.api.keeta.com wss://*.network.api.keeta.com; font-src 'self'; frame-src 'none'",
  },
} as const;

export type ManifestJson = typeof manifestJson;
