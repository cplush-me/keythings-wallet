export const metadata = {
  title: "Security-first UI Components — Keythings Wallet Docs",
  description:
    "How Keythings Wallet's custom UI components defend against tampering, overlays, and malicious input.",
  alternates: { canonical: "/docs/security/ui-hardening" },
}

export default function SecurityUiHardeningPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Security-first UI Components</h1>
      <div className="docs-prose">
        <p>
          <em>
            Keythings Wallet treats the user interface as a security boundary. The custom component library is designed to
            detect tampering, block unsafe input, and make critical actions auditable — not just to look consistent.
          </em>
        </p>

        <h2>Why a Custom UI Library?</h2>
        <p>
          Many applications can safely use generic UI kits. A browser extension wallet cannot. Keythings Wallet shares a
          page with arbitrary websites and other extensions, so we assume that scripts can modify the DOM or draw overlays
          after React has rendered.
        </p>
        <p>
          For that reason, high-risk actions, inputs, and forms run through security-aware primitives instead of raw
          <code>&lt;button&gt;</code> and <code>&lt;input&gt;</code> elements. This section explains how those components protect
          you while you use the wallet.
        </p>

        <h2>Secure Action Buttons</h2>
        <p>
          Sensitive actions — such as approving transactions, exporting secrets, or deleting wallets — are surfaced through
          a dedicated <code>ActionButton</code> component inside the extension UI. Under the hood, these buttons are
          monitored by a security helper called <code>enforceActionButtonSecurity</code>.
        </p>

        <h3>DOM Tampering Detection</h3>
        <p>
          The wallet continuously checks that what you see on screen still matches what the code intended:
        </p>
        <ul>
          <li>
            A <code>MutationObserver</code> watches the underlying button element for changes.
          </li>
          <li>
            It re-reads the button label, description, and <code>type</code> attribute from the DOM.
          </li>
          <li>
            If any of these differ from the original values (for example, if "Reject" were silently changed to
            "Approve"), the button is immediately disabled and a high-severity security event is logged.
          </li>
        </ul>
        <p>
          This makes it much harder for injected scripts or compromised extensions to trick you by rewriting the text on a
          critical confirmation button.
        </p>

        <h3>Overlay &amp; Clickjacking Detection</h3>
        <p>
          The wallet also defends against overlays that try to capture or misdirect clicks:
        </p>
        <ul>
          <li>
            On a short interval, the extension checks which DOM element sits at the centre of each secure action button
            using <code>document.elementFromPoint</code>.
          </li>
          <li>
            If a different element is found on top of the button (and it is not a child of the button), the wallet marks
            that button as overlayed.
          </li>
          <li>
            A <code>suspicious_activity</code> event is recorded with details about the overlay element.
          </li>
        </ul>
        <p>
          This is a defence against clickjacking-style attacks where an attacker draws a fake UI over the real wallet
          controls.
        </p>

        <h3>Development-mode Safety</h3>
        <p>
          In development builds, these aggressive checks are disabled to avoid false positives from React Fast Refresh and
          hot reloading. In production (the version users install from the store), the protections are fully enabled.
        </p>

        <h2>Input Sanitisation &amp; Suspicious Input Logging</h2>
        <p>
          User-controlled text that flows into critical operations — such as addresses, token amounts, and memo fields — is
          sanitised at the UI layer before it ever reaches the wallet core.
        </p>
        <ul>
          <li>
            Helper functions such as <code>sanitizeUserInput</code> and <code>sanitizeAndReportInput</code> remove null
            bytes, script tags, inline event handlers, <code>javascript:</code> URLs, template delimiters, backticks, and
            raw <code>&lt;</code>/<code>&gt;</code> characters.
          </li>
          <li>
            Inputs can be restricted to specific modes (for example <code>address</code>, <code>numeric</code>, or
            <code>note</code>) so that unexpected characters are blocked at the source.
          </li>
          <li>
            When the sanitizer has to strip out unsafe content or detects suspicious patterns, the wallet logs a
            <code>malicious_input</code> event via the internal security monitor.
          </li>
        </ul>
        <p>
          These checks help reduce the impact of copy-paste attacks, invisible control characters, and other tricks that
          can influence how data is interpreted downstream.
        </p>

        <h2>Form Integrity &amp; Tamper Checks</h2>
        <p>
          For multi-step flows like sending tokens, the wallet verifies that the transaction you submit still matches what
          you reviewed on the confirmation screen.
        </p>
        <ul>
          <li>
            When you review a transaction, the wallet takes an "integrity snapshot" of key fields such as the recipient
            address, selected token, and amount.
          </li>
          <li>
            Just before submission, the extension recomputes those values from the current UI state and compares them to
            the snapshot.
          </li>
          <li>
            If anything has changed unexpectedly (for example due to a script trying to race the UI), the wallet rejects
            the submission, forces a re-review, and logs a high-severity <code>unauthorized_access</code> event.
          </li>
        </ul>
        <p>
          This protects against last-moment mutations of transaction details between the review and the final approval.
        </p>

        <h2>How This Compares to Generic UI Kits</h2>
        <p>
          Popular UI libraries (such as shadcn/ui, MUI, or Chakra) focus on visual consistency and accessibility. They are
          excellent building blocks for many applications, but they generally assume that the DOM is honest and that
          scripts will not attempt to tamper with rendered elements.
        </p>
        <p>
          Keythings Wallet adds a layer of security on top of the visual design:
        </p>
        <ul>
          <li>
            High-risk confirmation buttons are monitored for label, description, and behaviour changes.
          </li>
          <li>
            Overlays on top of those buttons are actively detected and recorded.
          </li>
          <li>
            Inputs feeding into sensitive operations are sanitised and tracked for suspicious content.
          </li>
          <li>
            Multi-step forms take integrity snapshots and will not submit if transaction details drift from what you saw.
          </li>
        </ul>
        <p>
          Together, these measures make the wallet more resilient to UI-level attacks than applications that rely
          exclusively on generic component libraries.
        </p>

        <h2>Who Benefits from These Protections?</h2>
        <p>
          These protections are active for everyone using the production extension — they are not just developer tools.
        </p>
        <ul>
          <li>
            <strong>Everyday users</strong> gain stronger guarantees that the actions they approve in the UI match what the
            wallet actually submits.
          </li>
          <li>
            <strong>dApp users</strong> benefit whenever a site triggers wallet flows, because the same secure components are
            used for those approvals.
          </li>
          <li>
            <strong>Auditors and developers</strong> can inspect and rely on these primitives when reviewing the extension or
            building on top of it.
          </li>
        </ul>
        <p>
          The goal is simple: make UI manipulation attacks harder to pull off, easier to detect, and safer to recover
          from, without requiring users to change how they interact with the wallet.
        </p>
      </div>
    </div>
  )
}
