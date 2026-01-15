import CodeBlock from "@/shared/ui/CodeBlock"
import Link from "next/link"

export const metadata = {
  title: "Data Exfiltration & Non-Custodial Assurance | Keythings Documentation",
  description:
    "Security tests that verify mnemonics and seeds are never leaked over the network or logs, preserving non-custodial guarantees.",
}

export default function DataExfiltrationSecurityPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Data Exfiltration &amp; Non-Custodial Assurance</h1>
      <div className="docs-prose">
        <p>
          <em>
            Ensures that Keythings Wallet never leaks mnemonics or seeds through network requests or logging, even during
            session lifecycle operations.
          </em>
        </p>

        <h2>Overview</h2>
        <p>
          This suite enforces the wallet's <strong>zero-custody</strong> design by checking that:
        </p>
        <ul>
          <li>
            No network request bodies contain mnemonics, seed hex, or related identifiers during session save/lock flows.
          </li>
          <li>
            <code>secureLogger</code> never logs mnemonics or seeds, even when clearing or migrating sessions.
          </li>
        </ul>
        <p>
          In combination with the internal non-custodial architecture, these checks provide defence against a common class
          of crypto wallet attacks: <strong>seed exfiltration</strong> via telemetry, logs, or background sync.
        </p>

        <h2>Running the Tests</h2>
        <CodeBlock
          language="bash"
          code={[
            "# From keythings-monorepo root",
            "# Run as part of the comprehensive security suite:",
            "bun run security:comprehensive",
            "",
            "# Or run this suite directly:",
            "bun tests/security/suites/data-exfiltration-tests.ts",
          ].join("\n")}
        />

        <h2>1. Network Exfiltration Test</h2>
        <p>
          The network leak test monkey-patches <code>fetch</code> to capture request bodies during a typical
          save/lock lifecycle, then asserts that no secret material appears in the captured payloads.
        </p>
        <CodeBlock
          language="ts"
          code={[
            "async function runNetworkLeakTest(): Promise<void> {",
            "  const { sessionController } = await import('../../../src/background/session-controller')",
            "  const capturedBodies: unknown[] = []",
            "",
            "  globalThis.fetch = (async (_input, init?: RequestInit) => {",
            "    if (init?.body) capturedBodies.push(init.body)",
            "    return new Response('ok')",
            "  }) as typeof fetch",
            "",
            "  await sessionController.saveSession('keeta_address', 'test', 'deadbeef', 'test mnemonic', 'wallet-id')",
            "  await sessionController.lockSession()",
            "",
            "  const asJson = JSON.stringify(capturedBodies)",
            "  assert(!/mnemonic/i.test(asJson), 'Network body should not contain mnemonic')",
            "  assert(!/deadbeef/i.test(asJson), 'Network body should not contain seed hex')",
            "",
            "  recordFinding({",
            "    area: 'Non-Custodial',",
            "    name: 'No obvious secrets sent via fetch bodies in session lifecycle flow',",
            "    severity: 'info',",
            "  })",
            "}",
          ].join("\n")}
        />
        <p>
          <strong>Vulnerability detected:</strong> Any occurrence of <code>mnemonic</code> or seed markers in network
          payloads would indicate that secrets are being transmitted off-device, violating non-custodial guarantees.
        </p>
        <p>
          <strong>Severity:</strong> Secret exfiltration over the network would be <strong>critical</strong> severity. A
          clean run is recorded as <strong>info</strong> to document evidence that no obvious secrets are transmitted.
        </p>

        <h2>2. Logger Exfiltration Test</h2>
        <p>
          The logger test ensures <code>secureLogger.warn</code> remains safe even when warnings include session context.
          It monkey-patches the logger to collect messages during <code>clearSession</code> and scans them for leaked
          mnemonics or seeds.
        </p>
        <CodeBlock
          language="ts"
          code={[
            "async function runLoggerLeakTest(): Promise<void> {",
            "  const { sessionController } = await import('../../../src/background/session-controller')",
            "  const originalWarn = secureLogger.warn.bind(secureLogger)",
            "  const captured: string[] = []",
            "",
            "  ;(secureLogger as any).warn = (...args: unknown[]) => {",
            "    captured.push(args.map((arg) => String(arg)).join(' '))",
            "    (originalWarn as unknown as (...args: unknown[]) => void).apply(secureLogger, args)",
            "  }",
            "",
            "  await sessionController.clearSession()",
            "  const joined = captured.join('\n')",
            "",
            "  if (/mnemonic/i.test(joined) || /seed/i.test(joined)) {",
            "    recordFinding({",
            "      area: 'Non-Custodial',",
            "      name: 'Secrets appeared in secureLogger output',",
            "      severity: 'high',",
            "    })",
            "  } else {",
            "    recordFinding({",
            "      area: 'Non-Custodial',",
            "      name: 'No mnemonics or seeds in secureLogger warnings for clearSession flow',",
            "      severity: 'low',",
            "    })",
            "  }",
            "}",
          ].join("\n")}
        />
        <p>
          <strong>Vulnerabilities detected:</strong> Logging seed phrases, partial mnemonics, or derived keys into
          persistent logs, developer consoles, or monitoring systems.
        </p>
        <p>
          <strong>Severity:</strong> Any appearance of seed or mnemonic material in logs is <strong>high</strong> severity
          due to the risk of offline compromise or log exfiltration.
        </p>

        <h2>Vulnerability Classes &amp; Severity</h2>
        <table className="docs-table">
          <thead>
            <tr>
              <th>Check</th>
              <th>Vulnerability</th>
              <th>Severity</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Network exfiltration</td>
              <td>Secrets present in HTTP request bodies during session lifecycle</td>
              <td>Critical</td>
            </tr>
            <tr>
              <td>Logger exfiltration</td>
              <td>Secrets written to logs via secureLogger</td>
              <td>High</td>
            </tr>
          </tbody>
        </table>

        <h2>Research &amp; References</h2>
        <p>
          These checks are aligned with broader guidance on sensitive data exposure and secure logging:
        </p>
        <ul>
          <li>
            <strong>Sensitive Data Exposure:</strong> The
            {" "}
            <a
              href="https://owasp.org/www-project-top-ten/2017/A3_2017-Sensitive_Data_Exposure"
              target="_blank"
              rel="noreferrer"
            >
              OWASP Top 10 A3: Sensitive Data Exposure
            </a>
            {" "}
            highlights how secrets leaked over transport or at rest can lead directly to account takeover.
          </li>
          <li>
            <strong>Secure Logging:</strong> The
            {" "}
            <a
              href="https://owasp.org/www-project-secure-logging-benchmark/"
              target="_blank"
              rel="noreferrer"
            >
              OWASP Secure Logging Benchmark
            </a>
            {" "}
            recommends avoiding sensitive data in logs and treating logging as a potential exfiltration vector.
          </li>
          <li>
            <strong>Malicious Extension Incidents:</strong> Public reports, such as
            {" "}
            <a
              href="https://thehackernews.com/2020/04/chrome-cryptocurrency-extensions.html"
              target="_blank"
              rel="noreferrer"
            >
              coverage of 49 malicious Chrome crypto extensions
            </a>
            , show real-world attacks where extensions exfiltrate wallet secrets. This suite hardens the legitimate
            wallet against similar leakage paths.
          </li>
        </ul>

        <p>
          Together with the <Link href="/docs/testing/session-secret-lifecycle">Session Secret Lifecycle</Link> and
          <Link href="/docs/testing/advanced-security">Advanced Security</Link> suites, these tests provide strong evidence
          that Keythings Wallet treats mnemonics and seeds as truly <strong>non-exportable</strong> outside the user's
          local environment.
        </p>
      </div>
    </div>
  )
}
