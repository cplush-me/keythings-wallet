export const metadata = {
  title: "Architecture Decisions (ADRs) — Keythings Wallet Docs",
  description: "Index of key Architectural Decision Records for the Keythings Wallet extension and @keetanetwork/wallet-core.",
  alternates: { canonical: "/docs/developer/architecture-decisions" },
}

export default function ArchitectureDecisionsPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Architecture Decisions (ADRs)</h1>
      <div className="docs-prose">
        <p>
          <em>
            Short, focused records of wallet-critical architecture and security decisions. Use these ADRs to
            understand why the system looks the way it does today.
          </em>
        </p>

        <h2>What is an ADR?</h2>
        <p>
          Architectural Decision Records (ADRs) capture important technical decisions, their context, trade-offs, and
          consequences. They live alongside the code in the monorepo so contributors and reviewers can track how the
          design has evolved over time.
        </p>
        <p>
          All ADRs for the extension + <code>@keetanetwork/wallet-core</code> live under <code>docs/adr/</code> in the
          Keythings Wallet monorepo.
        </p>

        <h2>Current ADRs</h2>
        <ul>
          <li>
            <strong>ADR 001 — Wallet Secret Storage and IndexedDB Boundaries</strong>
            <br />
            Documents how mnemonics and seeds are wrapped by the <code>secure-store</code> module using Argon2id +
            AES-GCM, stored in an IndexedDB database, and kept separate from non-secret state like history and UI
            metadata.
            <br />
            <code>docs/adr/001-storage-secrets-and-indexeddb.md</code>
          </li>
          <li>
            <strong>ADR 002 — Network Provider Selection and Mapping</strong>
            <br />
            Explains the separation between user-facing networks (<code>KeetaNetworkName = 'test' | 'main'</code>) and
            SDK networks (<code>KeetaSdkNetwork</code>), and why all mappings flow through
            <code>mapNetworkToSDK</code>.
            <br />
            <code>docs/adr/002-network-provider-selection.md</code>
          </li>
          <li>
            <strong>ADR 003 — Permission and Capability Model for dApps</strong>
            <br />
            Describes the <code>KeetaCapability = 'read' | 'sign' | 'transact' | 'network'</code> model, origin-scoped
            capability tokens, and how RPCs are guarded by capabilities + approvals.
            <br />
            <code>docs/adr/003-permission-and-capability-model.md</code>
          </li>
        </ul>

        <h2>Template</h2>
        <p>
          To propose a new ADR, copy the template and increment the number:
        </p>
        <pre>
{`docs/adr/000-template.md
`}
        </pre>
        <p>
          Keep ADRs short and focused. Link to relevant PRs, design docs, and Keeta knowledge base pages instead of
          duplicating them.
        </p>

        <h2>When to add or update an ADR</h2>
        <ul>
          <li>Changing how secrets are stored, derived, or unlocked.</li>
          <li>Adding or deprecating wallet RPCs or capability types.</li>
          <li>Reworking MV3 entrypoints or message contracts between inpage/content/background.</li>
          <li>Introducing new network environments or changing provider selection rules.</li>
        </ul>
        <p>
          Minor refactors or implementation details usually do not need an ADR; substantial behaviour or trust boundary
          changes should have one.
        </p>
      </div>
    </div>
  )
}
