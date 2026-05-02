import CodeBlock from "@/shared/ui/CodeBlock"

export const metadata = {
  title: "Integration Guide — Keythings Wallet Docs",
  description: "Build Keeta-enabled dApps with the Keythings Wallet provider and capability model.",
  alternates: { canonical: "/docs/developer/integration" },
}

const RPC_METHODS = [
  { method: "keeta_requestAccounts", summary: "Prompts the user to approve the dApp and returns authorized addresses." },
  { method: "keeta_getAccounts", summary: "Returns cached accounts without opening a prompt (requires prior approval)." },
  { method: "keeta_requestCapabilities", summary: "Requests capabilities: `['read']` for read-only, `['read', 'transact']` for full access (default)." },
  { method: "keeta_refreshCapabilities", summary: "Renews expiring capability tokens without prompting the user again." },
  { method: "keeta_getNetwork", summary: "Returns the active Keeta network (name + chainId)." },
  { method: "keeta_switchNetwork", summary: "Requests a network switch. User confirmation is required." },
  { method: "keeta_getBalance", summary: "Reads the balance of a Keeta address (requires `read` capability)." },
  { method: "keeta_getAllBalances", summary: "Returns all tracked token balances for the active account (requires `read` capability)." },
  { method: "keeta_sendTransaction", summary: "Publishes a transaction built by the dApp (requires `transact` capability)." },
  { method: "keeta_signMessage", summary: "Signs an arbitrary message (requires `transact` capability)." },
  { method: "keeta_signBlock", summary: "Signs a specific Keeta block payload (requires `transact` capability)." },
  { method: "keeta_getKtaPrice", summary: "Returns the latest cached KTA → USD price snapshot." },
]

const LOCALHOST_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:5173",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:3001",
  "http://127.0.0.1:5173",
]

