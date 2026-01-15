import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
export const metadata = {
  title: "Wallet Capabilities — Keythings Wallet Docs",
  description: "Understanding Keythings Wallet's simplified capability system for dApp connections.",
  alternates: { canonical: "/docs/developer/wallet-capabilities" },
}

export default function WalletCapabilitiesPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Wallet Capabilities</h1>
      <div className="docs-prose">
        <p><em>Keythings Wallet uses a simplified two-tier capability system that makes dApp connections clear and secure.</em></p>

        <h2>Overview</h2>
        <p>
          Unlike complex permission systems that can confuse users, Keythings Wallet uses a streamlined approach with just two connection types:
        </p>
        <ul>
          <li><strong>Read + Transact (Default):</strong> Full access for interactive dApps</li>
          <li><strong>Read-Only:</strong> Limited access for viewing-only applications</li>
        </ul>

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
              Approving grants this site read and transaction access to your wallet. Only continue if you trust this website.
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

        <h2>Read-Only Connection</h2>
        <p>
          Some applications only need to view wallet information without the ability to send transactions. This provides:
        </p>
        <ul>
          <li><strong>Read Access:</strong> View wallet data, account balances, transaction history, and network information</li>
          <li><strong>No Transact Access:</strong> Cannot send transactions or sign operations</li>
        </ul>

        <h3>Connection Dialog</h3>
        <p>When a dApp requests read-only permissions, users see:</p>
        <div className="not-prose my-4">
          <Alert>
            <AlertTitle>Allow localhost:3000 to view your wallet data.</AlertTitle>
            <AlertDescription>
              Approving grants this site read-only access to your wallet address. Only continue if you trust this website.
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
                <TabsTrigger value="default">Default</TabsTrigger>
                <TabsTrigger value="read">Read-only</TabsTrigger>
                <TabsTrigger value="full">Explicit</TabsTrigger>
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
              <TabsContent value="full" className="mt-3">
{`const provider = getKeetaProvider()
await provider.requestCapabilities(['read', 'transact'])
const accounts = await provider.requestAccounts()`}
              </TabsContent>
            </Tabs>
          </div>
        </div>

        <h2>Security Benefits</h2>
        <p>The simplified capability system provides several security advantages:</p>
        <ul>
          <li><strong>Clear Permissions:</strong> Users understand exactly what they're granting</li>
          <li><strong>Reduced Confusion:</strong> No complex permission matrices to navigate</li>
          <li><strong>Principle of Least Privilege:</strong> Read-only option for applications that don't need transaction access</li>
          <li><strong>Transparent Dialogs:</strong> Connection approval clearly states what permissions are being granted</li>
        </ul>

        <h2>Best Practices</h2>
        <ul>
          <li><strong>Use Default Connection:</strong> Most dApps should use the default read+transact connection</li>
          <li><strong>Request Read-Only When Appropriate:</strong> Use read-only for portfolio trackers and analytics tools</li>
          <li><strong>Handle Capability Expiration:</strong> Implement proper error handling for expired capabilities</li>
          <li><strong>Refresh Capabilities:</strong> Proactively refresh capabilities before they expire</li>
          <li><strong>User Education:</strong> Explain to users what permissions your dApp needs and why</li>
        </ul>

        <h2>Migration from Complex Systems</h2>
        <p>
          If you're migrating from a more complex permission system, the transition is straightforward:
        </p>
        <ul>
          <li><strong>Replace Complex Permissions:</strong> Map your existing permissions to either read+transact or read-only</li>
          <li><strong>Update UI Text:</strong> Use the simplified permission descriptions in your dApp</li>
          <li><strong>Test Both Modes:</strong> Ensure your dApp works with both connection types</li>
          <li><strong>Update Documentation:</strong> Reflect the simplified system in your user guides</li>
        </ul>

        <div className="not-prose mt-4">
          <Alert>
            <AlertTitle>Remember</AlertTitle>
            <AlertDescription>
              The goal is to make wallet connections as clear and secure as possible. The simplified capability system achieves this by reducing complexity while maintaining security.
            </AlertDescription>
          </Alert>
        </div>
      </div>
    </div>
  )
}
