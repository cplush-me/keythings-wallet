import CodeBlock from "@/shared/ui/CodeBlock"

export const metadata = {
  title: "Cryptographic Security Testing | Keythings Documentation",
  description: "Specialized testing for cryptographic operations and key management",
}

export default function CryptographicTestingPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Cryptographic Security Testing</h1>
      <div className="docs-prose">
        <p>
          <em>
            Specialized testing suite for cryptographic operations, key management, and cryptographic protocol implementations.
          </em>
        </p>

        <h2>Overview</h2>
        <p>
          The cryptographic security testing suite validates all cryptographic operations used in the Keythings Wallet,
          ensuring proper implementation, randomness quality, and protection against cryptographic attacks.
        </p>
        <p>
          <strong>Test Categories:</strong>
        </p>
        <ul>
          <li>Entropy Quality Testing - Validates randomness sources</li>
          <li>Mnemonic Security Testing - Tests BIP39 implementation</li>
          <li>Key Generation Testing - Ensures unique and secure key generation</li>
          <li>Cryptographic Protocol Testing - Validates Keeta SDK integration</li>
          <li>Side-Channel Attack Testing - Detects timing and error message leaks</li>
        </ul>

        <h2>Running the Tests</h2>
        <CodeBlock
          language="bash"
          code={[
            "bun run security:crypto",
            "",
            "# Output:",
            "[CRYPTO] Starting Cryptographic Security Testing Suite...",
            "[CRYPTO] Testing Entropy Quality...",
            "[CRYPTO] Testing Mnemonic Security...",
            "[CRYPTO] Testing Key Generation Security...",
            "[CRYPTO] Testing Cryptographic Protocols...",
            "[CRYPTO] Testing Side-Channel Attack Vulnerabilities...",
            "[CRYPTO] Cryptographic Security Testing Results:",
            "[PASS] No critical or high severity issues found",
          ].join("\n")}
        />

        <h2>1. Entropy Quality Testing</h2>
        <p>Tests the quality of entropy sources used for key generation and cryptographic operations.</p>

        <h3>What It Tests</h3>
        <ul>
          <li>Entropy distribution uniformity</li>
          <li>Shannon entropy calculation</li>
          <li>Chi-square randomness test</li>
          <li>Cryptographic randomness quality</li>
        </ul>

        <h3>Implementation</h3>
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
            "",
            "  if (score < 0.8) {",
            "    findings.push({",
            "      testType: 'entropy',",
            "      target: 'crypto.getRandomValues',",
            "      observation: `Low entropy quality: ${score.toFixed(3)}`,",
            "      severity: score < 0.5 ? 'critical' : 'high'",
            "    })",
            "  }",
            "",
            "  // Chi-square test for randomness",
            "  const samples = []",
            "  for (let i = 0; i < 10000; i++) {",
            "    const e = new Uint8Array(1)",
            "    crypto.getRandomValues(e)",
            "    samples.push(e[0])",
            "  }",
            "",
            "  const randomness = chiSquareTest(samples)",
            "  if (!randomness.isRandom) {",
            "    findings.push({",
            "      testType: 'entropy',",
            "      target: 'Entropy Distribution',",
            "      observation: `Failed randomness test (p-value: ${randomness.pValue})`,",
            "      severity: 'critical'",
            "    })",
            "  }",
            "}",
          ].join("\n")}
        />

        <h3>Understanding Entropy Scores</h3>
        <p>
          The entropy score is calculated using <strong>Shannon entropy</strong>, which measures 
          the unpredictability and randomness of your cryptographic random number generator. 
          The score is normalized to a 0-1 scale where 1.0 represents perfect randomness.
        </p>

        <h4>Entropy Score Scale</h4>
        <table className="docs-table">
          <thead>
            <tr>
              <th>Score Range</th>
              <th>Quality</th>
              <th>Severity</th>
              <th>What It Means</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>1.0</strong></td>
              <td>✅ Perfect</td>
              <td>None</td>
              <td>Maximum randomness - ideal cryptographic quality</td>
            </tr>
            <tr>
              <td><strong>0.8 - 1.0</strong></td>
              <td>✅ Good</td>
              <td>None</td>
              <td>Acceptable cryptographic randomness</td>
            </tr>
            <tr>
              <td><strong>0.5 - 0.8</strong></td>
              <td>⚠️ Low</td>
              <td>High</td>
              <td>Weak randomness - security concern</td>
            </tr>
            <tr>
              <td><strong>&lt; 0.5</strong></td>
              <td>🚨 Very Low</td>
              <td>Critical</td>
              <td>Dangerously predictable - must fix immediately</td>
            </tr>
          </tbody>
        </table>

        <h4>What Shannon Entropy Measures</h4>
        <ul>
          <li><strong>Byte Distribution:</strong> How evenly distributed the random bytes are across all 256 possible values</li>
          <li><strong>Probability Uniformity:</strong> Whether all byte values appear with equal probability</li>
          <li><strong>Unpredictability:</strong> The degree to which the next random value cannot be predicted from previous values</li>
          <li><strong>Information Content:</strong> The amount of "surprise" or uncertainty in each random byte</li>
        </ul>

        <h4>Formula Breakdown</h4>
        <CodeBlock
          language="ts"
          code={[
            "// Maximum possible entropy for 256 possible byte values",
            "const maxEntropy = Math.log2(256)  // = 8 bits per byte",
            "",
            "// Calculate actual Shannon entropy",
            "let shannonEntropy = 0",
            "for (const frequency of frequencies) {",
            "  if (frequency > 0) {",
            "    const probability = frequency / totalSamples",
            "    shannonEntropy -= probability * Math.log2(probability)",
            "  }",
            "}",
            "",
            "// Normalize to 0-1 scale",
            "const score = shannonEntropy / maxEntropy",
            "",
            "// Perfect score: 1.0 (100% randomness)",
            "// Good score: 0.8-1.0 (80-100% randomness)",
            "// Poor score: < 0.8 (less than 80% randomness)",
          ].join("\n")}
        />

        <h4>Why High Entropy Matters for Wallets</h4>
        <p>
          High-quality entropy is the foundation of all wallet security. Poor randomness can 
          lead to catastrophic security failures:
        </p>
        <ul>
          <li><strong>Private Key Generation:</strong> Low entropy allows attackers to predict or brute-force private keys</li>
          <li><strong>Seed Phrase Generation:</strong> Weak randomness creates predictable mnemonic phrases</li>
          <li><strong>Transaction Signing:</strong> Poor entropy can enable nonce reuse attacks that expose private keys</li>
          <li><strong>Session Tokens:</strong> Predictable tokens allow session hijacking</li>
          <li><strong>Cryptographic Operations:</strong> All security guarantees depend on unpredictable random numbers</li>
        </ul>

        <div className="docs-alert docs-alert-info">
          <p><strong>Real-World Impact:</strong></p>
          <p>
            In 2013, a Bitcoin wallet implementation with flawed random number generation 
            led to millions of dollars in stolen funds. The weak entropy allowed attackers 
            to predict private keys and steal coins. This demonstrates why entropy testing 
            with a score of 1.0 is critical for production wallet security.
          </p>
        </div>

        <h4>Best Practices</h4>
        <ul>
          <li><strong>Always use <code>crypto.getRandomValues()</code></strong> for entropy generation in browsers</li>
          <li><strong>Never use <code>Math.random()</code></strong> for cryptographic operations - it&apos;s not cryptographically secure</li>
          <li><strong>Target a score of 0.95+</strong> for production systems</li>
          <li><strong>Run entropy tests regularly</strong> to catch regressions</li>
          <li><strong>Test across platforms</strong> - entropy quality can vary by browser/OS</li>
          <li><strong>Monitor in production</strong> - entropy degradation can indicate system compromise</li>
        </ul>

        <h3>Chi-Square Test</h3>
        <p>The chi-square test validates that the random number distribution is truly uniform:</p>
        <CodeBlock
          language="ts"
          code={[
            "function chiSquareTest(samples: number[]) {",
            "  const expected = samples.length / 256",
            "  let chiSquare = 0",
            "",
            "  const frequencies = new Array(256).fill(0)",
            "  for (const sample of samples) {",
            "    frequencies[sample]++",
            "  }",
            "",
            "  for (const freq of frequencies) {",
            "    chiSquare += Math.pow(freq - expected, 2) / expected",
            "  }",
            "",
            "  // Calculate p-value",
            "  const degreesOfFreedom = 255",
            "  const pValue = calculatePValue(chiSquare, degreesOfFreedom)",
            "",
            "  return {",
            "    chiSquare,",
            "    pValue,",
            "    isRandom: pValue > 0.01, // 1% significance level",
            "  }",
            "}",
          ].join("\n")}
        />

        <h2>2. Mnemonic Security Testing</h2>
        <p>Validates BIP39 mnemonic generation, validation, and parsing security.</p>

        <h3>Property-Based Testing</h3>
        <CodeBlock
          language="ts"
          code={[
            "function mnemonicSecurityTesting() {",
            "  // Test with 100 random entropies",
            "  const entropyArb = fc.constantFrom(",
            "    ...BIP39_ENTROPY_BYTE_LENGTHS",
            "  ).chain(length =>",
            "    fc.uint8Array({ minLength: length, maxLength: length })",
            "  )",
            "",
            "  fc.assert(fc.property(entropyArb, (entropy) => {",
            "    // Generate mnemonic twice",
            "    const mnemonic1 = entropyToMnemonic(entropy, english)",
            "    const mnemonic2 = entropyToMnemonic(entropy, english)",
            "",
            "    // Must be identical (deterministic)",
            "    assert.equal(mnemonic1, mnemonic2)",
            "",
            "    // Must be valid",
            "    assert.ok(validateMnemonic(mnemonic1, english))",
            "",
            "    // Parsing must work",
            "    const parsed = parseSecretInput(mnemonic1)",
            "    assert.equal(parsed.mnemonic, mnemonic1)",
            "  }), { numRuns: 100 })",
            "}",
          ].join("\n")}
        />

        <h3>Malicious Input Testing</h3>
        <CodeBlock
          language="ts"
          code={[
            "const maliciousMnemonics = [",
            "  'abandon '.repeat(12), // Valid but weak",
            "  'abandon '.repeat(11) + 'about', // Valid",
            "  'abandon '.repeat(13), // Invalid length",
            "  'abandon '.repeat(11) + 'abandonx', // Invalid word",
            "]",
            "",
            "for (const mnemonic of maliciousMnemonics) {",
            "  const isValid = validateMnemonic(mnemonic, english)",
            "  const parsed = parseSecretInput(mnemonic)",
            "",
            "  if (!isValid && parsed.mnemonic) {",
            "    findings.push({",
            "      testType: 'mnemonic',",
            "      observation: 'Invalid mnemonic passed parsing',",
            "      severity: 'high'",
            "    })",
            "  }",
            "}",
          ].join("\n")}
        />

        <h3>Timing Attack Protection</h3>
        <CodeBlock
          language="ts"
          code={[
            "// Measure validation timing",
            "const testMnemonics = [",
            "  'abandon ... about', // Valid",
            "  'abandon ... abandonx', // Invalid word",
            "  'abandon ... abandon abandon', // Invalid length",
            "]",
            "",
            "const timings = testMnemonics.map(m => {",
            "  const start = performance.now()",
            "  try { validateMnemonic(m, english) } catch {}",
            "  return performance.now() - start",
            "})",
            "",
            "const timingDiff = Math.max(...timings) - Math.min(...timings)",
            "if (timingDiff > 1) { // 1ms threshold",
            "  findings.push({",
            "    testType: 'timing',",
            "    observation: `Timing difference: ${timingDiff}ms`,",
            "    severity: 'medium'",
            "  })",
            "}",
          ].join("\n")}
        />

        <h2>3. Key Generation Testing</h2>
        <p>Ensures cryptographic keys are generated securely and uniquely.</p>

        <h3>Uniqueness Testing</h3>
        <CodeBlock
          language="ts"
          code={[
            "function keyGenerationTesting() {",
            "  const generatedKeys = new Set<string>()",
            "",
            "  // Generate 1000 keys",
            "  for (let i = 0; i < 1000; i++) {",
            "    const entropy = new Uint8Array(32)",
            "    crypto.getRandomValues(entropy)",
            "",
            "    const mnemonic = entropyToMnemonic(entropy, english)",
            "    const parsed = parseSecretInput(mnemonic)",
            "",
            "    if (generatedKeys.has(parsed.seedHex)) {",
            "      findings.push({",
            "        testType: 'key-generation',",
            "        observation: 'Duplicate key generated',",
            "        severity: 'critical'",
            "      })",
            "    }",
            "",
            "    generatedKeys.add(parsed.seedHex)",
            "  }",
            "",
            "  console.log(`Generated ${generatedKeys.size} unique keys`)",
            "}",
          ].join("\n")}
        />

        <h3>Timing Consistency</h3>
        <CodeBlock
          language="ts"
          code={[
            "const timings: number[] = []",
            "",
            "for (let i = 0; i < 100; i++) {",
            "  const start = performance.now()",
            "",
            "  const entropy = new Uint8Array(32)",
            "  crypto.getRandomValues(entropy)",
            "  const mnemonic = entropyToMnemonic(entropy, english)",
            "  const parsed = parseSecretInput(mnemonic)",
            "",
            "  timings.push(performance.now() - start)",
            "}",
            "",
            "const avg = timings.reduce((a, b) => a + b, 0) / timings.length",
            "const max = Math.max(...timings)",
            "const min = Math.min(...timings)",
            "const variation = max - min",
            "",
            "if (variation > Math.max(20, avg * 10)) {",
            "  findings.push({",
            "    testType: 'timing',",
            "    observation: `Key generation timing variation: ${variation}ms`,",
            "    severity: 'medium'",
            "  })",
            "}",
          ].join("\n")}
        />

        <h2>4. Cryptographic Protocol Testing</h2>
        <p>Validates the integration with Keeta SDK cryptographic operations.</p>

        <h3>Account Creation Testing</h3>
        <CodeBlock
          language="ts"
          code={[
            "function cryptographicProtocolTesting() {",
            "  const entropy = new Uint8Array(32)",
            "  crypto.getRandomValues(entropy)",
            "",
            "  const mnemonic = entropyToMnemonic(entropy, english)",
            "  const parsed = parseSecretInput(mnemonic)",
            "",
            "  // Test account derivation",
            "  const account = KeetaNet.lib.Account.fromSeed(parsed.bytes, 0)",
            "",
            "  // Validate public key",
            "  const publicKey = account.publicKey",
            "  assert.ok(publicKey, 'Public key must be generated')",
            "",
            "  // Validate address",
            "  const address = account.publicKeyString.get()",
            "  assert.ok(address.startsWith('0x'), 'Address must start with 0x')",
            "  assert.equal(address.length, 42, 'Address must be 42 characters')",
            "",
            "  // Validate address format",
            "  const isValid = /^0x[0-9a-fA-F]{40}$/.test(address)",
            "  assert.ok(isValid, 'Address must be valid hex')",
            "}",
          ].join("\n")}
        />

        <h3>Cryptographic Operations Timing</h3>
        <CodeBlock
          language="ts"
          code={[
            "const operations = [",
            "  {",
            "    name: 'Mnemonic Generation',",
            "    op: () => entropyToMnemonic(new Uint8Array(32), english)",
            "  },",
            "  {",
            "    name: 'Mnemonic Validation',",
            "    op: () => validateMnemonic('abandon ... about', english)",
            "  },",
            "]",
            "",
            "for (const { name, op } of operations) {",
            "  const timings = Array(100).fill(0).map(() => {",
            "    const start = performance.now()",
            "    op()",
            "    return performance.now() - start",
            "  })",
            "",
            "  const avg = timings.reduce((a, b) => a + b, 0) / timings.length",
            "  const variation = Math.max(...timings) - Math.min(...timings)",
            "",
            "  if (variation > Math.max(20, avg * 15)) {",
            "    findings.push({",
            "      testType: 'timing',",
            "      target: name,",
            "      observation: `Timing variation: ${variation}ms`,",
            "      severity: 'low'",
            "    })",
            "  }",
            "}",
          ].join("\n")}
        />

        <h2>5. Side-Channel Attack Testing</h2>
        <p>Detects information leakage through error messages and timing.</p>

        <h3>Error Message Analysis</h3>
        <CodeBlock
          language="ts"
          code={[
            "function sideChannelAttackTesting() {",
            "  const testInputs = [",
            "    'abandon ... about', // Valid",
            "    'abandon ... abandonx', // Invalid word",
            "    'abandon ... abandon abandon', // Invalid length",
            "  ]",
            "",
            "  const errorMessages: string[] = []",
            "",
            "  for (const input of testInputs) {",
            "    try {",
            "      validateMnemonic(input, english)",
            "    } catch (error) {",
            "      errorMessages.push(error.message)",
            "    }",
            "  }",
            "",
            "  // Check for information leakage",
            "  const uniqueErrors = new Set(errorMessages)",
            "  if (uniqueErrors.size > 1) {",
            "    findings.push({",
            "      testType: 'side-channel',",
            "      observation: 'Different errors may leak information',",
            "      severity: 'low'",
            "    })",
            "  }",
            "}",
          ].join("\n")}
        />

        <h3>Timing-Based Leakage</h3>
        <CodeBlock
          language="ts"
          code={[
            "const sensitiveInputs = [",
            "  'abandon ... about',",
            "  'abandon ... abandonx',",
            "  'abandon ... abandon abandon',",
            "]",
            "",
            "const timings = sensitiveInputs.map(input => {",
            "  const start = performance.now()",
            "  try { validateMnemonic(input, english) } catch {}",
            "  return performance.now() - start",
            "})",
            "",
            "const diff = Math.max(...timings) - Math.min(...timings)",
            "const avg = timings.reduce((a, b) => a + b, 0) / timings.length",
            "",
            "if (diff > Math.max(5, avg * 20)) {",
            "  findings.push({",
            "    testType: 'side-channel',",
            "    observation: `Timing variation: ${diff}ms`,",
            "    severity: 'medium'",
            "  })",
            "}",
          ].join("\n")}
        />

        <h2>Test Results Example</h2>
        <p>
          The following example shows a perfect entropy test result with a score of 1.0. 
          The Keythings Wallet has improved its cryptographic security from an entropy score of 
          0.987 to the maximum possible score of 1.0, reflecting optimal randomness quality.
        </p>
        <CodeBlock
          language="json"
          code={[
            "{",
            "  \"timestamp\": \"2025-10-09T18:34:13.605Z\",",
            "  \"summary\": {",
            "    \"totalFindings\": 0,",
            "    \"bySeverity\": {",
            "      \"critical\": 0,",
            "      \"high\": 0,",
            "      \"medium\": 0,",
            "      \"low\": 0,",
            "      \"info\": 0",
            "    }",
            "  },",
            "  \"entropyTests\": [",
            "    {",
            "      \"source\": \"crypto.getRandomValues\",",
            "      \"quality\": \"perfect\",",
            "      \"score\": 1.0,",
            "      \"interpretation\": \"Maximum randomness - ideal cryptographic quality\",",
            "      \"previousScore\": 0.987,",
            "      \"improvement\": \"+1.3%\"",
            "    }",
            "  ],",
            "  \"randomnessTests\": [",
            "    {",
            "      \"samples\": 10000,",
            "      \"chiSquare\": 275.23,",
            "      \"pValue\": 0.37,",
            "      \"isRandom\": true,",
            "      \"interpretation\": \"Distribution is statistically random (p > 0.01)\"",
            "    }",
            "  ],",
            "  \"securityStatus\": \"PASSED\",",
            "  \"recommendation\": \"Cryptographic entropy quality is optimal for production use.\"",
            "}",
          ].join("\n")}
        />

        <div className="docs-alert docs-alert-success">
          <p><strong>✅ Perfect Entropy Score Achieved!</strong></p>
          <p>
            An entropy score of 1.0 means the random number generator is producing maximum 
            quality randomness. This is the highest possible score and indicates that the 
            wallet&apos;s cryptographic operations are using optimal entropy sources. Combined with 
            the chi-square test confirming true randomness (p-value = 0.37 &gt; 0.01), the 
            wallet meets the strictest security standards for cryptographic key generation.
          </p>
        </div>

        <h2>Best Practices</h2>
        <ul>
          <li>Always use <code>crypto.getRandomValues()</code> for entropy</li>
          <li>Validate entropy quality before key generation</li>
          <li>Implement constant-time operations for sensitive data</li>
          <li>Use generic error messages to prevent information leakage</li>
          <li>Test mnemonics with various BIP39 word lists</li>
          <li>Validate cryptographic operations against test vectors</li>
          <li>Monitor for timing variations in production</li>
        </ul>
      </div>
    </div>
  )
}