export default function IntegrationGuidePage() {
  return (
    <div className="space-y-12">
      <header className="space-y-4">
        <p className="text-xs font-semibold uppercase tracking-[0.28em] text-foreground/60">Developers</p>
        <h1 className="text-4xl font-semibold tracking-tight text-foreground">Keythings Wallet Integration Guide</h1>
        <p className="text-lg text-foreground/80">
          Everything you need to connect a dApp to the Keythings Wallet extension: capability-based authorization,
          RPC workflows, transaction publishing, and production hardening tips sourced directly from the
          <code> keythings-extension-wallet</code> repository.
        </p>
      </header>

      <div className="docs-prose space-y-14">
        <section id="environment">
          <h2>Environment Checklist</h2>
          <p>
            The wallet ships as a Chrome Manifest V3 extension. For integration testing you only need the published build and a
            localhost dApp:
          </p>
          <ul>
            <li>
              Install Keythings Wallet from the
              {" "}
              <a
                href="https://chromewebstore.google.com/detail/keythings-wallet/jhngbkboonmpephhenljbljnpffabloh"
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent-gradient hover:underline"
              >
                Chrome Web Store
              </a>
              {" "}
              and pin the extension.
            </li>
            <li>Enable developer options inside the extension and make sure <code>window.keeta</code> appears on allowed origins.</li>
            <li>Serve your dApp on <code>http://localhost:3000</code>; restart the dev server after each wallet upgrade since the allowlist only trusts that origin.</li>
          </ul>
        </section>

        <section id="provider-detection">
          <h2>Detect the Injected Provider</h2>
          <p>
            <code>src/inpage/inpage-provider.ts</code> injects <code>window.keeta</code> into approved origins. Always feature-detect and guide
            users when the wallet is missing or locked.
          </p>
          <CodeBlock
            language="typescript"
            code={String.raw`import type { KeetaProvider } from 'keythings-extension-wallet/types'

export function getKeetaProvider(): KeetaProvider {
  const provider = window.keeta
  if (!provider?.isKeeta) {
    throw new Error('Keythings Wallet provider not detected. Ask the user to install or enable the extension.')
  }
  return provider
}`}
          />
          <p>
            The provider emits <code>accountsChanged</code>, <code>chainChanged</code>, and <code>disconnect</code>. Attach listeners during app bootstrap
            to keep UI state synchronized with wallet activity.
          </p>
        </section>

        <section id="capabilities">
          <h2>Simplified Capability System</h2>
          <p>
            Keythings Wallet uses a simplified two-tier capability system for dApp connections. The wallet automatically requests the appropriate permissions based on your dApp's needs.
          </p>

          <h3>Default Connection: Read + Transact</h3>
          <p>
            By default, when a dApp connects to Keythings Wallet, it receives both <code>read</code> and <code>transact</code> capabilities:
          </p>
          <ul>
            <li><strong>Read Access:</strong> View wallet data, account balances, transaction history, and network information</li>
            <li><strong>Transact Access:</strong> Send transactions, sign operations, and interact with smart contracts</li>
          </ul>

          <p>
            The connection approval dialog will show: <em>"Allow localhost:3000 to send transactions and view your wallet data"</em>
          </p>

          <h3>Read-Only Connection</h3>
          <p>
            For dApps that only need to view wallet information (like portfolio trackers or analytics tools), you can request read-only access:
          </p>
          <CodeBlock
            language="typescript"
            code={String.raw`const provider = getKeetaProvider()

// Request read-only access (no transaction capabilities)
const granted = await provider.requestCapabilities(['read'])
console.table(granted)

// Default connection (read + transact) - no need to specify
const defaultGranted = await provider.requestCapabilities(['read', 'transact'])
`}
          />

          <p>
            The connection approval dialog will show: <em>"Allow localhost:3000 to view your wallet data"</em>
          </p>

          <h3>Capability Management</h3>
          <p>
            Capabilities expire and need to be refreshed. The wallet handles this automatically, but you can also refresh manually:
          </p>
          <CodeBlock
            language="typescript"
            code={String.raw`// Refresh capabilities before they expire
await provider.refreshCapabilities(['read', 'transact'])

// Check if capabilities are still valid
const isConnected = await provider.isConnected()
if (!isConnected) {
  // Re-request capabilities
  await provider.requestCapabilities(['read', 'transact'])
}
`}
          />
        </section>

        <section id="accounts">
          <h2>Account Connection Workflow</h2>

          <ol>
            <li>Call <code>requestAccounts()</code> to prompt the user.</li>
            <li>Persist the approved account and active network in application state.</li>
            <li>Subscribe to provider events and react immediately to account, network, or lock changes.</li>
          </ol>
          <CodeBlock
            language="typescript"
            code={String.raw`const provider = getKeetaProvider()

const accounts = await provider.requestAccounts()
if (accounts.length === 0) {
  throw new Error('User rejected the connection request or no accounts are available.')
}

provider.on?.('accountsChanged', (next) => {
  console.info('Accounts changed', next)
})

provider.on?.('chainChanged', (chainId) => {
  console.info('Network switched', chainId)
})

provider.on?.('disconnect', () => {
  console.warn('Wallet disconnected — clear session state and prompt to reconnect.')
})
`}
          />
          <p>
            If you only need cached accounts, call <code>getAccounts()</code> once you have confirmed that the <code>read</code> capability token is still valid.
          </p>
        </section>

        <section id="rpc-reference">
          <h2>Wallet RPC Reference</h2>
          <p>
            All RPC requests flow through <code>wallet-provider-handler.ts</code>. The table below mirrors the supported methods. Use
            <code>{`provider.request({ method, params })`}</code> for lower-level access.
          </p>
          <p>
            These JSON-RPC methods are the same wallet provider APIs documented in full detail in the
            {" "}
            <a href="/docs/developer/api-reference" className="text-accent-gradient hover:underline">
              API Reference
            </a>
            . Use this table as a quick lookup while you are following the integration flow.
          </p>
          <div className="overflow-x-auto">
            <table className="docs-table">
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Summary</th>
                </tr>
              </thead>
              <tbody>
                {RPC_METHODS.map((entry) => (
                  <tr key={entry.method}>
                    <td className="font-mono text-[13px] text-accent">{entry.method}</td>
                    <td>{entry.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Additional helpers such as <code>keeta_getTokenMetadata</code>, <code>keeta_getAccountState</code>, and <code>keeta_getCapabilityTokens</code>
            are exposed through <code>provider.request</code> and obey the same capability checks.
          </p>
          <p className="mt-4">
            <strong>History:</strong> For transaction history and ledger queries, use the Keeta JS SDK directly (for example <code>UserClient.history</code> or <code>Client.history</code>) or an indexer service. The wallet no longer exposes a history RPC.
          </p>
        </section>

        <section id="builders">
          <h2>Transactions & Builders</h2>
          <p>
            For multi-operation flows (storage accounts, token mints, permission changes), request a user client. The wallet instantiates
            the Keeta SDK inside the service worker and exposes hardened builder primitives.
          </p>
          <CodeBlock
            language="typescript"
            code={String.raw`const provider = getKeetaProvider()
await provider.requestCapabilities(['read', 'transact'])

const userClient = await provider.getUserClient()
const builder = userClient.initBuilder()

builder.send(
  { publicKeyString: 'kta_recipient_address' },
  '1000000000',
  { publicKeyString: 'kta_token_address' }
)

if (typeof builder.computeBlocks === 'function') {
  await builder.computeBlocks()
}

const receipt = await userClient.publishBuilder(builder)
console.log('Transaction hash', receipt?.blocks?.[0]?.hash ?? receipt)
`}
          />
          <p>
            The background service validates transaction fields with <strong>Effect Schema</strong> and maps them into the Keeta SDK&apos;s <code>send</code>
            builder external parameter, ensuring that anchors and other protocols see a consistent external payload on-chain.
          </p>
          <p>
            When moving funds on behalf of a storage account, set the storage account context inside the builder and ensure the user has
            granted <code>SEND_ON_BEHALF</code>. Review the dApp’s <code>src/app/lib/storage-account-manager.ts</code> for the authorized pattern.
          </p>
        </section>

        <section id="auxiliary">
          <h2>Auxiliary Data & Services</h2>
          <ul>
            <li><strong>KTA price:</strong> <code>keeta_getKtaPrice</code> returns the cached CoinGecko snapshot generated by the background handler.</li>
            <li><strong>Token metadata:</strong> <code>keeta_getTokenMetadata</code> reads decimals, ticker, and metadata fields from on-chain state.</li>
            <li><strong>Network details:</strong> <code>keeta_getNetwork</code> mirrors the wallet’s active chain and should drive your dApp routing.</li>
          </ul>
        </section>

        <section id="localhost">
          <h2>Localhost Allowlist</h2>
          <p>
            During development the wallet injects the provider into these origins:
          </p>
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 font-mono text-sm text-foreground/80">
            {LOCALHOST_ORIGINS.map((origin) => (
              <div key={origin}>{`${origin}/*`}</div>
            ))}
          </div>
          <p>
            Production dApps must be served over HTTPS. The wallet will prompt the user to approve new origins before injection.
          </p>
        </section>

        <section id="hardening">
          <h2>Production Hardening Checklist</h2>
          <ul>
            <li><strong>Error surfaces:</strong> Wallet errors return <code>code</code>, <code>message</code>, and optional <code>data</code>. Map known <code>KETA_ERROR_CODES</code> to actionable UI.</li>
            <li><strong>Rate limiting:</strong> Throttle polling (balances, price, activity) to avoid frequent service-worker cold starts.</li>
            <li><strong>Capability hygiene:</strong> Track <code>expiresAt</code> and refresh tokens before expiry. Surface banners when permissions are lost.</li>
            <li><strong>User feedback:</strong> Mirror wallet prompts with a contextual modal (“Waiting for Keythings Wallet …”).</li>
            <li><strong>Automated testing:</strong> Integrate <code>bun run test:e2e</code>, <code>bun tests/validation/validate-manifest.js</code>, and <code>bun run security:all</code> in CI pipelines.</li>
          </ul>
        </section>

        <section id="next-steps">
          <h2>Next Steps & References</h2>
          <ul>
            <li>Read <code>src/background/wallet-provider-handler.ts</code> for end-to-end authorization flow details.</li>
            <li>Review the Security guide to align dApp messaging with wallet risk assessments.</li>
          </ul>
        </section>
      </div>
    </div>
  )
}
