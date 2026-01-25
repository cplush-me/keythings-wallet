export const metadata = {
  title: "Contributing — Keythings Wallet Docs",
  description: "How to contribute to the Keythings Wallet extension and @keetanetwork/wallet-core monorepo.",
  alternates: { canonical: "/docs/contributing" },
}

export default function ContributingPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Contributing</h1>
      <div className="docs-prose">
        <p>
          <em>
            This page summarizes how to work on the open-source Keythings Wallet monorepo. For full details, read
            <code>CONTRIBUTING.md</code> and <code>CODE_OF_CONDUCT.md</code> in the repository.
          </em>
        </p>

        <h2>Scope</h2>
        <p>The monorepo contains:</p>
        <ul>
          <li>The Keythings Wallet browser extension under <code>src/</code>.</li>
          <li>The <code>@keetanetwork/wallet-core</code> library under <code>packages/wallet-core/</code>.</li>
        </ul>

        <h2>Getting started</h2>
        <ol>
          <li>Fork the repository and clone your fork locally.</li>
          <li>Install dependencies with <code>bun install</code> at the repo root.</li>
          <li>
            Run the baseline checks to verify your environment:
            <ul>
              <li><code>bun run lint</code></li>
              <li><code>bun run build</code> (run once to confirm a clean build)</li>
              <li><code>bun audit</code></li>
            </ul>
          </li>
        </ol>

        <h2>Role-based quick starts</h2>
        <h3>Contributors</h3>
        <p>
          For a more detailed walkthrough, see the{' '}
          <a href="/docs/contributing/contributor-quickstart" className="text-accent-gradient hover:underline">
            Contributor Quickstart
          </a>
          .
        </p>
        <ul>
          <li>Read <code>README.md</code>, <code>CONTRIBUTING.md</code>, and <code>SECURITY.md</code> in the monorepo.</li>
          <li>Set up the dev environment with <code>bun install</code> and <code>bun run dev</code>.</li>
          <li>
            For each change set, run:
            <ul>
              <li><code>bun run lint</code></li>
              <li><code>bun run build</code> (once; re-run only if you fix build errors)</li>
              <li><code>bun run test:unit</code> and <code>bun run test:integration</code> when touching core logic</li>
              <li><code>bun audit</code></li>
            </ul>
          </li>
          <li>
            When changing wallet architecture or security‑sensitive flows, consider adding or updating an ADR under
            <code>docs/adr/</code> in the monorepo.
          </li>
        </ul>

        <h3>Reviewers</h3>
        <p>
          For a focused review checklist, see the{' '}
          <a href="/docs/contributing/reviewer-quickstart" className="text-accent-gradient hover:underline">
            Reviewer Quickstart
          </a>
          .
        </p>
        <ul>
          <li>Skim the relevant ADRs in <code>docs/adr/</code> (for example, storage, network mapping, permission model).</li>
          <li>Confirm the author has run <code>bun run lint</code>, <code>bun run build</code> (once), and <code>bun audit</code>.</li>
          <li>
            For risky changes (key handling, RPC surfaces, capability tokens), ask for targeted tests and, where
            applicable, a short note in the PR description explaining threat model impact.
          </li>
          <li>
            Use the docs in <a href="/docs/security">/docs/security</a> and <a href="/docs/testing">/docs/testing</a> as
            checklists when reviewing security or testing changes.
          </li>
        </ul>

        <h3>Release managers</h3>
        <p>
          For end-to-end release guidance, see the{' '}
          <a href="/docs/contributing/release-manager-quickstart" className="text-accent-gradient hover:underline">
            Release Manager Quickstart
          </a>
          .
        </p>
        <ul>
          <li>
            Before a release, run the full pipeline defined in the monorepo README (lint, build, manifest validation,
            unit/integration/e2e tests, and <code>bun run security</code> or <code>bun run security:all</code>).
          </li>
          <li>Verify that <code>SECURITY.md</code> and the docs site security pages reflect any recent changes.</li>
          <li>Review recent ADRs to ensure architectural and security decisions are documented.</li>
          <li>
            Follow the incident response and disclosure guidance in <code>SECURITY.md</code> when a release contains
            security‑relevant fixes.
          </li>
        </ul>

        <h2>Development workflow</h2>
        <ul>
          <li>Create a feature branch from <code>main</code> for each change.</li>
          <li>Keep pull requests focused and well scoped.</li>
          <li>Prefer <strong>Effect Schema</strong> (or Zod where legacy dictates) for input, API, and configuration validation.</li>
          <li>Adhere to the <strong>No-Throw Policy</strong>: return `Effect` values for fallible operations.</li>
          <li>Avoid logging secrets such as mnemonics and private keys.</li>
        </ul>

        <h3>Before opening a pull request</h3>
        <p>At minimum, run:</p>
        <ul>
          <li><code>bun run lint</code></li>
          <li><code>bun run build</code> (once, unless you are fixing build issues)</li>
          <li><code>bun audit</code></li>
        </ul>
        <p>
          For deeper verification, follow the guidance in the root README to run unit, integration, e2e, and security
          suites.
        </p>

        <h2>Guidelines for changes</h2>
        <ul>
          <li>Keep TypeScript types strict; avoid <code>any</code> (enforced by linting).</li>
          <li>Use <strong>Effect Schema</strong> for validating external data and configuration.</li>
          <li>Use <code>Effect.gen</code> for async flows.</li>
          <li>Add or update tests alongside code changes whenever practical.</li>
        </ul>

        <h3>Updating @keetanetwork/wallet-core</h3>
        <ul>
          <li>Keep the public API surface small and composable.</li>
          <li>Document new APIs with clear names and usage notes.</li>
          <li>
            Ensure <code>packages/wallet-core</code> builds successfully, for example by running
            <code>bun run build</code> from the <code>packages/wallet-core</code> directory.
          </li>
        </ul>

        <h2>Reporting security issues</h2>
        <p>
          Do not report security vulnerabilities via public GitHub issues. Instead, follow the process described in
          <code>SECURITY.md</code> (for example, by emailing the security contact listed there).
        </p>
      </div>
    </div>
  )
}
