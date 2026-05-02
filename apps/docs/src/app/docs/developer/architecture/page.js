import MermaidDiagram from "@/shared/ui/MermaidDiagram"
import Link from "next/link"

export const metadata = {
  title: "Architecture — Keythings Wallet Docs",
  description: "High-level architecture of the Keythings Wallet extension and @keetanetwork/wallet-core library.",
  alternates: { canonical: "/docs/developer/architecture" },
}

export default function ArchitecturePage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Architecture</h1>
      <div className="docs-prose">
        <p>
          <em>
            How the Manifest V3 extension and the reusable <code>@keetanetwork/wallet-core</code> library fit together in
            the Keythings Wallet monorepo.
          </em>
        </p>

        <h2>Monorepo layout</h2>
        <p>The open-source repository exposes two main pieces:</p>
        <ul>
          <li>
            <code>src/</code> — the Keythings Wallet browser extension (background/service worker, popup UI, content
            scripts, inpage provider, shared libs).
          </li>
          <li>
            <code>packages/wallet-core/</code> — the <code>@keetanetwork/wallet-core</code> TypeScript library, published as
            a standalone package.
          </li>
        </ul>
        <p>
          At the root, a Bun workspace configuration ensures the extension consumes <code>wallet-core</code> the same way
          external integrators would, keeping the public integration surface honest.
        </p>

        <h2>Extension components</h2>
        <h3>Background service worker</h3>
        <ul>
          <li>Implements the wallet provider handler and JSON-RPC bridge to dApps.</li>
          <li>Holds sensitive material only in memory while unlocked.</li>
          <li>Coordinates key lifecycle, capability grants, and network access rules.</li>
        </ul>

        <h3>MV3 architecture map</h3>
        <p>The diagram below shows how the main Manifest V3 entrypoints communicate and where data is stored.</p>
        <div className="not-prose bg-gray-100 rounded-lg p-4 overflow-x-auto">
          <MermaidDiagram
            forceLight={true}
            fileName="mv3-architecture-map"
            code={`%%{init: {'theme': 'base', 'themeVariables': { 'primaryColor': '#fff', 'background': '#fff', 'mainBkg': '#fff', 'nodeBorder': '#333', 'lineColor': '#333'}}}%%
flowchart TD
  %% Lucidchart-Style Theme
  classDef default font-family:Arial,sans-serif,fill:#ffffff,stroke:#333333,color:#333333;
  classDef process fill:#ffffff,stroke:#333333,stroke-width:1px,rx:5,ry:5;
  classDef database fill:#ffffff,stroke:#333333,stroke-width:1px;
  classDef subroutine fill:#ffffff,stroke:#333333,stroke-width:1px,rx:0,ry:0;
  
  %% Page Context
  subgraph PageContext ["Web Page Context"]
    direction TB
    DApp["dApp (window.keeta)"]:::process
    Inpage["Inpage Provider"]:::process
  end

  %% Content Script Context
  subgraph ContentContext ["Content Script Context"]
    Content["Content Script"]:::process
  end

  %% Extension Context
  subgraph ExtensionContext ["Extension Context"]
    direction TB
    
    subgraph TopRow [" "]
      direction LR
      SW["Service Worker"]:::process
      Popup("Popup UI"):::process
    end
    
    subgraph BottomRow [" "]
      direction LR
      
      subgraph Shared ["Shared Libraries"]
        direction TB
        WalletCore[["@keetanetwork/wallet-core"]]:::subroutine
        SDK[["@keetanetwork/keetanet-client"]]:::subroutine
      end
      
      subgraph Data ["Persistence"]
        Storage[("Storage (IndexedDB)")]:::database
      end
    end
  end

  %% Connections
  DApp --> Inpage --> Content --> SW
  
  SW --> WalletCore
  SW --> SDK
  SW --> Storage
  
  Popup --> SW
  Popup --> WalletCore
  Popup --> SDK
  Popup --> Storage
  
  WalletCore --> SDK

  %% Layout Hints (Invisible Links)
  SW ~~~ Popup
  Shared ~~~ Data

  %% Container Styles
  style PageContext fill:none,stroke:#cbd5e1,stroke-width:1px,stroke-dasharray: 5 5,color:#64748b
  style ContentContext fill:none,stroke:#cbd5e1,stroke-width:1px,stroke-dasharray: 5 5,color:#64748b
  style ExtensionContext fill:none,stroke:#333333,stroke-width:2px,color:#000000
  style Shared fill:none,stroke:#cbd5e1,stroke-width:1px,stroke-dasharray: 2 2,color:#64748b
  style TopRow fill:none,stroke:none
  style BottomRow fill:none,stroke:none
  style UI fill:none,stroke:#000000,stroke-width:0px,color:#000000
  style Background fill:none,stroke:#000000,stroke-width:0px,color:#000000
  style Data fill:none,stroke:#000000,stroke-width:0px,color:#000000
`}
          />
        </div>
        <p>Key boundaries and channels:</p>
        <ul>
          <li>
            <strong>Inpage  content script bridge:</strong> uses <code>window.postMessage</code> with well-defined
            <code>InpageToContentMessage</code> and <code>ContentToInpageMessage</code> shapes from
            <code>src/lib/wallet-provider.ts</code>. Messages are constrained to the same origin.
          </li>
          <li>
            <strong>Background  Frontend RPC Bridge:</strong> Uses <code>@effect/rpc</code> to provide a type-safe, schema-checked interface between context boundaries. This replaces legacy message passing with a request/response model that enforces structured data at the type level.
          </li>
          <li>
            <strong>Content script bridge:</strong> Uses <code>chrome.runtime.sendMessage</code> via the
            <code>sendRuntimeMessage</code> helper in <code>src/lib/runtime-messaging.ts</code>. This layer acts as a transport for the higher-level Effect RPC.
          </li>
          <li>
            <strong>Storage boundaries:</strong> long-lived secrets are wrapped by the IndexedDB-backed
            <code>secure-store</code> (see <code>src/lib/secure-store.ts</code>); history and activity are stored in Dexie
            tables (see <code>src/lib/db.ts</code> and its consumers in the background and popup). The inpage provider
            has no direct access to extension storage.
          </li>
          <li>
            <strong>wallet-core and Keeta SDK:</strong> background code calls helpers from
            <code>@keetanetwork/wallet-core</code> (for example, permission handling, history pagination, and fee
            quoting) which in turn wrap the official <code>@keetanetwork/keetanet-client</code> SDK so the extension and
            external apps share the same integration surface.
          </li>
        </ul>

        <p>
          External data from dApps (for example, anchor payloads and smart contract calls) is carried either as the{' '}
          <code>data</code> field of <code>keeta_sendTransaction</code> or as per-operation <code>data</code>/<code>external</code>{' '}
          fields when using the builder.
        </p>
        <p>
          The background service validates these fields with <strong>Effect Schema</strong> and maps them into the Keeta SDK&apos;s <code>send</code>
          builder external parameter, so anchors and other protocols see a consistent external payload on-chain.
        </p>

        <h3>Content scripts &amp; inpage provider</h3>
        <ul>
          <li>
            A content script injects the inpage provider into allowed origins, exposing <code>window.keeta</code>.
          </li>
          <li>
            Messages between inpage, content script, and service worker are validated and schema-checked before use.
          </li>
          <li>
            Each origin receives scoped capability tokens that gate read and transaction operations.
          </li>
        </ul>

        <h3>Popup UI</h3>
        <ul>
          <li>Built with React and TypeScript using Vite for development and bundling.</li>
          <li>Surfaces balances, activity, network selection, and approval flows.</li>
          <li>Calls into shared libs for state management, Keeta SDK helpers, and secure storage.</li>
        </ul>

        <h2>@keetanetwork/wallet-core</h2>
        <p>
          The <code>wallet-core</code> package collects reusable logic used by the extension and external applications:
        </p>
        <ul>
          <li>Keeta SDK integration (account derivation, history pagination, fee quoting).</li>
          <li>Helpers for activity normalization and history querying.</li>
          <li>Typed interfaces for accounts, tokens, and network configuration.</li>
        </ul>
        <p>
          By consuming this package through the workspace dependency graph, the extension ensures that dApps and
          enterprise integrators can rely on the same public APIs without reaching into private SDK internals.
        </p>

        <h2>Idiomatic Effect TS</h2>
        <p>
          The codebase has been migrated to fully idiomatic <strong>Effect TS</strong> patterns to ensure maximum reliability and safety in financial operations.
        </p>
        <h3>Core Principles</h3>
        <ul>
          <li>
            <strong>No-Throw Policy:</strong> Errors are treated as values (<code>Effect&lt;Success, Error&gt;</code>) rather than exceptions. This forces developers to handle every failure case explicitly.
          </li>
          <li>
            <strong>Generator Syntax:</strong> We use <code>Effect.gen</code> for readable, linear async control flow that avoids callback hell while preserving strict type safety.
          </li>
          <li>
            <strong>Schema-First:</strong> All data crossing boundaries (API responses, inter-process messages, user input) is validated using <strong>Effect Schema</strong> (or Zod in legacy adapters), ensuring that invalid states are caught immediately.
          </li>
          <li>
            <strong>Resource Management:</strong> Sensitive resources (like private keys) are managed with <code>Effect.acquireRelease</code>, guaranteeing they are cleaned up (zeroed out) even if operations fail or are interrupted.
          </li>
          <li>
            <strong>Type-Safe RPC:</strong> We utilize <code>@effect/rpc</code> to synchronize the Service Worker state with the Popup UI, ensuring the frontend always has a valid, type-safe view of the wallet's internal state.
          </li>
        </ul>

        <h2>Messaging & Privacy</h2>
        <p>
          Keythings Wallet includes a native, decentralized messaging system built on ECIES (Elliptic Curve Integrated Encryption Scheme).
        </p>
        <ul>
          <li><strong>End-to-End Encryption:</strong> All messages are encrypted locally using X25519 key exchange before being broadcast.</li>
          <li><strong>Persistence:</strong> Encrypted message history is stored in local Dexie tables and synchronized via background sync protocols.</li>
          <li><strong>ID Ownership:</strong> Messaging identity is tied directly to your Keeta account credentials, requiring no third-party accounts.</li>
        </ul>

        <h2>Performance & Native Modules</h2>
        <p>
          For performance-critical operations, particularly ASN.1 encoding and decoding, the wallet utilizes <strong>Native Modules</strong>.
        </p>
        <ul>
          <li><strong>Rust Integration:</strong> High-performance logic is implemented in Rust via the <code>asn1-napi-rs</code> library.</li>
          <li><strong>Pre-compiled Assets:</strong> Performance-sensitive binaries are optimized and bundled for the target extension environment, ensuring sub-millisecond overhead for complex cryptographic data structures.</li>
        </ul>

        <h2>Security &amp; testing integration</h2>
        <p>
          Architecture and security are validated continuously via automated tests and security suites. The root README
          documents the commands used to exercise the system:
        </p>
        <ul>
          <li><code>bun run test</code> — full test suite (unit, integration, e2e, validation, security).</li>
          <li><code>bun run lint</code> — static analysis and linting.</li>
          <li><code>bun run build</code> — production build of the extension (run once per change set).</li>
          <li><code>bun run security:all</code> — security-focused suites including fuzzing and crypto checks.</li>
        </ul>
        <p>
          For deeper detail on threat modelling and control coverage, see the Security and Testing sections in this docs
          site and the <code>SECURITY.md</code> file in the monorepo.
        </p>

        <h2>Architecture Decision Records</h2>
        <p>
          Key architectural decisions are documented as ADRs in the <Link href="/docs/internal/adr/011-feature-sliced-design">Internal section</Link>.
          These records explain the "why" behind significant choices:
        </p>
        <ul>
          <li><Link href="/docs/internal/adr/011-feature-sliced-design">011: Feature-Sliced Design</Link> — FSD architecture for extension UI organization.</li>
          <li><Link href="/docs/internal/adr/010-effect-ts-adoption">010: Effect TS Adoption</Link> — Error handling with Effect TS.</li>
          <li><Link href="/docs/internal/adr/001-storage-secrets-and-indexeddb">001: Storage, Secrets, and IndexedDB</Link> — Secure storage architecture.</li>
          <li><Link href="/docs/internal/adr/003-permission-and-capability-model">003: Permission and Capability Model</Link> — dApp permission system design.</li>
        </ul>
        <p>
          See the full ADR index in the <Link href="/docs/internal/adr/011-feature-sliced-design">Internal &rarr; Architecture Decisions</Link> section.
        </p>
      </div>
    </div >
  )
}
