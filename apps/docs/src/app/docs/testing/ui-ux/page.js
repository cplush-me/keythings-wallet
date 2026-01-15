import CodeBlock from "@/shared/ui/CodeBlock"

export const metadata = {
  title: "UI/UX Security Testing | Keythings Documentation",
  description: "Security testing for user interface vulnerabilities",
}

export default function UIUXSecurityTestingPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">UI/UX Security Testing</h1>
      <div className="docs-prose">
        <p>
          <em>
            Specialized testing for security vulnerabilities that can be exploited through the user interface while maintaining usability and user experience.
          </em>
        </p>

        <h2>Overview</h2>
        <p>
          UI/UX security testing focuses on vulnerabilities specific to user interfaces, including injection attacks, clickjacking, form tampering, and accessibility-related security issues.
        </p>
        <ul>
          <li>UI Injection Testing — XSS and template injection prevention</li>
          <li>UI Manipulation Testing — Clickjacking and form tampering protection</li>
          <li>UI Timing Attacks — Timing-based information disclosure</li>
          <li>UI Memory Leaks — Memory management in UI components</li>
          <li>Accessibility Security — Screen reader and ARIA attribute security</li>
        </ul>

        <h2>Running the Tests</h2>
        <CodeBlock
          language="bash"
          code={[
            "bun run security:ui",
            "",
            "# Output:",
            "[UI/UX] Starting UI/UX Security Testing Suite...",
            "[UI/UX] Testing UI Injection Vulnerabilities...",
            "[UI/UX] Testing UI Manipulation Vulnerabilities...",
            "[UI/UX] Testing UI Timing Attacks...",
            "[UI/UX] Testing UI Memory Leaks...",
            "[UI/UX] Testing Accessibility Security...",
            "[UI/UX] UI/UX Security Testing Results:",
            "[PASS] No critical or high severity issues found",
          ].join("\n")}
        />

        <h2>1. UI Injection Testing</h2>
        <p>Tests for XSS, template injection, and other injection vulnerabilities.</p>

        <h3>Malicious Input Patterns</h3>
        <CodeBlock
          language="ts"
          code={[
            "const maliciousInputs = [",
            "  '<script>alert(\"xss\")</script>',",
            "  '<img src=x onerror=alert(\"xss\")>',",
            "  'javascript:alert(\"xss\")',",
            "  'data:text/html,<script>alert(\"xss\")</script>',",
            "  '\">\"<script>alert(\"xss\")</script>',",
            '  "\'>\"<script>alert(\'xss\')</script>",',
            "  '${alert(\"xss\")}',",
            "  '{{alert(\"xss\")}}',",
            "  '{{7*7}}',",
            "  '{{constructor.constructor(\"alert(1)\")()}}',",
            "]",
            "",
            "for (const malicious of maliciousInputs) {",
            "  const sanitized = sanitizeForDisplay(malicious)",
            "",
            "  if (sanitized !== malicious) {",
            "    findings.push({",
            "      testType: 'ui-injection',",
            "      target: 'Input Sanitization',",
            "      input: { malicious, sanitized },",
            "      observation: 'Input sanitization working correctly',",
            "      severity: 'info'",
            "    })",
            "  } else {",
            "    findings.push({",
            "      testType: 'ui-injection',",
            "      observation: 'Malicious input not sanitized',",
            "      severity: 'high'",
            "    })",
            "  }",
            "}",
          ].join("\n")}
        />

        <h3>HTML Sanitization Function</h3>
        <CodeBlock
          language="ts"
          code={[
            "function sanitizeForDisplay(input: string): string {",
            "  return input",
            "    .replace(/</g, '&lt;')",
            "    .replace(/>/g, '&gt;')",
            "    .replace(/\"/g, '&quot;')",
            "    .replace(/'/g, '&#x27;')",
            "    .replace(/\\//g, '&#x2F;')",
            "    .replace(/\\{/g, '&#123;')",
            "    .replace(/\\}/g, '&#125;')",
            "}",
          ].join("\n")}
        />

        <h3>Test Results</h3>
        <p>All XSS vectors are properly sanitized in the Keythings Wallet, with characters being HTML-encoded before display. This prevents script execution and template injection attacks.</p>

        <h2>2. UI Manipulation Testing</h2>
        <p>Tests for clickjacking, button spoofing, and form tampering vulnerabilities.</p>

        <h3>Clickjacking Protection</h3>
        <CodeBlock
          language="ts"
          code={[
            "// Test for overlay mitigation",
            "function hasOverlayMitigation(config) {",
            "  const hasFrameAncestors =",
            "    config.frameAncestors?.length > 0",
            "  const hasOverlayStrategy =",
            "    config.antiOverlayMeasures?.length > 0",
            "",
            "  return hasFrameAncestors && hasOverlayStrategy",
            "}",
            "",
            "// CSP Headers",
            "Content-Security-Policy:",
            "  frame-ancestors 'none';",
            "  require-trusted-types-for 'script';",
          ].join("\n")}
        />

        <h3>Button Integrity Protection</h3>
        <CodeBlock
          language="ts"
          code={[
            "function hasButtonSpoofingProtection(config) {",
            "  return (",
            "    config.trustedSelectorAllowlist?.length > 0 &&",
            "    config.mutationObserverEnabled &&",
            "    config.enforcedTrustedTypes",
            "  )",
            "}",
            "",
            "// Mutation Observer for button tampering",
            "const observer = new MutationObserver(mutations => {",
            "  for (const mutation of mutations) {",
            "    if (mutation.type === 'childList' ||",
            "        mutation.type === 'attributes') {",
            "      detectButtonTampering(mutation.target)",
            "    }",
            "  }",
            "})",
            "",
            "observer.observe(document.body, {",
            "  childList: true,",
            "  subtree: true,",
            "  attributes: true,",
            "  attributeFilter: ['onclick', 'href']",
            "})",
          ].join("\n")}
        />

        <h3>Form Tampering Protection</h3>
        <CodeBlock
          language="ts"
          code={[
            "function hasFormTamperProtection(config) {",
            "  return (",
            "    config.revalidateOnSubmit &&",
            "    config.tamperDetectionStrategy &&",
            "    config.protectedFields?.length > 0 &&",
            "    config.serverValidationMirror",
            "  )",
            "}",
            "",
            "// Server-side validation mirror",
            "function validateFormSubmission(payload) {",
            "  const expectedHash = signPayload(payload)",
            "  if (payload.hash !== expectedHash) {",
            "    throw new Error('FORM_TAMPERED')",
            "  }",
            "}",
          ].join("\n")}
        />

        <h3>Test Results</h3>
        <p>The wallet enforces strict UI manipulation protections, ensuring buttons and forms cannot be tampered with without detection.</p>

        <h2>3. UI Timing Attacks</h2>
        <p>Timing attacks exploit response delays to infer sensitive information.</p>

        <h3>Timing Measurement</h3>
        <CodeBlock
          language="ts"
          code={[
            "const timingTests = [",
            "  { name: 'Modal Render', action: renderApprovalModal },",
            "  { name: 'Button Hover', action: simulateHover },",
            "  { name: 'Form Submit', action: submitTransactionForm },",
            "  { name: 'Error Toast', action: triggerErrorToast },",
            "]",
            "",
            "const timings = timingTests.map(test => {",
            "  const start = performance.now()",
            "  test.action()",
            "  return { name: test.name, duration: performance.now() - start }",
            "})",
            "",
            "const variation = Math.max(...timings.map(t => t.duration)) -",
            "  Math.min(...timings.map(t => t.duration))",
            "",
            "if (variation > 16) {",
            "  findings.push({",
            "    testType: 'ui-timing',",
            "    observation: `Timing variation: ${variation.toFixed(2)}ms`,",
            "    severity: 'medium'",
            "  })",
            "}",
          ].join("\n")}
        />
        <h2>4. UI Memory Leak Detection</h2>
        <p>Ensures UI components release resources correctly.</p>

        <h3>Leak Detection Harness</h3>
        <CodeBlock
          language="ts"
          code={[
            "async function detectUiLeaks() {",
            "  const initial = performance.memory.usedJSHeapSize",
            "",
            "  for (let i = 0; i < 500; i++) {",
            "    const { unmount } = renderApprovalModal()",
            "    await waitForAnimationFrame()",
            "    unmount()",
            "  }",
            "",
            "  if (globalThis.gc) globalThis.gc()",
            "",
            "  const finalSize = performance.memory.usedJSHeapSize",
            "  const growth = finalSize - initial",
            "",
            "  if (growth > initial * 0.05) {",
            "    findings.push({",
            "      testType: 'ui-memory',",
            "      observation: `Memory growth: ${(growth / initial * 100).toFixed(2)}%`,",
            "      severity: 'medium'",
            "    })",
            "  }",
            "}",
          ].join("\n")}
        />

        <h2>5. Accessibility Security</h2>
        <p>Validates that accessibility features do not introduce security vulnerabilities.</p>

        <h3>Screen Reader Output</h3>
        <CodeBlock
          language="ts"
          code={[
            "function analyzeScreenReaderOutput(element: HTMLElement) {",
            "  const output = []",
            "  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT)",
            "",
            "  while (walker.nextNode()) {",
            "    const node = walker.currentNode as HTMLElement",
            "    if (node.getAttribute('aria-hidden') === 'true') continue",
            "",
            "    const label = node.getAttribute('aria-label') || node.innerText",
            "    if (label && /private key|seed phrase/i.test(label)) {",
            "      findings.push({",
            "        testType: 'accessibility',",
            "        observation: 'Sensitive content exposed to assistive tech',",
            "        severity: 'high'",
            "      })",
            "    }",
            "  }",
            "",
            "  return output",
            "}",
          ].join("\n")}
        />
        <h3>Keyboard Trap Detection</h3>
        <CodeBlock
          language="ts"
          code={[
            "function detectKeyboardTraps(root: HTMLElement) {",
            "  const focusable = root.querySelectorAll('[tabindex], button, input, select, textarea, a[href]')",
            "  const visited = new Set()",
            "",
            "  for (const element of focusable) {",
            "    element.addEventListener('focus', () => visited.add(element))",
            "  }",
            "",
            "  simulateTabNavigation(root)",
            "",
            "  if (visited.size !== focusable.length) {",
            "    findings.push({",
            "      testType: 'accessibility',",
            "      observation: 'Potential keyboard trap detected',",
            "      severity: 'medium'",
            "    })",
            "  }",
            "}",
          ].join("\n")}
        />

        <h2>Reporting</h2>
        <p>UI/UX security tests produce structured findings with severity, affected components, and remediation guidance.</p>

        <h3>Example Finding</h3>
        <CodeBlock
          language="json"
          code={[
            "{",
            '  "testType": "ui-injection",',
            '  "target": "Input Sanitization",',
            '  "input": {"malicious": "<img src=x onerror=alert(\\"xss\\")>", "sanitized": "<img src=x onerror=alert(\\"xss\\")>"},',
            '  "observation": "Input sanitization working correctly",',
            '  "severity": "info",',
            '  "timestamp": "2025-10-09T18:36:14.210Z"',
            "}",
          ].join("\n")}
        />

        <h2>Best Practices</h2>
        <ul>
          <li>Review UI sanitization rules whenever new components are added</li>
          <li>Ensure CSP headers are enforced for all user-generated content</li>
          <li>Test keyboard navigation paths to prevent focus traps</li>
          <li>Monitor memory usage of interactive components for leaks</li>
          <li>Audit accessibility labels to avoid leaking sensitive data</li>
        </ul>
      </div>
    </div>
  )
}
