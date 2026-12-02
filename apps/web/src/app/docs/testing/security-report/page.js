import CodeBlock from "@/shared/ui/CodeBlock"
import Link from "next/link"

export const metadata = {
  title: "Latest Security Report | Keythings Documentation",
  description: "Summary of recent automated security testing for the Keythings Wallet.",
}

export default function SecurityReportPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Latest Security Report</h1>
      <div className="docs-prose">
        <p>
          <em>
            This page summarises how to interpret the most recent full run of the automated security test suites for
            the Keythings Wallet monorepo.
          </em>
        </p>

        <h2>Executive summary</h2>
        <div className="rounded-xl border border-hairline bg-white/5 p-6">
          <p>
            The monorepo is exercised by unit, integration, end-to-end and several security-focused test suites. These
            suites are designed to surface issues in cryptographic operations, input validation, UI security,
            builder-based transaction flows, session secret handling, and data exfiltration risks.
          </p>
          <p>
            Critical and high-severity findings from these suites are treated as release blockers. Medium and
            low-severity findings are tracked in the issue tracker and addressed as part of normal engineering work.
            This report should be read as an engineering artefact that documents coverage and known residual risk,
            not as a guarantee that no weaknesses exist.
          </p>
        </div>

        <h3>Current run snapshot</h3>
        <p>
          The most recent full run of <code>bun run security:all</code> completed successfully with no
          critical or high-severity findings reported by the automated suites. Any medium or lower-severity
          observations are recorded in the command-line JSON summaries and tracked through the normal issue
          management process.
        </p>

        <h2>Suites included in a full security run</h2>
        <p>
          A complete security run typically invokes the following from the monorepo root:
        </p>
        <CodeBlock
          language="bash"
          code={[
            "# From keythings-monorepo/",
            "bun run security:all",
            "",
            "# Equivalent to:",
            "bun run security:comprehensive  # fuzzing, secret input tests, builder/session/data-exfil suites",
            "bun run security:advanced       # differential, mutation, chaos, timing, memory, side-channel tests",
            "bun run security:crypto         # cryptographic security tests",
            "bun run security:ui             # UI/UX security tests",
            "bun run security:fuzz           # token amount fuzzing suite",
          ].join("\n")}
        />

        <p>
          Depending on context, additional runs may include <code>bun run security:memory-safe</code> (for focused
          memory-leak detection) and <code>bun run security:pentest</code> (for retire.js and OWASP ZAP-based
          penetration testing).
        </p>

        <h2>Interpreting findings by severity</h2>
        <p>
          All suites report findings with a normalised severity scale. The table below describes how these levels are
          intended to be interpreted:
        </p>
        <table className="docs-table">
          <thead>
            <tr>
              <th>Severity</th>
              <th>Meaning</th>
              <th>Typical action</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Critical</strong></td>
              <td>Exploitable issue that can lead to loss of funds, keys, or complete compromise.</td>
              <td>Block releases; fix immediately; consider emergency patch and coordinated disclosure.</td>
            </tr>
            <tr>
              <td><strong>High</strong></td>
              <td>Serious weakness with practical impact on confidentiality, integrity, or availability.</td>
              <td>Prioritise in the current iteration; no production rollout until resolved or mitigated.</td>
            </tr>
            <tr>
              <td><strong>Medium</strong></td>
              <td>Issue with meaningful risk or defence-in-depth implications, but with constraints on exploitation.</td>
              <td>Track in the backlog; schedule remediation; consider configuration changes as interim mitigation.</td>
            </tr>
            <tr>
              <td><strong>Low</strong></td>
              <td>Minor issue, hard to exploit or with limited security impact (for example logging or ergonomics).</td>
              <td>Address when touching nearby code or as part of periodic hardening work.</td>
            </tr>
            <tr>
              <td><strong>Info</strong></td>
              <td>Observation that is useful for audit or tuning but does not represent a vulnerability.</td>
              <td>Use for monitoring, documentation, and to guide future test improvements.</td>
            </tr>
          </tbody>
        </table>

        <h2>Per-suite coverage</h2>
        <p>
          The main security suites exercise different parts of the system:
        </p>
        <ul>
          <li>
            <strong>Comprehensive security runner</strong> (<code>security:comprehensive</code>) &mdash; combines fuzzing
            of numeric parsing and secret inputs with dedicated suites for builder/transaction security, session secret
            lifecycle, and data exfiltration / non-custodial guarantees.
          </li>
          <li>
            <strong>Advanced security suite</strong> (<code>security:advanced</code>) &mdash; applies differential
            testing, mutation testing, chaos engineering, timing analysis, memory-safety checks, and side-channel
            analysis to wallet internals.
          </li>
          <li>
            <strong>Cryptographic security tests</strong> (<code>security:crypto</code>) &mdash; focus on entropy
            quality, mnemonic generation and validation, key-generation uniqueness, and protocol-level consistency with
            the Keeta SDK.
          </li>
          <li>
            <strong>UI/UX security tests</strong> (<code>security:ui</code>) &mdash; target UI injection, clickjacking,
            button and form manipulation, UI timing behaviour, memory usage of interactive components, and
            accessibility-related security.
          </li>
          <li>
            <strong>Token amount fuzzing</strong> (<code>security:fuzz</code>) &mdash; performs property-based,
            strategic, and random ASCII fuzzing of decimal amount parsing and normalisation.
          </li>
        </ul>

        <h2>Running the suites locally</h2>
        <p>
          To reproduce the latest security run on a local workstation, execute:
        </p>
        <CodeBlock
          language="bash"
          code={[
            "# Full security run (may take several minutes)",
            "bun run security:all",
            "",
            "# Or run a specific suite, for example:",
            "bun run security:advanced",
            "bun run security:crypto",
            "bun run security:ui",
            "bun run security:fuzz",
          ].join("\n")}
        />
        <p>
          The CLI output from these commands includes a JSON summary of findings, with per-severity and per-suite
          counts. When publishing a formal written report, copy the actual numbers from the most recent run rather than
          re-entering them by hand.
        </p>

        <h2>Using this report in reviews and audits</h2>
        <p>
          For internal reviews and external audits, this page should be read together with:
        </p>
        <ul>
          <li>
            The <Link href="/docs/testing">Testing &amp; Assurance overview</Link>, which documents core test commands and
            links to per-suite documentation.
          </li>
          <li>
            The <Link href="/docs/security/auditor-guide">External Audit Guide</Link>, which explains how auditors can run
            the suites independently and how to interpret coverage diagrams.
          </li>
          <li>
            CI/CD logs and artefacts associated with <code>security:all</code> and <code>security:pentest</code>
            workflows.
          </li>
        </ul>
        <p>
          Together, these artefacts provide a traceable record of how security testing is performed, what it covers, and
          how findings are triaged and remediated over time.
        </p>
      </div>
    </div>
  )
}
