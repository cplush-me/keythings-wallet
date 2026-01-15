import CodeBlock from "@/shared/ui/CodeBlock"
import Link from "next/link"

export const metadata = {
  title: "Advanced Security Testing | Keythings Documentation",
  description:
    "Differential, mutation, chaos, timing, memory, and side-channel security tests for Keythings Wallet internals.",
}

export default function AdvancedSecurityTestingPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Advanced Security Testing</h1>
      <div className="docs-prose">
        <p>
          <em>
            Deep security assurance suite for wallet internals. This page documents how the advanced tests work, what
            classes of vulnerabilities they target, and how to interpret their findings.
          </em>
        </p>

        <h2>Overview</h2>
        <p>
          The advanced security testing suite builds on the core unit, integration, cryptographic, and fuzz tests. It
          focuses on <strong>protocol correctness under adversarial conditions</strong> and <strong>implementation
          robustness</strong>, using several complementary techniques:
        </p>
        <ul>
          <li>Differential fuzzing for mnemonic and amount parsing consistency</li>
          <li>Mutation testing for address and transaction input validation</li>
          <li>Chaos engineering for rate limiting and memory pressure</li>
          <li>Adversarial testing for injection, timing, and buffer abuse</li>
          <li>Timing attack detection for sensitive parsing operations</li>
          <li>Memory safety testing for leak and corruption detection</li>
          <li>Side-channel analysis for error message and timing leakage</li>
          <li>Cryptographic differential testing for BIP39 and secret parsing</li>
        </ul>

        <h2>Running the Advanced Suite</h2>
        <CodeBlock
          language="bash"
          code={[
            "# From keythings-monorepo root",
            "bun run security:advanced",
            "",
            "# Or run the suite directly:",
            "bun tests/security/suites/advanced-security-testing-suite.ts",
            "",
            "# Example output:",
            "[SECURITY] Starting Advanced Security Testing Suite...",
            "[SECURITY] Running Differential Fuzzing...",
            "[SECURITY] Running Mutation Testing...",
            "[SECURITY] Running Chaos Engineering Tests...",
            "[SECURITY] Running Adversarial Testing...",
            "[SECURITY] Running Timing Attack Detection...",
            "[SECURITY] Running Memory Safety Testing...",
            "[SECURITY] Running Side-Channel Analysis...",
            "[SECURITY] Running Cryptographic Differential Testing...",
            "[SECURITY] Security Testing Results:",
            "Total Findings: 0",
            "Critical: 0",
            "High: 0",
            "Medium: 0",
            "Low: 0",
            "Info: 0",
          ].join("\n")}
        />

        <p>
          The suite prints a structured JSON report at the end with per-test-type counts and detailed findings. CI and
          auditors treat <strong>critical</strong> and <strong>high</strong> findings as blockers; <strong>medium</strong>
          findings are used to drive performance and resilience improvements.
        </p>

        <h2>1. Differential Fuzzing</h2>
        <p>
          Differential fuzzing compares multiple implementations or representations of the same logical value to catch
          subtle inconsistencies that could lead to <strong>silent fund mis-accounting</strong> or
          <strong>seed corruption</strong>.
        </p>

        <h3>Mnemonic Parsing Consistency</h3>
        <p>
          The suite generates random BIP39 entropies, derives mnemonics, and then feeds them into
          <code>parseSecretInput</code> in different normalised forms (original, lowercased, uppercased):
        </p>
        <CodeBlock
          language="ts"
          code={[
            "await fc.assert(fc.asyncProperty(entropyArb, async (entropy) => {",
            "  const mnemonic = entropyToMnemonic(entropy, english)",
            "",
            "  try {",
            "    const parsed1 = await parseSecretInput(mnemonic)",
            "    const parsed2 = await parseSecretInput(mnemonic.toLowerCase())",
            "    const parsed3 = await parseSecretInput(mnemonic.toUpperCase())",
            "",
            "    assert.deepEqual(parsed1.bytes, parsed2.bytes)",
            "    assert.deepEqual(parsed1.bytes, parsed3.bytes)",
            "",
            "    if (parsed1.mnemonic) {",
            "      const roundTrip = mnemonicToEntropy(parsed1.mnemonic, english)",
            "      assert.deepEqual(Array.from(entropy), Array.from(roundTrip))",
            "    }",
            "  } catch (error) {",
            "    if (error instanceof Error && error.message === 'INVALID_MNEMONIC') {",
            "      // Expected: Keeta SDK rejects weak or non-standard mnemonics",
            "      return true",
            "    }",
            "    throw error",
            "  }",
            "}), { numRuns: 100 })",
          ].join("\n")}
        />
        <p>
          <strong>Issues this test is designed to detect:</strong>
        </p>
        <ul>
          <li>
            Inconsistent parsing of mnemonics (e.g. case-sensitive behaviour) that could derive different keys for the
            same phrase.
          </li>
          <li>Lossy round-trips where <code>mnemonicToEntropy</code> does not recover the original entropy.</li>
        </ul>
        <p>
          <strong>Severity:</strong> Any divergence in derived keys is treated as <strong>critical</strong>, as it can
          make restores non-deterministic or send funds to the wrong key. Unexpected <code>INVALID_MNEMONIC</code>
          results on valid inputs are <strong>high</strong> severity.
        </p>

        <h3>Amount Parsing Consistency</h3>
        <p>
          For token amounts, the suite compares human-readable decimal strings to the internal integer representation
          produced by <code>parseAndValidateAmount</code>. It ensures that padded and unpadded fractional strings either
          both fail validation or both produce the same integer value:
        </p>
        <CodeBlock
          language="ts"
          code={[
            "fc.assert(fc.property(amountArb, ({ whole, decimals, fractional }) => {",
            "  const wholeString = whole.toString()",
            "  const amountString = fractional.length > 0",
            "    ? `${wholeString}.${fractional}`",
            "    : wholeString",
            "  const paddedFractional = decimals === 0 ? '' : fractional.padEnd(decimals, '0')",
            "  const paddedAmountString = decimals === 0",
            "    ? wholeString",
            "    : `${wholeString}.${paddedFractional}`",
            "",
            "  if (fractional.length > decimals) {",
            "    assert.throws(() => parseAndValidateAmount(amountString, decimals))",
            "    if (decimals > 0) {",
            "      assert.throws(() => parseAndValidateAmount(paddedAmountString, decimals))",
            "    }",
            "    return",
            "  }",
            "",
            "  // Values that overflow MAX_SAFE_AMOUNT are expected to throw",
            "  // otherwise padded/unpadded forms must match exactly.",
            "  const result1 = parseAndValidateAmount(amountString, decimals)",
            "  const result2 = parseAndValidateAmount(paddedAmountString, decimals)",
            "  assert.equal(result1, result2)",
            "}), { numRuns: 200 })",
          ].join("\n")}
        />
        <p>
          <strong>Issues this test is designed to detect:</strong>
        </p>
        <ul>
          <li>
            Rounding or truncation bugs that mis-price orders or display balances inconsistent with on-chain amounts.
          </li>
          <li>Overflow / underflow when amounts exceed the configured <code>MAX_SAFE_AMOUNT</code>.</li>
        </ul>
        <p>
          <strong>Severity:</strong> Incorrect amount conversions are treated as <strong>high</strong> to
          <strong>critical</strong> depending on whether they could move value incorrectly or only affect display.
        </p>

        <h2>2. Mutation Testing</h2>
        <p>
          Mutation testing systematically corrupts otherwise valid inputs to ensure that validation logic rejects them.
          The suite focuses on <code>validateKeetaAddress</code> and <code>validateTransactionData</code>.
        </p>
        <CodeBlock
          language="ts"
          code={[
            "for (const address of validAddresses) {",
            "  for (let i = 0; i < address.length; i++) {",
            "    const chars = '0123456789abcdefABCDEF!@#$%^&*()'",
            "    for (const char of chars) {",
            "      if (char === address[i]) continue",
            "      const mutated = address.slice(0, i) + char + address.slice(i + 1)",
            "      try {",
            "        validateKeetaAddress(mutated)",
            "        findings.push({",
            "          testType: 'mutation',",
            "          target: 'validateKeetaAddress',",
            "          observation: 'Mutated address passed validation',",
            "          severity: 'high',",
            "        })",
            "      } catch {",
            "        // Expected to fail",
            "      }",
            "    }",
            "  }",
            "}",
          ].join("\n")}
        />
        <p>
          <strong>Issues this test is designed to detect:</strong>
        </p>
        <ul>
          <li>Lenient address validation that accepts one-character mutations or malformed hex strings.</li>
          <li>
            Transaction data that accepts obviously invalid patterns (all zeros, all ones) without additional business
            rules.
          </li>
        </ul>
        <p>
          <strong>Severity:</strong> Address validation weaknesses are <strong>high</strong> severity, as they can be
          used in phishing or misdirection attacks where a visually similar but incorrect address is accepted.
        </p>

        <h2>3. Chaos Engineering & Rate Limiting</h2>
        <p>
          Chaos tests push the <code>RateLimiter</code> and the runtime memory allocator under stress to ensure that
          abuse does not degrade performance or bypass protections.
        </p>
        <CodeBlock
          language="ts"
          code={[
            "const limiter = new RateLimiter({ windowMs: 1000, maxRequests: 5 })",
            "for (let i = 0; i < 5; i++) limiter.checkLimit(origin)",
            "",
            "let exceptions = 0",
            "for (let i = 0; i < 100; i++) {",
            "  try { limiter.checkLimit(origin) } catch { exceptions++ }",
            "}",
            "",
            "if (exceptions < 95) {",
            "  findings.push({",
            "    testType: 'chaos',",
            "    target: 'RateLimiter',",
            "    observation: 'Too many requests slipped through',",
            "    severity: 'high',",
            "  })",
            "}",
          ].join("\n")}
        />
        <p>
          <strong>Issues this test is designed to detect:</strong> Session or origin rate limits that can be bypassed by burst traffic,
          enabling brute-force or credential stuffing attacks.
        </p>
        <p>
          <strong>Severity:</strong> Rate-limit bypass is treated as <strong>high</strong> severity. Excessive CPU time
          under load is recorded as <strong>medium</strong> for performance hardening.
        </p>

        <h2>4. Timing Attack Detection & Side-Channel Analysis</h2>
        <p>
          The suite measures execution time for <code>parseAndValidateAmount</code>, <code>parseSecretInput</code>, and
          address validation across valid and invalid inputs. It flags large timing differences or divergent error
          messages that could act as side channels.
        </p>
        <CodeBlock
          language="ts"
          code={[
            "const timings = testAmounts.map(amount => measureOperation(() => {",
            "  try { parseAndValidateAmount(amount, 18) } catch {}",
            "}, amount))",
            "",
            "const variation = Math.max(...timings) - Math.min(...timings)",
            "if (variation > 0.5) {",
            "  findings.push({",
            "    testType: 'timing',",
            "    target: 'parseAndValidateAmount',",
            "    observation: `Timing variation: ${variation}ms`,",
            "    severity: 'low',",
            "  })",
            "}",
          ].join("\n")}
        />
        <p>
          <strong>Vulnerabilities detected:</strong>
        </p>
        <ul>
          <li>Timing side channels that distinguish valid vs invalid secrets or amounts.</li>
          <li>Error messages that leak too much information about why validation failed.</li>
        </ul>
        <p>
          <strong>Severity:</strong> Timing differences are generally <strong>low</strong> to <strong>medium</strong>
          severity unless they can be proven exploitable at scale. Divergent error messages that reveal secret structure
          are at least <strong>medium</strong>.
        </p>

        <h2>5. Memory Safety Testing</h2>
        <p>
          Memory safety tests look for unbounded heap growth and large allocations in response to untrusted input. The
          suite exercises <code>parseAndValidateAmount</code> thousands of times and records heap snapshots before and
          after.
        </p>
        <CodeBlock
          language="ts"
          code={[
            "const initial = process.memoryUsage()",
            "for (let i = 0; i < 1000; i++) {",
            "  try { parseAndValidateAmount(`${i}.${i % 100}`, 2) } catch {}",
            "}",
            "if (global.gc) global.gc()",
            "const final = process.memoryUsage()",
            "const growth = ((final.heapUsed - initial.heapUsed) / initial.heapUsed) * 100",
            "if (growth > 20) {",
            "  findings.push({",
            "    testType: 'memory',",
            "    target: 'parseAndValidateAmount',",
            "    observation: `Memory growth: ${growth.toFixed(2)}%`,",
            "    severity: 'medium',",
            "  })",
            "}",
          ].join("\n")}
        />
        <p>
          <strong>Issues this test is designed to detect:</strong> Potential memory leaks or pathological allocations driven by malformed
          numeric input.
        </p>
        <p>
          <strong>Severity:</strong> Marked as <strong>medium</strong>, since leaks can lead to denial-of-service or
          degraded user experience.
        </p>

        <h2>6. Cryptographic Differential Testing</h2>
        <p>
          In addition to the dedicated <Link href="/docs/testing/cryptographic">Cryptographic Security Testing</Link> page,
          the advanced suite performs differential checks against BIP39 operations using the same primitives the wallet
          relies on in production.
        </p>
        <p>
          <strong>Vulnerabilities detected:</strong>
        </p>
        <ul>
          <li>Non-deterministic mnemonic generation for a fixed entropy buffer.</li>
          <li>Lossy round-trips between entropy and mnemonic representations.</li>
          <li>Inconsistencies between <code>parseSecretInput</code> and the underlying BIP39 implementation.</li>
        </ul>
        <p>
          <strong>Severity:</strong> Any discrepancy in key material is <strong>critical</strong>, since it can result in
          irretrievable funds.
        </p>

        <h2>Vulnerability Classes & Severity Mapping</h2>
        <table className="docs-table">
          <thead>
            <tr>
              <th>Technique</th>
              <th>Primary Vulnerabilities</th>
              <th>Typical Severity</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Differential fuzzing (mnemonics)</td>
              <td>Inconsistent key derivation, lossy entropy round-trip</td>
              <td>High / Critical</td>
            </tr>
            <tr>
              <td>Differential fuzzing (amounts)</td>
              <td>Rounding errors, overflow, mis-accounting</td>
              <td>High / Critical</td>
            </tr>
            <tr>
              <td>Mutation testing</td>
              <td>Weak address/transaction validation</td>
              <td>High</td>
            </tr>
            <tr>
              <td>Chaos engineering</td>
              <td>Rate-limit bypass, performance collapse under load</td>
              <td>Medium / High</td>
            </tr>
            <tr>
              <td>Timing &amp; side-channel tests</td>
              <td>Timing channels, verbose error messages</td>
              <td>Low / Medium</td>
            </tr>
            <tr>
              <td>Memory safety tests</td>
              <td>Long-lived heap growth, large allocations</td>
              <td>Medium</td>
            </tr>
            <tr>
              <td>Crypto differential tests</td>
              <td>Non-deterministic or lossy crypto flows</td>
              <td>Critical</td>
            </tr>
          </tbody>
        </table>

        <h2>Research & References</h2>
        <p>
          The design of the advanced suite is informed by industry best practices and real-world incidents:
        </p>
        <ul>
          <li>
            <strong>Input Validation & Numeric Parsing:</strong> The
            {" "}
            <a
              href="https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html"
              target="_blank"
              rel="noreferrer"
            >
              OWASP Input Validation Cheat Sheet
            </a>
            {" "}
            recommends strict allowlisting and defensive parsing for financial data to avoid rounding and overflow
            issues.
          </li>
          <li>
            <strong>Timing & Side-Channel Attacks:</strong> OWASP highlights timing-based attacks in its
            {" "}
            <a href="https://owasp.org/Top10/A02_2021-Cryptographic_Failures/" target="_blank" rel="noreferrer">
              Cryptographic Failures
            </a>
            {" "}
            category, where small timing differences can leak key material or validity of secrets.
          </li>
          <li>
            <strong>Wallet & Extension Incidents:</strong> Public reports on malicious browser extensions stealing seed
            phrases (for example,
            {" "}
            <a
              href="https://thehackernews.com/2020/04/chrome-cryptocurrency-extensions.html"
              target="_blank"
              rel="noreferrer"
            >
              The Hacker News coverage of 49 malicious Chrome crypto extensions
            </a>
            ) underscore the need for strict internal validation, non-custodial design, and hardening against
            side-channel leakage.
          </li>
        </ul>

        <p>
          Together with the <Link href="/docs/testing/cryptographic">cryptographic</Link>,
          {" "}
          <Link href="/docs/testing/fuzz-testing">fuzz</Link>, and <Link href="/docs/testing/ui-ux">UI/UX</Link> suites, the
          advanced tests provide a <strong>defense-in-depth view</strong> of wallet safety: they do not just test that
          features work, but that they fail safely and predictably under hostile conditions.
        </p>
      </div>
    </div>
  )
}

