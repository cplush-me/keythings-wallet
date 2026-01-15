export const metadata = {
  title: "Contributor Quickstart — Keythings Wallet Docs",
  description: "Step-by-step workflow for contributors working on the Keythings Wallet extension and wallet-core.",
  alternates: { canonical: "/docs/contributing/contributor-quickstart" },
}

export default function ContributorQuickstartPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Contributor Quickstart</h1>
      <div className="docs-prose">
        <p>
          <em>
            A focused checklist for engineers contributing features or fixes to the Keythings Wallet monorepo.
          </em>
        </p>

        <h2>1. Read the essentials</h2>
        <ul>
          <li><code>README.md</code> — project overview, scripts, and CI expectations.</li>
          <li><code>CONTRIBUTING.md</code> — contribution guidelines and review expectations.</li>
          <li><code>SECURITY.md</code> — security policy, reporting process, and runbook.</li>
          <li>
            ADR index: <a href="/docs/developer/architecture-decisions" className="text-accent-gradient hover:underline">Architecture Decisions</a>.
          </li>
        </ul>

        <h2>2. Set up your environment</h2>
        <ol>
          <li>Clone the monorepo and run <code>bun install</code> at the root.</li>
          <li>Start the dev server with <code>bun run dev</code> and load the unpacked extension from <code>dist/</code> when needed.</li>
          <li>Verify you can run <code>bun run lint</code> without errors before making changes.</li>
        </ol>

        <h2>3. Implementing a change</h2>
        <ol>
          <li>Create a feature branch from <code>main</code>.</li>
          <li>Make focused commits; keep UI, background logic, and wallet-core changes logically separated.</li>
          <li>
            Prefer Zod for all new validation logic (inputs, RPC payloads, configuration, and external data). Avoid using
            <code>try/catch</code> as a validation mechanism.
          </li>
        </ol>

        <h2>4. Required checks before opening a PR</h2>
        <p>At minimum, run the following from the monorepo root:</p>
        <ul>
          <li><code>bun run lint</code></li>
          <li><code>bun run build</code> (run once per change set; re-run only if you fixed a build issue)</li>
          <li><code>bun audit</code></li>
        </ul>
        <p>
          For extensions to wallet-core or security-sensitive paths, also run:
        </p>
        <ul>
          <li><code>bun run test:unit</code></li>
          <li><code>bun run test:integration</code></li>
          <li><code>bun run test:e2e</code> (when you change flows that impact popup UX or approvals)</li>
          <li><code>bun run security</code> when modifying crypto, session, or capability logic.</li>
        </ul>

        <h2>5. Documenting decisions</h2>
        <ul>
          <li>
            When you change storage, network mapping, or permission behaviour, add or update an ADR under
            <code>docs/adr/</code> and reference it in your PR description.
          </li>
          <li>
            For smaller changes, update the relevant docs page in <code>keythings-docs</code> (for example, API reference or
            architecture map) to keep external docs aligned with behaviour.
          </li>
        </ul>

        <h2>6. Opening a pull request</h2>
        <ul>
          <li>Include a short summary of the change and the problem it solves.</li>
          <li>List the commands you ran (lint, build, tests, security) and their results.</li>
          <li>Link to any new or updated ADRs and docs pages.</li>
        </ul>
      </div>
    </div>
  )
}
