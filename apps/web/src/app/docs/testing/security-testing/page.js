import CodeBlock from "@/shared/ui/CodeBlock"
import Link from "next/link"

export const metadata = {
  title: "Security Testing | Keythings Documentation",
  description: "Cryptographic, data exfiltration, and session secret lifecycle security testing.",
}

export default function SecurityTestingPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Security Testing</h1>
      <div className="docs-prose">
        <p>
          <em>
            Comprehensive security testing for cryptographic operations, data exfiltration prevention, and session secret lifecycle.
          </em>
        </p>

        <h2>Test Categories</h2>
        <ul>
          <li><Link href="#cryptographic">Cryptographic Security</Link> — Entropy, key generation, and crypto protocol tests</li>
          <li><Link href="#data-exfiltration">Data Exfiltration</Link> — Network and logging leak prevention</li>
          <li><Link href="#session-lifecycle">Session Secret Lifecycle</Link> — Memory zeroisation on lock</li>
        </ul>

        <h2>Running the Suite</h2>
        <CodeBlock
          language="bash"
          code={[
            "bun run security:comprehensive",
            "",
            "# Run individual suites:",
            "bun run security:crypto                    # Cryptographic tests",
            "bun tests/security/suites/data-exfiltration-tests.ts",
            "bun tests/security/suites/session-secret-lifecycle-tests.ts",
          ].join("\n")}
        />

        <h2 id="cryptographic">1. Cryptographic Security Testing</h2>
        <p>
          Validates all cryptographic operations used in the Keythings Wallet, ensuring proper implementation,
          randomness quality, and protection against cryptographic attacks.
        </p>

        <h3>Entropy Quality Testing</h3>
        <p>Tests the quality of entropy sources used for key generation.</p>
        <CodeBlock
          language="ts"
          code={[
            "function entropyQualityTesting() {",
            "  const entropy = new Uint8Array(256)",
            "  crypto.getRandomValues(entropy)",
            "",
            "  // Calculate Shannon entropy",
            "  const frequencies = new Array(256).fill(0)",
            "  for (const byte of entropy) {",
            "    frequencies[byte]++",
            "  }",
            "",
            "  let shannonEntropy = 0",
            "  for (const freq of frequencies) {",
            "    if (freq > 0) {",
            "      const p = freq / entropy.length",
            "      shannonEntropy -= p * Math.log2(p)",
            "    }",
            "  }",
            "",
            "  const maxEntropy = Math.log2(256)",
            "  const score = shannonEntropy / maxEntropy",
            "  return { score, isRandom: score >= 0.8 }",
            "}",
          ].join("\n")}
        />

        <h3>Mnemonic Security Testing</h3>
        <p>Validates BIP39 mnemonic generation, validation, and parsing security.</p>
        <CodeBlock
          language="ts"
          code={[
            "function mnemonicSecurityTesting() {",
            "  // Property-based testing with fast-check",
            "  fc.assert(fc.property(entropyArb, (entropy) => {",
            "    const mnemonic1 = entropyToMnemonic(entropy, english)",
            "    const mnemonic2 = entropyToMnemonic(entropy, english)",
            "    assert.equal(mnemonic1, mnemonic2) // Deterministic",
            "    assert.ok(validateMnemonic(mnemonic1, english))",
            "  }), { numRuns: 100 })",
            "}",
          ].join("\n")}
        />

        <h3>Key Generation Testing</h3>
        <p>Ensures cryptographic keys are generated securely and uniquely.</p>
        <CodeBlock
          language="ts"
          code={[
            "function keyGenerationTesting() {",
            "  const generatedKeys = new Set<string>()",
            "  for (let i = 0; i < 1000; i++) {",
            "    const entropy = new Uint8Array(32)",
            "    crypto.getRandomValues(entropy)",
            "    const mnemonic = entropyToMnemonic(entropy, english)",
            "    const parsed = parseSecretInput(mnemonic)",
            "    if (generatedKeys.has(parsed.seedHex)) {",
            "      findings.push({ severity: 'critical', observation: 'Duplicate key' })",
            "    }",
            "    generatedKeys.add(parsed.seedHex)",
            "  }",
            "}",
          ].join("\n")}
        />

        <h3>Side-Channel Attack Testing</h3>
        <p>Detects information leakage through error messages and timing.</p>
        <CodeBlock
          language="ts"
          code={[
            "function sideChannelAttackTesting() {",
            "  const timings = ['valid', 'invalid', 'wrong'].map(input => {",
            "    const start = performance.now()",
            "    try { validateMnemonic(input, english) } catch {}",
            "    return performance.now() - start",
            "  })",
            "  const diff = Math.max(...timings) - Math.min(...timings)",
            "  if (diff > 5) {",
            "    findings.push({ severity: 'medium', observation: 'Timing leak' })",
            "  }",
            "}",
          ].join("\n")}
        />

        <h2 id="data-exfiltration">2. Data Exfiltration & Non-Custodial Assurance</h2>
        <p>
          Ensures the wallet never leaks mnemonics or seeds through network requests or logging,
          preserving non-custodial guarantees.
        </p>

        <h3>Network Exfiltration Test</h3>
        <p>Monkey-patches <code>fetch</code> to capture request bodies during session lifecycle.</p>
        <CodeBlock
          language="ts"
          code={[
            "async function runNetworkLeakTest() {",
            "  const capturedBodies: unknown[] = []",
            "  globalThis.fetch = (async (_input, init?: RequestInit) => {",
            "    if (init?.body) capturedBodies.push(init.body)",
            "    return new Response('ok')",
            "  }) as typeof fetch",
            "",
            "  await sessionController.saveSession(address, network, seed, mnemonic, walletId)",
            "  await sessionController.lockSession()",
            "",
            "  const asJson = JSON.stringify(capturedBodies)",
            "  assert(!/mnemonic|seed/i.test(asJson), 'No secrets in network bodies')",
            "}",
          ].join("\n")}
        />

        <h3>Logger Exfiltration Test</h3>
        <p>Ensures secureLogger never logs mnemonics or seeds.</p>
        <CodeBlock
          language="ts"
          code={[
            "async function runLoggerLeakTest() {",
            "  const captured: string[] = []",
            "  const originalWarn = secureLogger.warn.bind(secureLogger)",
            "  ;(secureLogger as any).warn = (...args: unknown[]) => {",
            "    captured.push(args.map((arg) => String(arg)).join(' '))",
            "    originalWarn(...args)",
            "  }",
            "",
            "  await sessionController.clearSession()",
            "  const joined = captured.join('\\n')",
            "  assert(!/mnemonic|seed/i.test(joined), 'No secrets in logs')",
            "}",
          ].join("\n")}
        />

        <h3>Vulnerability Classes</h3>
        <table className="docs-table">
          <thead>
            <tr>
              <th>Check</th>
              <th>Severity</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Secrets in network request bodies</td>
              <td>Critical</td>
            </tr>
            <tr>
              <td>Secrets in secureLogger output</td>
              <td>High</td>
            </tr>
          </tbody>
        </table>

        <h2 id="session-lifecycle">3. Session Secret Lifecycle Security</h2>
        <p>
          Verifies that unlocked seeds and mnemonics are cleared on lock and never persisted
          beyond the session.
        </p>

        <h3>Lock Zeroisation Test</h3>
        <p>Confirms secrets are zeroised from memory when locking the session.</p>
        <CodeBlock
          language="ts"
          code={[
            "async function runLockZeroisationTest() {",
            "  await sessionController.saveSession(address, network, seed, mnemonic, walletId)",
            "  const before = await sessionController.exportSecretsForSender(sender)",
            "  assert(before?.secrets.unlockedSeed, 'Seed present before lock')",
            "",
            "  await sessionController.lockSession()",
            "  const after = await sessionController.exportSecretsForSender(sender)",
            "",
            "  assert.equal(after?.secrets.unlockedSeed, null, 'Seed cleared after lock')",
            "  assert.equal(after?.secrets.mnemonic, null, 'Mnemonic cleared after lock')",
            "}",
          ].join("\n")}
        />

        <h3>Memory Handling Requirements</h3>
        <ul>
          <li>Unlocked secrets available only while session is active and unlocked</li>
          <li><code>lockSession</code> clears unlocked secrets and marks session as locked</li>
          <li>Subsequent exports expose <code>null</code> for <code>unlockedSeed</code> and <code>mnemonic</code></li>
          <li>Secrets zeroised using explicit memory clearing before lock</li>
        </ul>

        <h2>Test Results Example</h2>
        <CodeBlock
          language="json"
          code={[
            "{",
            "  \"timestamp\": \"2025-01-15T12:00:00.000Z\",",
            "  \"suites\": {",
            "    \"cryptographic\": { \"status\": \"PASSED\", \"findings\": 0 },",
            "    \"dataExfiltration\": { \"status\": \"PASSED\", \"findings\": 0 },",
            "    \"sessionLifecycle\": { \"status\": \"PASSED\", \"findings\": 0 }",
            "  },",
            "  \"totalFindings\": 0,",
            "  \"securityStatus\": \"PASSED\"",
            "}",
          ].join("\n")}
        />

        <h2>Best Practices</h2>
        <ul>
          <li>Always use <code>crypto.getRandomValues()</code> for cryptographic randomness</li>
          <li>Validate entropy quality before key generation</li>
          <li>Implement constant-time operations for sensitive data</li>
          <li>Use generic error messages to prevent information leakage</li>
          <li>Never log mnemonics, seeds, or derived keys</li>
          <li>Zeroise memory buffers after use with <code>buffer.fill(0)</code></li>
          <li>Run security suites before each release</li>
        </ul>
      </div>
    </div>
  )
}
