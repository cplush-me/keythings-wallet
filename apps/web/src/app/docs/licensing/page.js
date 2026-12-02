export const metadata = {
  title: "Licensing — Keythings Docs",
  description: "Source-available license for Keythings code and documentation, plus the licenses of bundled dependencies.",
  alternates: { canonical: "/docs/licensing" },
}

export default function LicensingPage() {
  return (
    <div className="space-y-12">
      <header className="space-y-4">
        <p className="text-xs font-semibold uppercase tracking-[0.28em] text-foreground/60">Governance</p>
        <h1 className="text-4xl font-semibold tracking-tight text-foreground">Licensing</h1>
        <p className="text-lg text-foreground/80">
          The Keythings Wallet extension and supporting SDK code are distributed under the Keeta Token
          Network Community License (v1.0). The text below summarizes how that license applies to the
          source in <code>keythings-extension-wallet</code> and to this documentation set.
        </p>
      </header>

      <div className="docs-prose space-y-12">
        <section id="keeta-license">
          <h2>Keeta Token Network Community License</h2>
          <p>
            The repository is governed by the Keeta Token Network Community License. In brief, the license permits use,
            modification, and distribution of the code when the work aligns with the Keeta Token Network mission. It
            restricts running the software in ways that would compete with or devalue the Keeta network and prevents
            publishing forks as “official” Keeta products. No trademark or branding rights are transferred. The license
            is published by Keeta and may be updated; contributors are expected to follow the most recent version.
          </p>
          <p>
            <strong>Authoritative text:</strong> <a className="text-accent-gradient hover:underline" href="https://keeta.com/license.pdf" target="_blank" rel="noopener noreferrer">https://keeta.com/license.pdf</a>
          </p>
        </section>

        <section id="documentation">
          <h2>Documentation</h2>
          <p>
            This documentation inherits the same licensing terms as the wallet repository. You may reference the content
            for integration work, but derivative publications should clearly credit the Keeta team and indicate when
            content is modified.
          </p>
        </section>

        <section id="third-party">
          <h2>Third-Party Components</h2>
          <p>
            The wallet bundles open-source dependencies (React, Effect, Radix UI, the Keeta network client, etc.) and is
            built and tested with others (Vite, Vitest, Playwright). All retain their
            original licenses. Those licenses govern the respective packages; consult <code>package.json</code> and
            <code>LICENSE</code> files within <code>node_modules</code> for details. Nothing in the Keeta license alters
            third-party obligations.
          </p>
        </section>

        <section id="usage-guidelines">
          <h2>Usage Guidelines</h2>
          <ul>
            <li>Build on the codebase when contributions benefit the Keeta network or its broader ecosystem.</li>
            <li>Do not rebrand the wallet or claim official status without permission from the Keeta team.</li>
            <li>Respect the Keeta trademark and branding policies documented in the license.</li>
            <li>Reach out before deploying forks aimed at alternative or competing networks.</li>
          </ul>
        </section>

        <section id="contact">
          <h2>Questions</h2>
          <p>For licensing clarification or partnership discussions, contact the Keeta legal team.</p>
          <ul>
            <li><strong>Email:</strong> legal@keeta.com</li>
            <li><strong>GitHub:</strong> open an issue on the <code>keythings-extension-wallet</code> repository</li>
            <li><strong>Discord:</strong> <a href="https://discord.gg/keythings" className="text-accent-gradient hover:underline">Community server</a></li>
          </ul>
        </section>
      </div>
    </div>
  )
}