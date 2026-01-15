export const metadata = {
  title: "Reviewer Quickstart — Keythings Wallet Docs",
  description: "Checklist for reviewing changes to the Keythings Wallet extension and wallet-core.",
  alternates: { canonical: "/docs/contributing/reviewer-quickstart" },
}

export default function ReviewerQuickstartPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Reviewer Quickstart</h1>
      <div className="docs-prose">
        <p>
          <em>
            A compact checklist for engineers reviewing pull requests in the Keythings Wallet monorepo.
          </em>
        </p>

        <h2>1. Before you review</h2>
        <ul>
          <li>Skim the PR description and linked issues to understand the scope.</li>
          <li>
            Open the ADR index at <a href="/docs/developer/architecture-decisions" className="text-accent-gradient hover:underline">Architecture Decisions</a> and check
            whether any existing ADRs apply to this area.
          </li>
          <li>Confirm the change does not contradict existing ADRs without an explicit update.</li>
        </ul>

        <h2>2. Baseline checks</h2>
        <p>Verify that the author has run, and passed, at least:</p>
        <ul>
          <li><code>bun run lint</code></li>
          <li><code>bun run build</code> (once for the change set)</li>
          <li><code>bun audit</code></li>
        </ul>

        <h2>3. Deeper checks for risky changes</h2>
        <p>For changes that touch keys, RPC surfaces, capability tokens, or storage:</p>
        <ul>
          <li>
            Ask the author to run targeted tests (for example, <code>bun run test:unit</code>, <code>bun run test:integration</code>,
            <code>bun run test:e2e</code>, and <code>bun run security</code> where appropriate).
          </li>
          <li>
            Use <a href="/docs/security" className="text-accent-gradient hover:underline">Security Overview</a> and
            <a href="/docs/testing" className="text-accent-gradient hover:underline">Testing &amp; Assurance</a> as
            checklists for questions to ask.
          </li>
          <li>
            Confirm any new validation paths use Zod schemas rather than <code>try/catch</code>-based checks.
          </li>
        </ul>

        <h2>4. Code and docs alignment</h2>
        <ul>
          <li>Ensure new or changed behaviour is reflected in relevant docs pages (architecture, API reference, security).</li>
          <li>
            For significant changes, check that a new or updated ADR exists in <code>docs/adr/</code> and is linked from the
            PR description.
          </li>
        </ul>

        <h2>5. Review outcomes</h2>
        <ul>
          <li>Request changes when behaviour is unclear, untested, or under-documented.</li>
          <li>
            Approve when the change is well scoped, tests are in place, linters and builds are clean, and docs/ADRs are
            updated.
          </li>
        </ul>
      </div>
    </div>
  )
}
