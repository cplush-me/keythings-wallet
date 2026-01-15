import CodeBlock from "@/shared/ui/CodeBlock"
import Link from "next/link"

export const metadata = {
  title: "Builder & Transaction Security Testing | Keythings Documentation",
  description:
    "Security tests for builder-based transactions, storage creation interception, and approval enforcement in Keythings Wallet.",
}

export default function BuilderTransactionSecurityPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Builder &amp; Transaction Security Testing</h1>
      <div className="docs-prose">
        <p>
          <em>
            Ensures that builder-based transaction flows never bypass the wallet's approval pipeline and that storage
            accounts cannot be created implicitly through generic publish operations.
          </em>
        </p>

        <h2>Overview</h2>
        <p>
          The builder &amp; transaction security suite focuses on two critical invariants for non-custodial safety:
        </p>
        <ul>
          <li>
            <strong>Storage creation interception</strong> &mdash; a dApp must not be able to silently create long-lived
            storage accounts via a generic <code>keeta_builder_publish</code> call.
          </li>
          <li>
            <strong>Approval enforcement for value movement</strong> &mdash; any builder operation that moves tokens must
            always be surfaced as a <code>PendingDappRequest</code> that the user explicitly approves.
          </li>
        </ul>
        <p>
          These checks reinforce the zero-custody design: <strong>the user signs everything</strong>, and no background
          logic can move funds or create storage on the user's behalf without an approval surface.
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
            "bun tests/security/suites/builder-transaction-security-tests.ts",
          ].join("\n")}
        />

        <h2>Key Invariants &amp; Code Excerpts</h2>

        <h3>1. Storage Account Creation Interception</h3>
        <p>
          The first test ensures that attempts to create storage accounts via <code>keeta_builder_publish</code> are
          intercepted and rejected with a clear error instead of being executed as a generic publish:
        </p>
        <CodeBlock
          language="ts"
          code={[
            "async function runStorageCreationInterceptionTest(handler: Handler): Promise<void> {",
            "  const operations = [",
            "    {",
            "      type: 'setInfo',",
            "      info: { name: 'Storage Account', description: 'Test storage', metadata: '{}' },",
            "      account: { publicKeyString: 'keeta_storage_account_placeholder' },",
            "    },",
            "  ] as Array<Record<string, unknown>>",
            "",
            "  const response = await sendRpc(handler, 'keeta_builder_publish', [operations])",
            "  const asError = response instanceof Error ? response : null",
            "",
            "  if (asError && /Storage account creation via builder must be requested separately/i.test(asError.message)) {",
            "    recordFinding({",
            "      area: 'Builder',",
            "      name: 'Storage creation intercepted when embedded in builder',",
            "      severity: 'low',",
            "    })",
            "    return",
            "  }",
            "",
            "  recordFinding({",
            "    area: 'Builder',",
            "    name: 'Storage account creation via builder was not intercepted',",
            "    severity: 'high',",
            "  })",
            "}",
          ].join("\n")}
        />
        <p>
          <strong>Vulnerability detected:</strong> If the wallet does not reject embedded storage creation, a dApp could
          smuggle storage operations into otherwise normal-looking builder flows. This can undermine separation between
          ephemeral transactions and long-lived storage accounts.
        </p>
        <p>
          <strong>Severity:</strong> Missing interception is reported as <strong>high</strong> severity. Successful
          interception is recorded as <strong>low</strong> (affirmative evidence that the guardrail is active).
        </p>

        <h3>2. Builder Approval Enforcement</h3>
        <p>
          The second test verifies that any builder operation that moves value (for example a <code>send</code>) is
          converted into a pending approval request and cannot execute silently:
        </p>
        <CodeBlock
          language="ts"
          code={[
            "async function runBuilderApprovalEnforcementTest(handler: Handler): Promise<void> {",
            "  const before = await handler.listPendingDappRequests()",
            "",
            "  const operations = [",
            "    {",
            "      type: 'send',",
            "      to: { publicKeyString: 'keeta_recipient' },",
            "      amount: '1',",
            "      token: { publicKeyString: 'keeta_token' },",
            "    },",
            "  ] as Array<Record<string, unknown>>",
            "",
            "  await sendRpc(handler, 'keeta_builder_publish', [operations])",
            "  const after = await handler.listPendingDappRequests()",
            "  const newRequests = after.slice(before.length)",
            "  const hasBuilderPublish = newRequests.some((req) => req.requestType === 'builderPublish')",
            "",
            "  if (!hasBuilderPublish) {",
            "    recordFinding({",
            "      area: 'Builder',",
            "      name: 'Builder send operation did not create a pending approval request',",
            "      severity: 'high',",
            "    })",
            "    return",
            "  }",
            "",
            "  recordFinding({",
            "    area: 'Builder',",
            "    name: 'Builder send operations require approval',",
            "    severity: 'low',",
            "  })",
            "}",
          ].join("\n")}
        />
        <p>
          <strong>Vulnerabilities detected:</strong>
        </p>
        <ul>
          <li>
            Sending tokens without creating a <code>PendingDappRequest</code> (silent transfers with no approval surface).
          </li>
          <li>
            Builder flows that bypass standard approval UX, making it harder for users to understand or revoke
            permissions.
          </li>
        </ul>
        <p>
          <strong>Severity:</strong> Any missing approval is <strong>high</strong> severity, since it directly impacts the
          user's ability to consent to value movement.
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
              <td>Storage creation interception</td>
              <td>Implicit storage account creation via generic builder publish</td>
              <td>High</td>
            </tr>
            <tr>
              <td>Builder approval enforcement</td>
              <td>Value-moving operations without explicit user approval</td>
              <td>High</td>
            </tr>
          </tbody>
        </table>

        <h2>Research &amp; References</h2>
        <p>
          Builder &amp; transaction security is heavily influenced by the broader ecosystem's experience with token
          approvals and delegated spending:
        </p>
        <ul>
          <li>
            <strong>Token Approvals &amp; Spending Caps:</strong> ConsenSys and MetaMask document the risks of unlimited
            token approvals and the importance of spending caps and revocation
            {" "}
            <a
              href="https://consensys.net/blog/metamask/the-seal-of-approval-know-what-youre-consenting-to-with-permissions-and-approvals-in-metamask/"
              target="_blank"
              rel="noreferrer"
            >
              in their guidance on permissions and approvals
            </a>
            .
          </li>
          <li>
            <strong>Non-Custodial Design:</strong> Our zero-custody architecture ensures that the backend never holds
            private keys. By enforcing builder approvals, we extend this principle to transaction construction: the user
            must always approve movements created by builders.
          </li>
        </ul>

        <p>
          This suite, together with the <Link href="/docs/testing/advanced-security">Advanced Security</Link> and
          <Link href="/docs/testing/data-exfiltration">Data Exfiltration</Link> suites, provides strong assurance that
          builder-based flows cannot be abused to take custody or move funds without explicit, revocable consent.
        </p>
      </div>
    </div>
  )
}
