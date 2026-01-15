export const metadata = {
  title: "Using the Wallet | Keythings Wallet Docs",
  description: "Learn how to use Keythings Wallet for everyday tasks like sending, receiving, switching networks, managing identity, and cross-chain operations.",
  alternates: { canonical: "/docs/using-the-wallet" },
}
import Link from "next/link"

export default function UsingTheWalletPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Using the Wallet</h1>
      <div className="docs-prose">
        <p>
          <em>
            A practical guide to everyday workflows in Keythings Wallet: viewing balances, sending and receiving funds,
            managing identity (KYC), swapping tokens, and working with connected dApps.
          </em>
        </p>

        <h2>Wallet Overview</h2>
        <p>
          Keythings Wallet is a non-custodial browser extension for the Keeta Network. Once installed and set up, the
          popup interface surfaces all the information you need to monitor balances, review activity, and approve
          transactions.
        </p>

        <h3>Main Views</h3>
        <ul>
          <li>
            <strong>Tokens:</strong> See your base KTA balance and any additional tokens, with per-token symbols and
            decimals.
          </li>
          <li>
            <strong>Activity:</strong> Inspect historical transactions (send, receive, token mints, permission updates)
            with timestamps and explorer links.
          </li>
          <li>
            <strong>Networks:</strong> Quickly confirm which Keeta environment you are connected to (testnet, mainnet,
            or custom RPC).
          </li>
          <li>
            <strong>Connected Sites:</strong> Review which dApps currently have access to your wallet.
          </li>
        </ul>

        <h2>Identity Verification (KYC)</h2>
        <p>
          Version 0.5.0 introduces integrated Identity Verification to help you access regulated services on the Keeta Network.
        </p>
        <ol>
          <li>Navigate to the <strong>Certificates</strong> section in the wallet menu.</li>
          <li>Select <strong>Add Certificate</strong> to begin the flow.</li>
          <li>Choose your <strong>Country/Region</strong> from the supported list.</li>
          <li>Select a <strong>Verification Provider</strong> (e.g., Synaps, SumSub).</li>
          <li>Complete the verification steps on the provider&apos;s secure website.</li>
        </ol>
        <p>
          Once verified, your certificate will be issued on-chain. You can track the status (Pending, Completed) directly within the wallet.
          The wallet will automatically poll for updates, so you can close the popup and check back later.
        </p>

        <h2>Token Swaps</h2>
        <p>
          You can swap tokens directly within the wallet using the built-in FX aggregator, which finds the best rates across available liquidity pools.
        </p>
        <ol>
          <li>Click the <strong>Swap</strong> icon in the main dashboard action bar.</li>
          <li>Select the <strong>Sell</strong> token (paying) and the <strong>Buy</strong> token (receiving).</li>
          <li>Enter the amount you wish to swap. The wallet will automatically estimate the exchange rate and network fees.</li>
          <li>Review the quote and click <strong>Swap</strong> to confirm.</li>
        </ol>

        <h2>Cross-Chain Bridging (Anchor)</h2>
        <p>
          Keythings Wallet supports the <strong>Asset Movement Anchor</strong> protocol for bridging assets from other chains (like Base) to Keeta.
        </p>
        <h3>Depositing from Base</h3>
        <ol>
          <li>Go to the <strong>Receive</strong> tab.</li>
          <li>Switch to the <strong>Anchor (Base &lt;-&gt; KTA)</strong> sub-tab.</li>
          <li>You will see a deposit address specifically for bridging funds from the Base network.</li>
          <li>Send assets to this address from your Base wallet. The funds will be automatically bridged and credited to your Keeta account.</li>
        </ol>

        <h2>Storage Accounts</h2>
        <p>
          Developers and power users can create and manage specific Storage Accounts for dApp state or data persistence.
        </p>
        <h3>Creating Storage</h3>
        <ol>
          <li>Navigate to the <strong>Developer Tools</strong> section.</li>
          <li>Select <strong>Create Storage</strong>.</li>
          <li>Enter a Name and Description for the storage account.</li>
          <li>Configure permissions (e.g., <em>Public Access</em>, <em>Enable Deposits</em>, <em>Hold Balances</em>).</li>
          <li>Review the Operation Fee and confirm creation.</li>
        </ol>
        <p>
          Once created, you can manage the storage account&apos;s settings, view its balance, and update permissions from the <strong>Manage Storage</strong> view.
        </p>

        <h2>Viewing Balances</h2>
        <p>
          The <strong>Tokens</strong> tab shows your balances in human-readable units. You can:
        </p>
        <ul>
          <li>See total KTA and token balances for the selected account.</li>
          <li>Drill into an asset to view its on-chain metadata (symbol, decimals, description).</li>
          <li>Click through to the Keeta explorer for the backing account or token address.</li>
        </ul>

        <h2>Receiving Funds</h2>
        <ol>
          <li>Open Keythings Wallet from the browser toolbar.</li>
          <li>Ensure the <strong>Network</strong> is set to the environment you expect (e.g. testnet).</li>
          <li>From the main account view, click <strong>Receive</strong>.</li>
          <li>Copy your account address or use the QR code to share it.</li>
          <li>Provide this address to the sender or dApp initiating the transfer.</li>
        </ol>
        <p>
          Funds sent to the wrong network (for example, mainnet vs testnet) will not appear in the same account view.
          Always double-check the network before sharing your address.
        </p>

        <h2>Sending Funds</h2>
        <ol>
          <li>Open the wallet and confirm you are unlocked.</li>
          <li>Navigate to the <strong>Send</strong> flow from the Tokens or Activity tab.</li>
          <li>Enter the recipient&apos;s Keeta address carefully. Avoid copy-paste from untrusted sources.</li>
          <li>Select the token to send and enter the amount.</li>
          <li>Review the estimated network fee and total.</li>
          <li>Confirm the transaction in the approval modal.</li>
        </ol>
        <p>
          After approval, the transaction moves into a pending state and then settles once included on-chain. You can
          track status and finality from the <strong>Activity</strong> tab and the Keeta explorer.
        </p>

        <h2>Switching Networks</h2>
        <p>
          Keythings Wallet supports multiple Keeta environments (such as testnet and mainnet). To switch:
        </p>
        <ol>
          <li>Open the wallet and locate the current network name in the header.</li>
          <li>Click the network selector.</li>
          <li>Choose the desired network (for example, <strong>Testnet</strong> while developing).</li>
        </ol>
        <p>
          The account address can be network-specific depending on your configuration. Balances and activity will update
          to reflect the newly selected network.
        </p>

        <h2>Managing Connected dApps</h2>
        <p>
          dApps connect to the wallet through a simplified permission system. Each site receives capabilities that define
          whether it can read wallet data, send transactions, or both.
        </p>

        <h3>Review Existing Connections</h3>
        <ol>
          <li>Open Keythings Wallet.</li>
          <li>Navigate to <strong>Connected Sites</strong> or the equivalent section in the settings menu.</li>
          <li>
            For each origin, review whether it has <strong>read-only</strong> access or full <strong>read + transact</strong>
            permissions.
          </li>
          <li>Revoke access for any site you no longer use or trust.</li>
        </ol>

        <h3>Connecting to a New dApp</h3>
        <ol>
          <li>Open the dApp in a supported browser (for example, <code>http://localhost:3000</code> in development).</li>
          <li>Click its <strong>Connect Wallet</strong> button.</li>
          <li>When Keythings Wallet pops up, carefully read the permissions being requested.</li>
          <li>
            Approve or reject the connection. If you are unsure, choose read-only or cancel and investigate the dApp
            further.
          </li>
        </ol>

        <h2>Understanding Activity</h2>
        <p>
          The <strong>Activity</strong> tab acts as your ledger inside the wallet. For each item you can typically see:
        </p>
        <ul>
          <li>Whether the operation sent or received tokens, or performed some other action.</li>
          <li>The token amounts and any associated fees.</li>
          <li>Timestamps and a link to the corresponding Keeta block(s).</li>
        </ul>
        <p>
          For long histories, the wallet paginates results so you can load more activity on demand without impacting
          performance.
        </p>

        <h2>Safety Checklist</h2>
        <ul>
          <li>Keep your browser and the Keythings extension updated.</li>
          <li>Lock the wallet when stepping away from your machine.</li>
          <li>Double-check recipient addresses and networks before sending.</li>
          <li>Periodically review and prune connected dApps.</li>
          <li>Never share your seed phrase or private keys with anyone the wallet team will never ask for them.</li>
        </ul>

        <h2>Next Steps</h2>
        <ul>
          <li>
            New to Keeta? Review the <Link href="/docs/introduction" className="text-accent-gradient hover:underline">Introduction</Link>{" "}
            for a high-level overview.
          </li>
          <li>
            Interested in building on top of your wallet? Continue to the{" "}
            <Link href="/docs/developer/integration" className="text-accent-gradient hover:underline">Integration Guide</Link>.
          </li>
          <li>
            Want to strengthen your setup? Read the{" "}
            <Link href="/docs/security" className="text-accent-gradient hover:underline">Security Overview</Link>.
          </li>
        </ul>
      </div>
    </div>
  )
}
