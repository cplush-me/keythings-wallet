export const metadata = {
  title: "Testing & Assurance — Keythings Wallet Docs",
  description: "Overview of testing and security assurance suites for the Keythings Wallet monorepo.",
  alternates: { canonical: "/docs/testing" },
}
import Link from "next/link"

export default function TestingOverviewPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Testing &amp; Assurance</h1>
      <div className="docs-prose">
        <p>
          <em>
            Keythings Wallet ships with a comprehensive set of tests and security suites. This page explains how they
            fit together and where to find deeper docs.
          </em>
        </p>

        <h2>Core test commands</h2>
        <p>From the monorepo root, the README documents the main commands:</p>
        <ul>
          <li>
            <code>bun run test</code> — runs unit, integration, e2e, manifest validation, and all security
            suites together.
          </li>
          <li><code>bun vitest run</code> — unit tests via Vitest (fast, watch mode with <code>--watch</code>).</li>
          <li><code>bun run test:e2e</code> — Playwright-based end-to-end tests for the extension.</li>
          <li><code>bun run lint</code> — static analysis and linting.</li>
          <li><code>bun run typecheck</code> — TypeScript type checking.</li>
          <li><code>bun run build</code> — production build (run once per change set).</li>
          <li>
            <code>bun run security</code> — primary security entrypoint; runs all security suites (via
            <code>security:all</code>) followed by <code>bun audit</code> for dependency vulnerabilities.
          </li>
          <li>
            <code>bun run security:all</code> — runs <code>security:comprehensive</code>, <code>security:advanced</code>,
            <code>security:crypto</code>, <code>security:ui</code>, and <code>security:fuzz</code> without the audit step.
          </li>
          <li>
            <code>bun run security:comprehensive</code> — comprehensive fuzzing, secret input, and wallet
            property-based security suites.
          </li>
          <li>
            <code>bun run security:advanced</code> — advanced differential, mutation, chaos, timing, and
            side-channel tests for wallet internals.
          </li>
        </ul>

        <h2>Security-focused suites</h2>
        <p>
          The docs in this section go into detail on specialized security testing. See the following pages for
          full breakdowns, code excerpts, and example findings:
        </p>
        <ul>
          <li><Link href="/docs/testing/cryptographic">Cryptographic Security Testing</Link></li>
          <li><Link href="/docs/testing/fuzz-testing">Fuzz Testing</Link></li>
          <li><Link href="/docs/testing/ui-ux">UI/UX Security Testing</Link></li>
          <li><Link href="/docs/testing/advanced-security">Advanced Security Testing</Link></li>
          <li><Link href="/docs/testing/builder-transaction">Builder &amp; Transaction Security</Link></li>
          <li><Link href="/docs/testing/session-secret-lifecycle">Session Secret Lifecycle Security</Link></li>
          <li><Link href="/docs/testing/data-exfiltration">Data Exfiltration &amp; Non-Custodial Assurance</Link></li>
          <li><Link href="/docs/testing/security-report">Latest Security Report</Link></li>
        </ul>

        <h2>Who should use these suites?</h2>
        <ul>
          <li>
            <strong>dApp developers</strong> — run unit, integration, and e2e tests when you integrate with the
            extension.
          </li>
          <li>
            <strong>Enterprise integrators</strong> — run the full <code>bun run test</code> flow before rolling out to
            production fleets. Use <code>bun run security</code> when you want a dedicated security pass that includes
            all suites and the dependency audit, or the more granular <code>security:*</code> commands for focused runs.
          </li>
          <li>
            <strong>Security auditors</strong> — review the specialized testing docs and the latest security report for
            evidence and coverage.
          </li>
        </ul>
      </div>
    </div>
  )
}
