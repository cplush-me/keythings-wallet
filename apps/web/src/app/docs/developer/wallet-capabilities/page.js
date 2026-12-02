import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
export const metadata = {
  title: "Wallet Capabilities — Keythings Wallet Docs",
  description: "Understanding Keythings Wallet's capability system for dApp connections.",
  alternates: { canonical: "/docs/developer/wallet-capabilities" }
}

export default function WalletCapabilitiesPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Wallet Capabilities</h1>
      <div className="docs-prose">
        <p><em>Keythings Wallet uses a granular capability system that makes dApp connections clear and secure.</em></p>

        <h2>Overview</h2>
        <p>
          Keythings Wallet implements a four-capability permission system. Each capability grants specific, limited access:
        </p>
        <ul>
          <li><strong>read</strong> — View wallet data, account balances, transaction history, and network information</li>
          <li><strong>sign</strong> — Sign messages and operations without broadcasting</li>
          <li><strong>transact</strong> — Send transactions and interact with smart contracts</li>
          <li><strong>network</strong> — Switch or add custom networks</li>
        </ul>

        <h2>Common Permission Combinations</h2>
        <p>Most dApps use one of these common patterns:</p>

        <h3>Default: read + transact</h3>
        <p>The default connection type provides read access and transaction capability.</p>

        <h2>Default Connection: Read + Transact</h2>
        <p>
          Most dApps need both read and transaction capabilities. This is the default connection type that provides:
        </p>
        <ul>
          <li><strong>Read Access:</strong> View wallet data, account balances, transaction history, and network information</li>
          <li><strong>Transact Access:</strong> Send transactions, sign operations, and interact with smart contracts</li>
        </ul>

        <h3>Connection Dialog</h3>
        <p>When a dApp requests default permissions, users see:</p>
        <div className="not-prose my-4">
          <Alert>
            <AlertTitle>Allow localhost:3000 to send transactions and view your wallet data.</AlertTitle>
            <AlertDescription>
              Approving grants this site read and transact access to your wallet. Only continue if you trust this website.
            </AlertDescription>
          </Alert>
        </div>

        <h3>Use Cases</h3>
        <ul>
          <li>DeFi applications (swaps, lending, staking)</li>
          <li>NFT marketplaces</li>
          <li>Gaming dApps</li>
          <li>Social platforms with transactions</li>
          <li>Any interactive dApp that needs to send transactions</li>
        </ul>

        <h2>Read-Only Access</h2>
        <p>
          Some applications only need to view wallet information. Request just the 'read' capability:
        </p>
        <ul>
          <li><strong>Read Access:</strong> View wallet data, account balances, transaction history, and network information</li>
          <li><strong>No Signing:</strong> Cannot sign messages or send transactions</li>
        </ul>

        <h3>Connection Dialog</h3>
        <p>When a dApp requests read-only permissions, users see:</p>
        <div className="not-prose my-4">
          <Alert>
            <AlertTitle>Allow localhost:3000 to view your wallet data.</AlertTitle>
            <AlertDescription>
              Approving grants this site read-only access to your wallet. Only continue if you trust this website.
            </AlertDescription>
          </Alert>
        </div>

        <h3>Use Cases</h3>
        <ul>
          <li>Portfolio trackers</li>
          <li>Analytics dashboards</li>
          <li>Block explorers</li>
          <li>Tax reporting tools</li>
          <li>Any application that only needs to view wallet data</li>
        </ul>

        <h2>Implementation for Developers</h2>
        <p>As a dApp developer, you can request the appropriate capabilities:</p>

        <div className="not-prose mt-6">
          <div className="rounded-xl border border-hairline p-4">
            <div className="mb-3 text-sm font-semibold text-foreground/80">Implementation Examples</div>
            <Tabs defaultValue="default" className="w-full">
              <TabsList>
                <TabsTrigger value="default">Default (read + transact)</TabsTrigger>
                <TabsTrigger value="read">Read-only</TabsTrigger>
                <TabsTrigger value="explicit">Explicit (all capabilities)</TabsTrigger>
              </TabsList>
              <TabsContent value="default" className="mt-3">
{`const provider = getKeetaProvider()
const accounts = await provider.requestAccounts()
// Automatically grants read + transact capabilities`}
              </TabsContent>
              <TabsContent value="read" className="mt-3">
{`const provider = getKeetaProvider()
await provider.requestCapabilities(['read'])
const accounts = await provider.requestAccounts()`}
              </TabsContent>
              <TabsContent value="explicit" className="mt-3">
{`const provider = getKeetaProvider()
await provider.requestCapabilities(['read', 'sign', 'transact', 'network'])
const accounts = await provider.requestAccounts()`}
              </TabsContent>
            </Tabs>
          </div>
        </div>

        <h2>Capability Reference</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-hairline">
              <th className="text-left py-2">Capability</th>
              <th className="text-left py-2">Grants</th>
              <th className="text-left py-2">Example Use</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-hairline/50">
              <td className="py-2 font-mono text-accent">read</td>
              <td className="py-2">View balances, history, network info</td>
              <td className="py-2">Portfolio trackers, analytics</td>
            </tr>
            <tr className="border-b border-hairline/50">
              <td className="py-2 font-mono text-accent">sign</td>
              <td className="py-2">Sign messages without broadcasting</td>
              <td className="py-2">Message signing, authentication</td>
            </tr>
            <tr className="border-b border-hairline/50">
              <td className="py-2 font-mono text-accent">transact</td>
              <td className="py-2">Send transactions, call contracts</td>
              <td className="py-2">DeFi, NFT minting, transfers</td>
            </tr>
            <tr>
              <td className="py-2 font-mono text-accent">network</td>
              <td className="py-2">Switch or add custom networks</td>
              <td className="py-2">Multi-chain dApps, testing</td>
            </tr>
          </tbody>
        </table>

        <h2>Security Benefits</h2>
        <p>The capability system provides several security advantages:</p>
        <ul>
          <li><strong>Granular Permissions:</strong> Users grant exactly what your dApp needs</li>
          <li><strong>Principle of Least Privilege:</strong> Request only capabilities you use</li>
          <li><strong>Transparent Dialogs:</strong> Connection approval clearly states what permissions are being granted</li>
          <li><strong>Capability Expiration:</strong> Capabilities expire to limit exposure</li>
        </ul>

        <h2>Best Practices</h2>
        <ul>
          <li><strong>Request Minimum Capabilities:</strong> Only request what your dApp actually needs</li>
          <li><strong>Handle Capability Errors:</strong> Implement proper error handling for denied capabilities</li>
          <li><strong>Refresh Before Expiry:</strong> Proactively refresh capabilities before they expire</li>
          <li><strong>User Education:</strong> Explain to users what permissions your dApp needs and why</li>
        </ul>

        <div className="not-prose mt-4">
          <Alert>
            <AlertTitle>Remember</AlertTitle>
            <AlertDescription>
              The capability system makes wallet connections granular and secure. Request only the capabilities your dApp needs, and handle permission denials gracefully.
            </AlertDescription>
          </Alert>
        </div>
      </div>
    </div>
  )
}
