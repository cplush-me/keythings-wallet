// Hierarchical structure used for sidebar, breadcrumbs, and next/prev
export const docsItems = [
	{
		label: "User Guide",
		children: [
			{ href: "/docs/introduction", label: "Introduction", description: "Overview of Keythings Wallet and the Keeta Network." },
			{ href: "/docs/getting-started", label: "Getting Started", description: "Install and set up your Keythings Wallet." },
			{ href: "/docs/using-the-wallet", label: "Using the Wallet", description: "Everyday tasks like sending, receiving, and managing networks and accounts." },
			{ href: "/docs/troubleshooting", label: "Troubleshooting & FAQ", description: "Fix common issues and understand error messages." },
			{ href: "/docs/privacy-policy", label: "Privacy Policy", description: "How we protect your privacy and data." }
		]
	},
	{
		label: "Build & Integrate",
		children: [
			{ href: "/docs/developer/architecture", label: "Architecture", description: "How the extension and @keetanetwork/wallet-core fit together." },
			{ href: "/docs/developer/architecture-decisions", label: "Architecture Decisions", description: "Index of key Architectural Decision Records (ADRs)." },
			{ href: "/docs/developer/stack", label: "Tech Stack", description: "Short overview of the wallet's extension and frontend stack." },
			{ href: "/docs/developer/integration", label: "Integration Guide", description: "Build dApps that work with Keythings Wallet." },
			{ href: "/docs/developer/api-reference", label: "API Reference", description: "Complete API documentation for dApp integration." },
			{ href: "/docs/developer/wallet-capabilities", label: "Wallet Capabilities", description: "Understanding Keythings Wallet's capability system for dApp connections." },
			{ href: "/docs/developer/patterns", label: "Integration Patterns", description: "Copy-ready wallet + SDK recipes for dApp and enterprise teams." },
			{ href: "/docs/developer/patterns#anchors-external-data", label: "Anchors & External Data", description: "Use builder-based flows with external anchor payloads for cross-network transfers." },
			{ href: "/docs/developer/rpc-security-matrix", label: "RPC Security Matrix", description: "Per-RPC origin, capability, and approval requirements for wallet provider APIs." }
		]
	},
	{
		label: "Security & Compliance",
		children: [
			{ href: "/docs/security", label: "Security Overview", description: "Key lifecycle, crypto design, and defense-in-depth controls." },
			{ href: "/docs/security/auditor-guide", label: "External Audit Guide", description: "End-to-end guide and diagrams for external security auditors." },
			{ href: "/docs/security/ui-hardening", label: "Security-first UI Components", description: "How the wallet's custom UI defends against tampering and malicious overlays." },
			{ href: "/docs/developer/security", label: "Security for Developers", description: "Secure integration guidance for dApp and enterprise teams." }
		]
	},
	{
		label: "Testing & Assurance",
		children: [
			{ href: "/docs/testing", label: "Overview & Commands", description: "Overview of core test commands and security assurance suites." },
			{ href: "/docs/testing/cryptographic", label: "Cryptographic Security Testing", description: "Entropy, mnemonic, key generation, and crypto protocol tests." },
			{ href: "/docs/testing/fuzz-testing", label: "Fuzz Testing", description: "Property-based, strategic, and dumb fuzzing for amount parsing." },
			{ href: "/docs/testing/ui-ux", label: "UI/UX Security Testing", description: "XSS, clickjacking, UI manipulation, and accessibility security tests." },
			{ href: "/docs/testing/advanced-security", label: "Advanced Security Testing", description: "Differential, mutation, chaos, timing, memory, and side-channel tests." },
			{ href: "/docs/testing/builder-transaction", label: "Builder & Transaction Security", description: "Approval enforcement and storage creation interception for builder flows." },
			{ href: "/docs/testing/session-secret-lifecycle", label: "Session Secret Lifecycle", description: "Zeroisation of unlocked seeds and mnemonics on lock." },
			{ href: "/docs/testing/data-exfiltration", label: "Data Exfiltration & Non-Custodial", description: "Ensures secrets never leak via network or logs." },
			{ href: "/docs/testing/security-report", label: "Latest Security Report", description: "Narrative summary of recent security test runs and findings." }
		]
	},
	{
		label: "Brand & Design",
		children: [
			{ href: "/docs/brand-guides/typography", label: "Typography & Fonts", description: "Inter + system font stacks and typography guidelines across Keythings apps." }
		]
	},
	{
		label: "Project",
		children: [
			{ href: "/docs/licensing", label: "Licensing", description: "Open source licenses and code usage." },
			{ href: "/docs/contributing", label: "Contributing", description: "How to work on the Keythings Wallet and wallet-core monorepo." },
			{ href: "/docs/contributing/contributor-quickstart", label: "Contributor Quickstart", description: "Checklist and workflow for engineers implementing changes." },
			{ href: "/docs/contributing/reviewer-quickstart", label: "Reviewer Quickstart", description: "Checklist for reviewing extension and wallet-core changes." },
			{ href: "/docs/contributing/release-manager-quickstart", label: "Release Manager Quickstart", description: "Checklist for preparing and shipping releases." }
		]
	},
	{
		label: "Internal",
		children: [
			{ href: "/docs/internal/mobile-wallet-core-plan", label: "Mobile Wallet Core Plan", description: "Roadmap and architecture for mobile wallet-core implementation." },
			{
				label: "Security",
				children: [
					{ href: "/docs/internal/security/hardening-plan", label: "Hardening Plan", description: "Security hardening roadmap and implementation details." },
					{ href: "/docs/internal/security/branch-protection", label: "Branch Protection", description: "Git branch protection rules and CI/CD security." },
					{ href: "/docs/internal/security/security-event-logging", label: "Security Event Logging", description: "Audit logging for security-relevant events." }
				]
			},
			{
				label: "Architecture Decisions",
				children: [
					{ href: "/docs/internal/adr/011-feature-sliced-design", label: "011: Feature-Sliced Design", description: "FSD architecture for extension UI organization." },
					{ href: "/docs/internal/adr/010-effect-ts-adoption", label: "010: Effect TS Adoption", description: "Error handling with Effect TS." },
					{ href: "/docs/internal/adr/009-popup-css-budget", label: "009: Popup CSS Budget", description: "CSS constraints for extension popup." },
					{ href: "/docs/internal/adr/008-platform-wrapper-import-boundary", label: "008: Platform Wrapper Import Boundary", description: "Platform abstraction boundaries." },
					{ href: "/docs/internal/adr/007-session-storage-persistence", label: "007: Session Storage Persistence", description: "Session management strategy." },
					{ href: "/docs/internal/adr/006-permissive-csp-for-endpoints", label: "006: Permissive CSP for Endpoints", description: "Content Security Policy for RPC endpoints." },
					{ href: "/docs/internal/adr/005-permissive-host-permissions", label: "005: Permissive Host Permissions", description: "Host permission requirements analysis." },
					{ href: "/docs/internal/adr/004-broad-content-script-injection", label: "004: Broad Content Script Injection", description: "Content script injection strategy." },
					{ href: "/docs/internal/adr/003-permission-and-capability-model", label: "003: Permission and Capability Model", description: "dApp permission system design." },
					{ href: "/docs/internal/adr/002-network-provider-selection", label: "002: Network Provider Selection", description: "Network provider selection approach." },
					{ href: "/docs/internal/adr/001-storage-secrets-and-indexeddb", label: "001: Storage, Secrets, and IndexedDB", description: "Secure storage architecture." },
					{ href: "/docs/internal/adr/000-template", label: "000: ADR Template", description: "Template for new Architecture Decision Records." }
				]
			}
		]
	}
]

// Flattened list for next/prev ordering
export const flatDocs = docsItems.flatMap(section => section.children)


