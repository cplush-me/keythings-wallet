export const metadata = {
  title: "Troubleshooting & FAQ — Keythings Wallet Docs",
  description: "Resolve common issues with Keythings Wallet and understand typical error conditions.",
  alternates: { canonical: "/docs/troubleshooting" },
}

export default function TroubleshootingPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Troubleshooting &amp; FAQ</h1>
      <div className="docs-prose">
        <p>
          <em>
            Common issues and quick fixes for installing, unlocking, and using Keythings Wallet.
          </em>
        </p>

        <h2>Extension issues</h2>
        <h3>Extension icon missing</h3>
        <ul>
          <li>Open <code>chrome://extensions</code> and confirm Keythings Wallet is installed and enabled.</li>
          <li>Pin the extension via the browser’s extension menu (puzzle icon).</li>
          <li>Restart the browser if the icon still does not appear.</li>
        </ul>

        <h3>Blank or unresponsive popup</h3>
        <ul>
          <li>Update your browser to the latest stable version.</li>
          <li>Temporarily disable other extensions that modify pages or block scripts.</li>
          <li>Toggle Keythings Wallet off/on in <code>chrome://extensions</code>.</li>
        </ul>

        <h2>Unlock &amp; recovery</h2>
        <h3>Wrong password</h3>
        <ul>
          <li>Check Caps Lock / keyboard layout.</li>
          <li>
            After repeated failures, the wallet intentionally slows additional attempts to resist brute-force attacks —
            wait for the delay to expire before trying again.
          </li>
        </ul>

        <h3>Lost password</h3>
        <ul>
          <li>
            If you still have your seed phrase, install a fresh copy of the extension and choose <strong>Restore
            Wallet</strong>.
          </li>
          <li>
            If you have lost both password and seed phrase, funds controlled by that wallet cannot be recovered by the
            Keythings team.
          </li>
        </ul>

        <h2>Transactions</h2>
        <h3>Transaction stuck as pending</h3>
        <ul>
          <li>Open the item in the <strong>Activity</strong> tab and follow the link to the Keeta explorer.</li>
          <li>Confirm you are on the correct network (testnet vs mainnet).</li>
          <li>Wait a few minutes and refresh; history is loaded in pages to keep the UI responsive.</li>
        </ul>

        <h3>Transaction failed</h3>
        <ul>
          <li>Verify your balance covers the transfer amount plus network fees.</li>
          <li>Ensure the recipient address is correct for the selected network.</li>
          <li>If using a dApp, review its documentation for additional requirements.</li>
        </ul>

        <h2>dApp connectivity</h2>
        <h3>dApp cannot detect the wallet</h3>
        <ul>
          <li>Confirm the extension is installed and unlocked.</li>
          <li>Reload the dApp after installing or updating Keythings Wallet.</li>
          <li>
            In development, host the dApp on <code>http://localhost:3000</code> or another allowed origin from the
            integration docs.
          </li>
        </ul>

        <h3>dApp says you are not connected</h3>
        <ul>
          <li>Open the wallet and check <strong>Connected Sites</strong>.</li>
          <li>Reconnect the origin if it was previously removed.</li>
          <li>Approve any new capability requests the dApp legitimately needs.</li>
        </ul>

        <h2>Security warnings</h2>
        <p>
          If the wallet shows a risk warning for a transaction or dApp:
        </p>
        <ul>
          <li>Verify the dApp URL, smart contract, and documentation.</li>
          <li>Reject the request if anything looks suspicious.</li>
        </ul>

        <h2>Need more help?</h2>
        <ul>
          <li>Check the main README and SECURITY policy in the open-source repository.</li>
          <li>
            For suspected vulnerabilities, follow the process in the security policy instead of opening a public issue.
          </li>
        </ul>
      </div>
    </div>
  )
}
