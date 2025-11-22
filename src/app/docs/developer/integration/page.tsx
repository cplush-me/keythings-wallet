export const metadata = {
  title: 'Integration Guide — Keythings Wallet Docs',
  description:
    'Build Keeta-enabled dApps with the Keythings Wallet provider and capability model.',
  alternates: { canonical: '/docs/developer/integration' },
};

export default function IntegrationGuidePage() {
  return (
    <div className="prose prose-invert max-w-3xl">
      <h1>Keythings Wallet Integration Guide</h1>
      <p>
        This guide shows how to connect a dApp to the Keythings Wallet browser extension
        and use the Keeta capability model safely.
      </p>
      <section>
        <h2>1. Concepts</h2>
        <ul>
          <li>
            <strong>Provider</strong>
            <span>
              {' '}
              Injected object that exposes Keeta RPC methods (connect, send, sign,
              capabilities).
            </span>
          </li>
          <li>
            <strong>Capability token</strong>
            <span>
              {' '}
              Signed token issued by the wallet that describes what the origin is
              allowed to do (e.g. read state, submit transactions).
            </span>
          </li>
          <li>
            <strong>Non-custodial</strong>
            <span>
              {' '}
              The wallet signs on the user's device. Your backend never receives
              private keys.
            </span>
          </li>
        </ul>
      </section>
      <section>
        <h2>2. Basic Setup</h2>
        <ol>
          <li>
            Install the Keythings Wallet extension in your browser (testnet or
            mainnet).
          </li>
          <li>
            Serve your dApp over HTTPS (or <code>http://localhost:3000</code> for
            local development).
          </li>
          <li>
            Ensure the dApp origin is allowed in the wallet's configuration if a
            custom allowlist is enabled.
          </li>
        </ol>
      </section>
      <section>
        <h2>3. Detecting the Provider</h2>
        <p>
          The provider is injected into the page context when the extension loads.
          Your dApp should wait for it before making calls.
        </p>
        <pre>
          <code>{`function getKeetaProvider() {
  if (typeof window === 'undefined') return null;
  const anyWindow = window as unknown as { keeta?: unknown };
  return anyWindow.keeta ?? null;
}`}</code>
        </pre>
      </section>
      <section>
        <h2>4. Requesting Connection</h2>
        <p>
          A typical connect flow asks the wallet for an account and a capability
          bundle in response to a user action (e.g. &quot;Connect&quot; button).
        </p>
        <pre>
          <code>{`async function connectWallet() {
  const keeta = getKeetaProvider();
  if (!keeta) throw new Error('Keythings Wallet provider not found');

  // Exact method names are defined by the inpage provider
  const result = await keeta.request({
    method: 'keeta_connect',
    params: [{ capabilities: ['read', 'transact'] }],
  });

  // result typically includes an account address and capability token
  return result;
}`}</code>
        </pre>
      </section>
      <section>
        <h2>5. Sending a Transaction</h2>
        <p>
          After you receive a capability token, you can send transactions by
          building a payload and delegating signing to the wallet.
        </p>
        <pre>
          <code>{`async function sendTokens(to, amountRaw, tokenAddress, capabilityToken) {
  const keeta = getKeetaProvider();
  if (!keeta) throw new Error('Keythings Wallet provider not found');

  const tx = {
    to,
    amount: amountRaw, // string or hex; your dApp is responsible for decimals
    token: tokenAddress,
  };

  const result = await keeta.request({
    method: 'keeta_send',
    params: [tx, capabilityToken],
  });

  return result; // often a transaction hash or receipt object
}`}</code>
        </pre>
      </section>
      <section>
        <h2>6. Capability Lifecycle</h2>
        <ul>
          <li>
            <strong>Grant</strong>
            <span>
              {' '}
              User approves a set of capabilities for your origin (e.g.
              <code>['read', 'transact']</code>).
            </span>
          </li>
          <li>
            <strong>Store</strong>
            <span>
              {' '}
              You may cache the capability token in your dApp storage, but never
              share it with other origins.
            </span>
          </li>
          <li>
            <strong>Refresh</strong>
            <span>
              {' '}
              Tokens can expire or be revoked; handle provider errors by asking the
              user to reconnect.
            </span>
          </li>
        </ul>
      </section>
      <section>
        <h2>7. Next Steps</h2>
        <ul>
          <li>Integrate history and balance views using the wallet-core APIs.</li>
          <li>
            Add explicit error handling around all provider calls and surface clear
            messages to users.
          </li>
          <li>
            Read the security documentation to understand capability tokens and
            origin isolation.
          </li>
        </ul>
      </section>
    </div>
  );
}
