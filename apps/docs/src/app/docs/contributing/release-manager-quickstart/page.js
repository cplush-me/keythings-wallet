export const metadata = {
  title: "Release Manager Quickstart — Keythings Wallet Docs",
  description: "Checklist for preparing and shipping releases of the Keythings Wallet extension and wallet-core.",
  alternates: { canonical: "/docs/contributing/release-manager-quickstart" },
}

export default function ReleaseManagerQuickstartPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Release Manager Quickstart</h1>
      <div className="docs-prose">
        <p>
          <em>
            A guided checklist for engineers coordinating extension and wallet-core releases.
          </em>
        </p>

        <h2>1. Pre-release checks</h2>
        <p>Before cutting a release, ensure the main branch is green and that you can run the full pipeline locally:</p>
        <ul>
          <li><code>bun run lint</code></li>
          <li><code>bun run build</code> (once)</li>
          <li><code>bun run check:bundle</code></li>
          <li><code>bun tests/validation/validate-manifest.js</code></li>
          <li><code>bun run test:unit</code></li>
          <li><code>bun run test:integration</code></li>
          <li><code>bun run test:e2e</code></li>
          <li><code>bun run security</code> (or <code>bun run security:all</code> for a full pass)</li>
          <li><code>bun audit</code></li>
        </ul>

        <h2>2. Security &amp; ADR review</h2>
        <ul>
          <li>
            Review <code>SECURITY.md</code> and ensure the documented policy still matches implemented behaviour and
            current practices.
          </li>
          <li>
            Visit <a href="/docs/developer/architecture-decisions" className="text-accent-gradient hover:underline">Architecture Decisions</a> and skim recent ADRs for
            any changes that impact the release.
          </li>
          <li>
            Confirm that security-relevant changes (keys, storage, capability model, RPC surfaces) are covered by tests
            and documented ADRs.
          </li>
        </ul>

        <h2>3. Packaging and distribution</h2>
        <ul>
          <li>Build the extension bundle and verify <code>dist/manifest.json</code> matches MV3 constraints.</li>
          <li>Load the unpacked bundle in a fresh browser profile and perform a smoke test (unlock, connect dApp, send a
            transaction).</li>
          <li>For <code>@keetanetwork/wallet-core</code>, ensure Typedoc generation and publishing pipelines complete
            successfully.</li>
        </ul>

        <h2>4. Security fixes and advisories</h2>
        <ul>
          <li>
            When a release includes security fixes, follow the incident response and disclosure guidance in
            <code>SECURITY.md</code>.
          </li>
          <li>
            Prepare short release notes or advisories that describe the impact, affected components, and recommended
            upgrade paths.
          </li>
        </ul>

        <h2>5. Post-release</h2>
        <ul>
          <li>Monitor error reporting, logs, and user feedback channels for regressions.</li>
          <li>
            Capture any follow-up work (for example, additional ADRs or docs updates) in issues and schedule them for the
            next cycle.
          </li>
        </ul>
      </div>
    </div>
  )
}
