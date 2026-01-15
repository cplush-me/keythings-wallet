export const metadata = {
  title: "Getting Started — Keythings Wallet Docs",
  description: "Get up and running with Keythings Wallet in minutes. Complete installation and setup guide.",
  alternates: { canonical: "/docs/getting-started" },
}

import { Alert, AlertDescription } from "@/components/ui/alert"

export default function GettingStartedPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Getting Started Guide</h1>
      <div className="docs-prose">
        <p>
          <em>
            Welcome to Keythings Wallet! This guide will get you up and running with your secure wallet for the Keeta
            Network in just a few minutes.
          </em>
        </p>

        <h2>Prerequisites</h2>
        <p>Before you begin, make sure you have:</p>
        <ul>
          <li>A modern Chromium-based browser (Chrome, Edge, Brave, Opera)</li>
          <li>An internet connection</li>
        </ul>

        <h2>Step 1: Install Keythings Wallet</h2>
        <p>Install the Keythings Wallet extension from the Chrome Web Store:</p>
        <ol>
          <li>
            Navigate to the
            {" "}
            <a
              href="https://chromewebstore.google.com/detail/keythings-wallet/jhngbkboonmpephhenljbljnpffabloh"
              className="text-accent-gradient hover:underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              Keythings Wallet Chrome Web Store page
            </a>
          </li>
          <li>Click "Add to Chrome"</li>
          <li>Confirm the installation when prompted</li>
          <li>The Keythings Wallet icon will appear in your browser toolbar</li>
        </ol>

        <h2>Step 2: Set Up Your Wallet</h2>
        <p>Once installed, you'll need to create or restore a wallet:</p>

        <h3>Create a New Wallet</h3>
        <p>When you create a password, Keythings Wallet enforces strong requirements:</p>
        <ul>
          <li>At least 12 characters</li>
          <li>At least one lowercase letter</li>
          <li>At least one uppercase letter</li>
          <li>At least one number</li>
          <li>At least one symbol (non-letter, non-digit)</li>
        </ul>
        <p>For extra security, a password of 16 or more characters is recommended.</p>
        <ol>
          <li>Click the Keythings Wallet icon in your browser toolbar</li>
          <li>Click "Create New Wallet"</li>
          <li>Create a password that meets the requirements above</li>
          <li>Write down your recovery phrase and store it securely</li>
          <li>Confirm your recovery phrase by selecting words in the correct order</li>
          <li>Your wallet is now ready to use!</li>
        </ol>

        <h3>Restore from Recovery Phrase or Hex Seed</h3>
        <p>If you already have a Keeta-compatible wallet or backup:</p>
        <ol>
          <li>Click the Keythings Wallet icon</li>
          <li>Select "Restore Wallet"</li>
          <li>Enter your 12–24 word recovery phrase or a hex seed (for example, a 64-character hex string)</li>
          <li>Create a password that meets the requirements above</li>
          <li>Your existing wallet will be restored</li>
        </ol>

        <h2>Step 3: Understanding Your Wallet</h2>
        <p>Keythings Wallet provides a comprehensive interface for managing your Keeta assets:</p>

        <h3>Main Dashboard</h3>
        <ul>
          <li><strong>Tokens Tab:</strong> View all your token balances and manage holdings</li>
          <li><strong>Storage Tab:</strong> Access storage accounts and manage permissions</li>
          <li><strong>Activity Tab:</strong> Monitor transaction history and account activity</li>
          <li><strong>Certificates Tab:</strong> View and manage your on-chain certificates</li>
        </ul>

        <h3>Account Information</h3>
        <ul>
          <li><strong>Account Address:</strong> Your unique Keeta address for receiving funds</li>
          <li><strong>Network:</strong> Currently connected network (testnet/mainnet)</li>
          <li><strong>Balance:</strong> Total KTA balance and token holdings</li>
          <li><strong>Representative:</strong> Your chosen network representative for voting</li>
        </ul>

        <h3>Transaction Features</h3>
        <ul>
          <li><strong>Send Tokens:</strong> Transfer KTA or custom tokens to other addresses</li>
          <li><strong>Receive Tokens:</strong> Generate QR codes or share your address</li>
          <li><strong>Swap Tokens:</strong> Exchange tokens directly within the wallet</li>
          <li><strong>Create Tokens:</strong> Deploy new tokens on the Keeta network</li>
          <li><strong>Manage Permissions:</strong> Set access controls for your tokens</li>
        </ul>

        <h2>Step 4: Connect to dApps</h2>
        <p>Keythings Wallet integrates seamlessly with Keeta dApps using a simplified permission system:</p>

        <h3>Simplified Permission System</h3>
        <p>Keythings Wallet uses a streamlined two-tier permission system:</p>
        <ul>
          <li><strong>Default Connection (Read + Transact):</strong> Full access to view wallet data and send transactions</li>
          <li><strong>Read-Only Connection:</strong> Limited access to view wallet data only (for portfolio trackers, analytics tools)</li>
        </ul>

        <h3>Automatic Connection</h3>
        <p>When you visit a Keeta dApp:</p>
        <ol>
          <li>The dApp will prompt you to connect your wallet</li>
          <li>Select "Keythings Wallet" from the options</li>
          <li>Review the connection request dialog</li>
          <li>Approve to grant the requested permissions</li>
        </ol>

        <h3>Connection Approval Dialog</h3>
        <p>The wallet will show you exactly what permissions the dApp is requesting:</p>
        <ul>
          <li><strong>Full Access:</strong> "Allow localhost:3000 to send transactions and view your wallet data"</li>
          <li><strong>Read-Only:</strong> "Allow localhost:3000 to view your wallet data"</li>
        </ul>

        <h3>Manual Connection</h3>
        <p>Connect to dApps manually:</p>
        <ol>
          <li>Open the wallet extension</li>
          <li>Click "Connected Sites"</li>
          <li>Click "Connect to dApp"</li>
          <li>Enter the dApp's URL</li>
          <li>Approve the connection</li>
        </ol>

        <h2>Using the Activity Tab</h2>
        <p>The Activity tab provides detailed transaction history and account activity monitoring:</p>

        <h3>Understanding Activity Records</h3>
        <ul>
          <li><strong>Send Operations:</strong> Outgoing token transfers to other addresses</li>
          <li><strong>Receive Operations:</strong> Incoming token transfers from other addresses</li>
          <li><strong>Token Creation:</strong> New tokens deployed by your account</li>
          <li><strong>Network Fees:</strong> Transaction fees paid to the network</li>
          <li><strong>Token Creation Fees:</strong> Fees for deploying new tokens</li>
          <li><strong>Permission Updates:</strong> Changes to token access controls</li>
        </ul>

        <h3>Activity Features</h3>
        <ul>
          <li><strong>Real-time Updates:</strong> New transactions appear automatically</li>
          <li><strong>Detailed Information:</strong> View transaction amounts, recipients, and timestamps</li>
          <li><strong>Block Explorer Links:</strong> Click to view transactions on the Keeta explorer</li>
          <li><strong>Pagination:</strong> Load more history as needed</li>
          <li><strong>Search & Filter:</strong> Find specific transactions quickly</li>
        </ul>

        <h3>Transaction Details</h3>
        <p>Each activity record shows:</p>
        <ul>
          <li><strong>Operation Type:</strong> What kind of transaction occurred</li>
          <li><strong>Amount:</strong> Token amount involved in the transaction</li>
          <li><strong>Timestamp:</strong> When the transaction occurred</li>
          <li><strong>Block Hash:</strong> Link to view on the blockchain explorer</li>
          <li><strong>Token Information:</strong> Details about tokens involved</li>
        </ul>

        <h2>Security Best Practices</h2>
        <p>Keep your wallet secure:</p>

        <h3>Seed Phrase Security</h3>
        <ul>
          <li>Never share your seed phrase with anyone</li>
          <li>Store it offline in a secure location</li>
          <li>Consider using a hardware wallet for large amounts</li>
          <li>Test seed phrase recovery on a separate device first</li>
        </ul>

        <h3>Password Security</h3>
        <ul>
          <li>Use a strong, unique password (12+ characters)</li>
          <li>Enable biometric authentication if available</li>
          <li>Set up auto-lock after inactivity (5 minutes recommended)</li>
          <li>Never reuse passwords across services</li>
        </ul>

        <h3>Browser Security</h3>
        <ul>
          <li>Keep your browser updated</li>
          <li>Use HTTPS-only mode when available</li>
          <li>Be cautious of browser extensions from unknown sources</li>
          <li>Regularly review and revoke unused dApp connections</li>
        </ul>

        <h2>Troubleshooting</h2>
        <p>Common issues and solutions:</p>

        <h3>Extension not loading?</h3>
        <ul>
          <li>Check that Chrome extensions are enabled</li>
          <li>Try reloading the extension in chrome://extensions</li>
          <li>Restart your browser if issues persist</li>
        </ul>


        <h3>Transactions failing?</h3>
        <ul>
          <li>Ensure you have sufficient balance (including network fees)</li>
          <li>Check that you're on the correct network</li>
          <li>Review the transaction details in the approval dialog</li>
        </ul>

        <h2>Next Steps</h2>
        <p>Now that you're set up, explore:</p>
        <ul>
          <li>
            <a href="/docs/developer/integration" className="text-accent-gradient hover:underline">
              Integrate with dApps
            </a>
          </li>
          <li>
            <a href="/docs/developer/api-reference" className="text-accent-gradient hover:underline">
              API Reference
            </a>
          </li>
          <li>
            <a href="/docs/security" className="text-accent-gradient hover:underline">
              Security Guide
            </a>
          </li>
          <li>
            <a href="/docs/tutorials" className="text-accent-gradient hover:underline">
              Advanced Tutorials
            </a>
          </li>
          <li>
            <a
              href="https://docs.keeta.com/"
              className="text-accent-gradient hover:underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              Learn more about the Keeta Network
            </a>
          </li>
        </ul>

        <div className="not-prose mt-6">
          <Alert>
            <AlertDescription>
              Welcome to the Keeta ecosystem! You're now equipped with a secure, non-custodial wallet that puts you in complete control of your digital assets. Remember: your keys, your crypto, your control.
            </AlertDescription>
          </Alert>
        </div>
      </div>
    </div>
  )
}
