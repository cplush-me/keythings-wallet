import CodeBlock from "@/shared/ui/CodeBlock"
import Link from "next/link"

export const metadata = {
  title: "Session Secret Lifecycle Security | Keythings Documentation",
  description:
    "Security tests that ensure unlocked seeds and mnemonics are cleared on lock and never persisted beyond the session.",
}

export default function SessionSecretLifecycleSecurityPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Session Secret Lifecycle Security</h1>
      <div className="docs-prose">
        <p>
          <em>
            Verifies that the wallet's session controller zeroises unlocked secrets on lock and never keeps mnemonics or
            seeds in memory longer than necessary.
          </em>
        </p>

        <h2>Overview</h2>
        <p>
          This suite focuses on <strong>in-memory handling</strong> of extremely sensitive material: unlocked seed hex
          and mnemonic phrases. It asserts that:
        </p>
        <ul>
          <li>Unlocked secrets are available while a session is active and the wallet is unlocked.</li>
          <li>Calling <code>lockSession</code> clears unlocked secrets and marks the session as locked.</li>
          <li>Subsequent exports expose <code>null</code> for <code>unlockedSeed</code> and <code>mnemonic</code>.</li>
        </ul>
        <p>
          This behaviour follows guidance from mobile and client security standards on keeping sensitive data out of
          long-lived memory and reduces the blast radius of any transient compromise.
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
            "bun tests/security/suites/session-secret-lifecycle-tests.ts",
          ].join("\n")}
        />

        <h2>Lock Zeroisation Test</h2>
        <p>
          The core test exercises the full lifecycle: save a session with a seed and mnemonic, verify they are available
          while unlocked, then lock and confirm secrets are cleared.
        </p>
        <CodeBlock
          language="ts"
          code={[
            "async function runLockZeroisationTest(): Promise<void> {",
            "  const { sessionController } = await import('../../../src/background/session-controller')",
            "",
            "  await sessionController.saveSession(",
            "    'keeta_address',",
            "    'test',",
            "    'deadbeef',",
            "    'test mnemonic',",
            "    'wallet-id',",
            "  )",
            "  const unlocked = await sessionController.getState()",
            "  assert.equal(unlocked.session?.isLocked, false)",
            "",
            "  const before = await sessionController.exportSecretsForSender({",
            "    id: chrome.runtime.id,",
            "    url: `chrome-extension://${chrome.runtime.id}/popup.html`,",
            "  } as chrome.runtime.MessageSender)",
            "  assert(before?.secrets.unlockedSeed, 'Unlocked seed should be present before lock')",
            "",
            "  await sessionController.lockSession()",
            "  const after = await sessionController.exportSecretsForSender({",
            "    id: chrome.runtime.id,",
            "    url: `chrome-extension://${chrome.runtime.id}/popup.html`,",
            "  } as chrome.runtime.MessageSender)",
            "",
            "  if (after?.secrets.unlockedSeed === null && after.secrets.mnemonic === null) {",
            "    recordFinding({",
            "      area: 'Session',",
            "      name: 'Unlocked seed and mnemonic cleared on lock',",
            "      severity: 'low',",
            "    })",
            "  } else {",
            "    recordFinding({",
            "      area: 'Session',",
            "      name: 'Secrets still present after lock',",
            "      severity: 'high',",
            "    })",
            "  }",
            "}",
          ].join("\n")}
        />

        <p>
          <strong>Vulnerability detected:</strong> If <code>unlockedSeed</code> or <code>mnemonic</code> remain non-null
          after <code>lockSession</code>, the wallet would keep live signing material in memory beyond the expected
          lifetime of the session.
        </p>
        <p>
          <strong>Severity:</strong> Secrets persisting after lock are treated as <strong>high</strong> severity. A clean
          zeroisation path is recorded as <strong>low</strong> to capture positive evidence.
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
              <td>Lock zeroisation</td>
              <td>Unlocked seed or mnemonic remains present after session lock</td>
              <td>High</td>
            </tr>
          </tbody>
        </table>

        <h2>Research &amp; References</h2>
        <p>
          The design of this suite is influenced by secure mobile and client storage guidance:
        </p>
        <ul>
          <li>
            <strong>Memory for Sensitive Data:</strong> The OWASP Mobile Application Security Testing Guide describes
            testing and clearing sensitive data from process memory in
            {" "}
            <a
              href="https://mas.owasp.org/MASTG/tests/android/MASVS-STORAGE/MASTG-TEST-0011/"
              target="_blank"
              rel="noreferrer"
            >
              MASTG-TEST-0011: Testing Memory for Sensitive Data
            </a>
            , which recommends minimising lifetime and ensuring predictable clearing of keys.
          </li>
          <li>
            <strong>Sensitive Data Exposure:</strong> OWASP Top 10 categories for sensitive data exposure emphasise that
            cryptographic keys and secrets must not be left in memory longer than strictly necessary.
          </li>
        </ul>

        <p>
          Combined with the <Link href="/docs/testing/data-exfiltration">Data Exfiltration</Link> suite, these tests provide
          end-to-end assurance that secrets are both <strong>cleared from memory</strong> and <strong>never
          transmitted</strong> over the network or to logs.
        </p>
      </div>
    </div>
  )
}
