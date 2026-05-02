import MermaidDiagram from "@/shared/ui/MermaidDiagram"

export const metadata = {
  title: "External Security Audit Guide — Keythings Wallet Docs",
  description:
    "End-to-end guide for external security auditors reviewing the Keythings Extension Wallet, including data-flow diagrams and audit checklists.",
  alternates: { canonical: "/docs/security/auditor-guide" },
}

export default function ExternalAuditGuidePage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">External Security Audit Guide</h1>
      <div className="docs-prose">
        <p>
          <em>
            This guide is written for independent security reviewers assessing the Keythings Extension Wallet. It maps the
            codebase to concrete trust boundaries, diagrams the data flows, and provides a practical checklist so audits
            can focus on real risk, not guesswork.
          </em>
        </p>

        <h2>1. Scope &amp; Threat Model (At a Glance)</h2>
        <p>Keythings Wallet is a Manifest V3 browser extension with the following major components:</p>
        <ul>
          <li>
            <strong>Inpage provider &amp; content script:</strong> Injects <code>window.keeta</code> into allowlisted origins and
            forwards requests into the extension runtime.
          </li>
          <li>
            <strong>Background service worker:</strong> Hosts the wallet provider handler, key lifecycle, capability tokens,
            origin approvals, and network access.
          </li>
          <li>
            <strong>Popup UI:</strong> Surfaces balances, approvals, and network state to users and drives all sensitive
            confirmation flows.
          </li>
          <li>
            <strong>Secure storage and session cache:</strong> Wraps seeds and secrets using Argon2id and AES-GCM; keeps
            decrypted material only in memory while unlocked.
          </li>
          <li>
            <strong>@keetanetwork/wallet-core:</strong> Shared library that wraps Keeta SDK primitives for accounts,
            transactions, and network integration.
          </li>
          <li>
            <strong>Performance Native Modules:</strong> Rust-powered ASN.1 parsing via <code>asn1-napi-rs</code> for high-performance, memory-safe data processing.
          </li>
          <li>
            <strong>Effect Architecture:</strong> Complete migration to Effect TS for structural concurrency, resource management, and type-safe RPC communication.
          </li>
        </ul>
        <p>
          The primary attacker model assumes malicious web content (dApps, injected scripts), potentially malicious
          browser extensions, and network adversaries trying to tamper with or replay traffic. The wallet is designed so
          that the compromise or misbehaviour of one origin does not grant global power over user funds.
        </p>

        <h2>2. High-Level Data Flow</h2>
        <p>
          The diagram below shows how data moves between a dApp, the extension, secure storage, and the Keeta network.
          Nodes are annotated with the key files and trust boundaries you should review.
        </p>

        <div className="not-prose bg-gray-100 rounded-lg p-4 overflow-x-auto">
          <MermaidDiagram
            forceLight={true}
            fileName="external-audit-high-level-data-flow"
            code={`%%{init: {'theme': 'base', 'themeVariables': { 'primaryColor': '#fff', 'background': '#fff', 'mainBkg': '#fff', 'nodeBorder': '#333', 'lineColor': '#333'}}}%%
flowchart TD
  %% Lucidchart-Style Theme
  classDef default font-family:Arial,sans-serif,fill:#ffffff,stroke:#333333,color:#333333;
  classDef process fill:#ffffff,stroke:#333333,stroke-width:1px,rx:5,ry:5;
  classDef database fill:#ffffff,stroke:#333333,stroke-width:1px;
  classDef subroutine fill:#ffffff,stroke:#333333,stroke-width:1px,rx:0,ry:0;
  classDef actor fill:#ffffff,stroke:#333333,stroke-width:1px,rx:0,ry:0;

  %% Browser Context
  subgraph BrowserContext ["Browser Context"]
    direction TB
    DApp["dApp JS"]:::process
    Inpage["Inpage Provider"]:::process
  end

  %% Extension Context
  subgraph ExtensionContext ["Extension Context"]
    direction TB
    Content["Content Script"]:::process
    
    subgraph Background ["Background Services"]
      Service["Service Worker"]:::process
      Handler["Wallet Handler"]:::process
      Session["Session Controller"]:::process
      SecureClient["Secure Client"]:::process
    end
  end

  %% Storage Context
  subgraph StorageContext ["Persistence"]
    Local[("Local Storage")]:::database
    Vault[("Encrypted Vault")]:::database
  end

  %% Network Context
  subgraph NetworkContext ["Network & APIs"]
    WalletCore[["@keetanetwork/wallet-core"]]:::subroutine
    KeetaAPI["Keeta API"]:::process
    Coingecko["Coingecko API"]:::process
  end

  %% Connections
  DApp -->|"request()"| Inpage
  Inpage -->|"postMessage"| Content
  Content -->|"runtime.sendMessage"| Service
  Service --> Handler
  
  Handler --> Session
  Handler --> SecureClient
  SecureClient --> Vault
  Handler --> Local
  
  Handler --> WalletCore
  WalletCore --> KeetaAPI
  Handler --> Coingecko

  %% Layout Hints
  BrowserContext ~~~ ExtensionContext
  ExtensionContext ~~~ StorageContext
  ExtensionContext ~~~ NetworkContext

  %% Container Styles
  style BrowserContext fill:none,stroke:#cbd5e1,stroke-width:1px,stroke-dasharray: 5 5,color:#64748b
  style ExtensionContext fill:none,stroke:#333333,stroke-width:2px,color:#000000
  style StorageContext fill:none,stroke:#cbd5e1,stroke-width:1px,stroke-dasharray: 5 5,color:#64748b
  style NetworkContext fill:none,stroke:#cbd5e1,stroke-width:1px,stroke-dasharray: 5 5,color:#64748b
  style Background fill:none,stroke:none
`}
          />
        </div>

        <p>
          <strong>Audit tip:</strong> Validate that all transitions across the browser/extension boundary go through explicit
          checks and schemas: <code>inject-provider.ts</code>, <code>runtime-messaging</code> helpers, and
          <code>wallet-provider-handler.ts</code>.
        </p>

        <h2>3. Key Management &amp; Vault Security</h2>
        <p>
          Secrets are handled entirely inside the extension&apos;s background context. The following diagram summarises the
          intended key lifecycle.
        </p>

        <div className="not-prose bg-gray-100 rounded-lg p-4 overflow-x-auto">
          <MermaidDiagram
            forceLight={true}
            fileName="external-audit-key-lifecycle"
            code={`%%{init: {'theme': 'base', 'themeVariables': { 'primaryColor': '#fff', 'background': '#fff', 'mainBkg': '#fff', 'nodeBorder': '#333', 'lineColor': '#333'}}}%%
flowchart TD
  %% Lucidchart-Style Theme
  classDef default font-family:Arial,sans-serif,fill:#ffffff,stroke:#333333,color:#333333;
  classDef process fill:#ffffff,stroke:#333333,stroke-width:1px,rx:5,ry:5;
  classDef database fill:#ffffff,stroke:#333333,stroke-width:1px;
  classDef subroutine fill:#ffffff,stroke:#333333,stroke-width:1px,rx:0,ry:0;
  classDef actor fill:#ffffff,stroke:#333333,stroke-width:1px,rx:0,ry:0;

  %% User Actions
  subgraph UserAction ["User Actions"]
    direction TB
    User["User"]:::actor
    Unlock["Unlock Flow"]:::process
  end

  %% Cryptographic Operations
  subgraph CryptoOps ["Cryptographic Operations"]
    direction TB
    Argon["Argon2id KDF"]:::subroutine
    Encrypt["AES-GCM Encrypt"]:::subroutine
    ArgonUnlock["Argon2id Verify"]:::subroutine
    Decrypt["AES-GCM Decrypt"]:::subroutine
    Derive["Derive Child Keys"]:::subroutine
  end

  %% Storage
  subgraph Storage ["Persistence"]
    Store[("Encrypted Vault")]:::database
  end

  %% In-Memory State
  subgraph Memory ["In-Memory State"]
    Create["Entropy / Seed"]:::process
    InMemory["Unlocked Seed Cache"]:::process
    Use["Sign Transactions"]:::process
    Zeroise["Zeroise Memory"]:::process
  end

  %% Creation Flow
  User -->|"Create / Import"| Create
  Create --> Argon
  Argon --> Encrypt
  Encrypt --> Store

  %% Unlock Flow
  User -->|"Unlock"| Unlock
  Unlock -->|"Read"| Store
  Store --> ArgonUnlock
  ArgonUnlock --> Decrypt
  Decrypt --> InMemory
  InMemory --> Derive
  Derive --> Use

  %% Locking Flow
  Use -->|"Timeout / Lock"| Zeroise
  Zeroise -->|"Clear"| InMemory

  %% Layout Hints
  UserAction ~~~ CryptoOps
  CryptoOps ~~~ Memory
  Memory ~~~ Storage

  %% Container Styles
  style UserAction fill:none,stroke:#cbd5e1,stroke-width:1px,stroke-dasharray: 5 5,color:#64748b
  style CryptoOps fill:none,stroke:#333333,stroke-width:2px,color:#000000
  style Storage fill:none,stroke:#cbd5e1,stroke-width:1px,stroke-dasharray: 5 5,color:#64748b
  style Memory fill:none,stroke:#333333,stroke-width:2px,color:#000000
`}
          />
        </div>

        <p>
          <strong>Audit checklist (keys):</strong>
        </p>
        <ul>
          <li>
            Verify AES-GCM is used with fresh nonces and that salts and KDF parameters are stored alongside ciphertexts.
          </li>
          <li>
            Inspect <code>secure-store-client.ts</code>, <code>secure-store.ts</code>, and <code>unlocked-seed-cache.ts</code> for
            explicit zeroisation and lock/timeout handling.
          </li>
          <li>
            Validate that no secrets are written to logs, error messages, or browser storage (including crash paths).
          </li>
        </ul>

        <h2>4. RPC &amp; Approval Pipeline</h2>
        <p>
          The most security-sensitive path is the JSON-RPC pipeline that connects dApps to signing and transaction
          functionality. The sequence below outlines the expected control points.
        </p>

        <div className="not-prose bg-gray-100 rounded-lg p-4 overflow-x-auto">
          <MermaidDiagram
            forceLight={true}
            fileName="external-audit-rpc-approval-pipeline"
            code={`sequenceDiagram
            participant DApp as dApp (origin)
          participant Inpage as Inpage Provider
          participant Content as Content Script
          participant SW as Service Worker
          participant Handler as wallet-provider-handler
          participant Popup as Popup / Approval UI
          participant Network as Keeta Network

  DApp->>Inpage: provider.request({method, params})
  Inpage->>Content: postMessage (typed envelope)
  Content->>SW: chrome.runtime.sendMessage
  Note right of SW: Effect RPC transport layer
  SW->>Handler: handleRuntimeMessage(message, sender)
  Handler->>Handler: Validate via Effect Schema / Zod
  SW->>Handler: Dispatch via @effect/rpc router

  Handler->>Handler: requireTrustedContentSender(sender, message)
          Note right of Handler: Checks extension ID<br />sender.tab<br />origin protocol<br />top-level frame<br />URL/origin consistency

  Handler->>Handler: ensureOriginIsAllowlisted(origin)
          alt First-time / missing approval
    Handler->>Handler: ensureOriginApproval(origin, pageUrl, caps)
    Handler->>Popup: openWalletWindow() + pending approval
    Popup-->>Handler: User decision (approve / reject)
          end

  Handler->>Handler: ensureCapabilities(origin, pageUrl, caps)
  Handler->>Handler: requireCapabilityToken(origin, cap, token?)

          alt Read-only RPC
    Handler->>Network: Query via wallet-core / Keeta client
    Network-->>Handler: Data / error
          else Write / sign RPC
    Handler->>Popup: queuePendingDappRequest (tx / signature details)
    Popup-->>Handler: User decision
    Handler->>Network: Submit signed tx / operations
    Network-->>Handler: Receipt / error
          end

  Handler-->>SW: BackgroundResponse
  SW-->>Content: Response
  Content-->>Inpage: Response
  Inpage-->>DApp: Promise resolve / reject
`}
          />
        </div>

        <p>
          <strong>Audit checklist (RPC &amp; approvals):</strong>
        </p>
        <ul>
          <li>
            Review <code>handleRuntimeMessage</code> and <code>requireTrustedContentSender</code> to ensure non-extension
            senders and non-top-level frames are rejected.
          </li>
          <li>
            Confirm that <code>ensureOriginIsAllowlisted</code> enforces the documented allowlist (Keeta domains + localhost
            dev origins) and rejects unknown schemes (file://, chrome-extension://, etc.). All inputs are validated via <strong>Effect Schema</strong>.
          </li>
          <li>
            Validate that every signing or state-changing RPC path passes through capability checks
            (<code>ensureCapabilities</code>, <code>requireCapabilityToken</code>) and a user-facing approval flow.
          </li>
          <li>
            Use the <code>RPC Security Matrix</code> doc to cross-check that each method&apos;s implementation matches the
            documented security requirements.
          </li>
        </ul>

        <h2>5. Origin &amp; Capability Isolation</h2>
        <p>
          The wallet enforces strict origin isolation and capability scoping. Auditors should pay particular attention to
          these controls when modelling cross-site or malicious-dApp scenarios.
        </p>
        <ul>
          <li>
            Inspect <code>inject-provider.ts</code> to confirm that the provider is only injected on allowlisted origins and
            never into iframes or extension pages.
          </li>
          <li>
            Review origin permission storage (<code>dapp-request-store.ts</code>, origin permission state) and confirm that
            approvals are origin-scoped and revocable.
          </li>
          <li>
            Verify capability token structure and storage: tokens should be bound to origin + capability, have explicit TTLs,
            and be unusable across origins.
          </li>
          <li>
            Ensure network-switching and token/admin operations require more than simple origin approval (e.g., dedicated
            capabilities and approvals).
          </li>
          <li>
            Inpage provider messages pass through strict <strong>Effect Schema</strong> validation (or Zod in legacy adapters) before reaching the service worker.
          </li>
          <li>Service worker ports authenticate the extension ID and use <strong>@effect/rpc</strong> for type-safe inter-process communication, ensuring data integrity across context boundaries.</li>
        </ul>

        <h2>6. Logging, Telemetry &amp; Privacy</h2>
        <p>
          Observability is important for incident response, but logs must not leak secrets. The wallet uses structured
          logging via a dedicated secure logger.
        </p>
        <ul>
          <li>
            Review <code>secure-logger.ts</code> and related helpers to confirm that secrets (seeds, private keys, raw
            mnemonics, capability tokens) are never logged, even on error paths.
          </li>
          <li>
            Validate that logs use opaque identifiers or hashes where necessary instead of raw sensitive values.
          </li>

          <li>
            Check that no third-party telemetry or tracking libraries are present in the extension build.
          </li>
        </ul>

        <h2>7. Automated Security Testing</h2>
        <p>
          The monorepo ships several security-focused test suites. As an auditor, you can treat these as both evidence and
          tooling for your own review.
        </p>
        <ul>
          <li>
            From the wallet monorepo root (<code>keythings-monorepo</code>):
            <ul>
              <li>
                <code>bun run security:all</code> – runs comprehensive security suites, including fuzzing, cryptographic tests,
                UI security tests, and property-based checks.
              </li>
              <li>
                <code>bun run test</code> / <code>bun run test:all</code> – run unit, integration, and e2e suites.
              </li>
              <li>
                <code>bun run lint</code> – static analysis for TypeScript/ESLint rules.
              </li>
              <li>
                <code>bun run build</code> – production build validation.
              </li>
              <li>
                <code>bun audit</code> – dependency vulnerability scan.
              </li>
            </ul>
          </li>
          <li>
            Review the <code>testing/security-report</code> docs page for a narrative summary of recent security test runs and
            known residual issues.
          </li>
        </ul>

        <h2>8. Recommended Audit Process</h2>
        <ol>
          <li>
            <strong>Establish a clean environment:</strong> Clone the monorepo, install dependencies, and run
            <code>bun run check</code> and <code>bun run security:all</code> to ensure tests pass before changes.
          </li>
          <li>
            <strong>Review manifest &amp; build output:</strong> Check MV3 permissions, host allowlists, CSP, and web accessible
            resources. Confirm that no extraneous permissions are granted.
          </li>
          <li>
            <strong>Deep dive key management:</strong> Walk through secure storage, unlocking, and zeroisation logic, ensuring
            it aligns with the key lifecycle diagram.
          </li>
          <li>
            <strong>Trace RPC paths:</strong> For each RPC of interest, start at <code>window.keeta</code> and follow the path into
            <code>wallet-provider-handler.ts</code>, verifying origin/capability checks against the RPC Security Matrix doc.
          </li>
          <li>
            <strong>Abuse-case testing:</strong> Attempt to bypass approvals (e.g., replaying messages, spoofing origins,
            invoking RPCs from non-allowlisted origins) using your own tooling or automated tests.
          </li>
          <li>
            <strong>Report findings:</strong> Use the security contact in <code>SECURITY.md</code> and the primary Security docs
            page to coordinate responsible disclosure.
          </li>
        </ol>

        <p>
          With this guide and the diagrams above, external auditors should be able to quickly orient themselves in the
          codebase, understand the intended security model, and focus their effort on areas that matter most for end-user
          safety.
        </p>
      </div>
    </div >
  )
}
