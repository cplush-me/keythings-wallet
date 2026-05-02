import Link from "next/link"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Info } from "lucide-react"
import { docsItems } from "../toc/items"

export const metadata = {
  title: "Introduction — Keythings Wallet Docs",
  description: "The gateway to all things Keeta. A secure, non-custodial browser extension wallet for the Keeta Network.",
  alternates: { canonical: "/docs/introduction" },
}

export default function IntroductionPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Introduction</h1>
      <div className="docs-prose">
        <p><em>The gateway to all things Keeta. A secure, non-custodial browser extension wallet for the Keeta Network.</em></p>

        <h2>Overview</h2>
        <p>
          Keythings Wallet is your secure gateway to the Keeta Network ecosystem. Built as a production-ready
          Chrome Manifest V3 browser extension, it provides a non-custodial wallet experience that puts you in
          complete control of your digital assets, identity, and transactions on the Keeta blockchain.
        </p>
        <p>
          Unlike traditional wallet solutions, Keythings Wallet is designed with security, privacy, and user
          sovereignty as first-class citizens. Built with modern web technologies including React, TypeScript,
          Zustand for state management, Zod for runtime validation, and Vite + Bun for development and bundling,
          it focuses on practical security without compromising on user experience.
        </p>

        <Alert>
          <Info className="h-4 w-4" />
          <AlertTitle>Security Notice</AlertTitle>
          <AlertDescription>
            Your keys, your crypto, your control. Keythings Wallet brings the future of decentralized finance
            to your browser with uncompromising security and user experience.
          </AlertDescription>
        </Alert>

        <h2>What this wallet is / is not</h2>
        <p>
          Keythings Wallet is a community-maintained browser extension that helps you interact with
          the Keeta Network. The project is currently in its <strong>Beta phase</strong> and is not yet open-sourced.
          Upon reaching version <strong>v1.0.0</strong>, the project will transition to its official release and will be fully open-sourced to the community.
        </p>
        <ul>
          <li>
            <strong>Is:</strong> A non-custodial reference wallet that demonstrates secure patterns for building on
            Keeta and managing your own keys.
          </li>
          <li>
            <strong>Is not:</strong> An official Keeta Network wallet or endorsement. For authoritative network
            documentation and guidance, see the official{' '}
            <a
              href="https://docs.keeta.com/"
              className="text-accent-gradient hover:underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              Keeta Network documentation
            </a>
            .
          </li>
        </ul>

        <div className="not-prose mt-4 flex flex-wrap gap-3">
          <a
            href="https://chromewebstore.google.com/detail/keythings-wallet/jhngbkboonmpephhenljbljnpffabloh"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 text-sm font-medium text-black transition hover:bg-accent/90"
          >
            Install Keythings Wallet
          </a>
          <a
            href="/docs/getting-started"
            className="inline-flex items-center gap-2 rounded-full border border-hairline px-4 py-2 text-sm font-medium text-foreground transition hover:bg-white/5"
          >
            Read the Getting Started guide
          </a>
        </div>

        <h2>Documentation overview</h2>
        <p>
          Use this quick map to jump into the part of the documentation that fits what you are trying to do—whether you are
          just getting started, building an integration, or reviewing security and project details.
        </p>
        <div className="not-prose mt-4 grid gap-4 md:grid-cols-2">
          {docsItems.map((section) => (
            <section
              key={section.label}
              className="glass rounded-2xl border border-hairline p-4 flex flex-col gap-3"
            >
              <div>
                <h3 className="text-sm font-semibold text-foreground">{section.label}</h3>
                {section.children?.[0]?.description && (
                  <p className="mt-1 text-xs text-foreground/70">
                    {section.children[0].description}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-1">
                {(section.children || []).map((item) => {
                  if (item.children) {
                    return item.children.map((child) => (
                      <Link
                        key={child.href}
                        href={child.href}
                        className="inline-flex items-center justify-between rounded-md px-2 py-1 text-xs text-foreground/80 hover:text-foreground hover:bg-foreground/5 transition-colors"
                      >
                        <span>{child.label}</span>
                      </Link>
                    ))
                  }
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="inline-flex items-center justify-between rounded-md px-2 py-1 text-xs text-foreground/80 hover:text-foreground hover:bg-foreground/5 transition-colors"
                    >
                      <span>{item.label}</span>
                    </Link>
                  )
                })}
              </div>
            </section>
          ))}
        </div>

        <h2>Core Features</h2>
        <p>Keythings Wallet focuses on wallet security and usability with these key capabilities:</p>
        <ul>
          <li><strong>Non-Custodial Architecture</strong>: Your private keys never leave your device—stored securely in the extension's isolated environment.</li>
          <li><strong>Identity & Compliance</strong>: Certificate-based identity system with support for future KYC provider integration.</li>
          <li><strong>Token Swaps</strong>: Swap tokens directly within the wallet interface.</li>
          <li><strong>Storage Management</strong>: Create and manage decentralized storage accounts for dApps directly from the wallet.</li>
          <li><strong>Keeta SDK Integration</strong>: Native integration with the official Keeta SDK for seamless blockchain interactions.</li>
          <li><strong>Multi-Network Support</strong>: Connect to multiple Keeta Network environments including mainnet, testnet, and custom RPC endpoints.</li>
          <li><strong>Messaging & Privacy</strong>: Fully decentralized, E2EE messaging (ECIES) built into the wallet core.</li>
          <li><strong>Performance Optimization</strong>: Rust-powered native modules for sub-millisecond cryptographic operations.</li>
          <li><strong>Advanced Security</strong>: Industry-leading cryptographic implementations with AES-GCM encryption and Argon2id key derivation.</li>
        </ul>

        <h2>Technical Excellence</h2>
        <h3>Modern Architecture</h3>
        <p>
          Keythings Wallet leverages modern web extension technology to provide robust security and performance:
        </p>
        <ul>
          <li>Chrome Manifest V3 for enhanced security and performance</li>
          <li>React 19 with TypeScript for type-safe, maintainable code</li>
          <li>Zustand + KeetaProvider for predictable state management and session handling</li>
          <li><strong>Effect Schema</strong> & Zod for strict runtime validation of all external inputs</li>
          <li>Vite + Bun for lightning-fast development and optimized builds, backed by comprehensive security-focused testing</li>
        </ul>

        <h3>Security-First Design</h3>
        <p>
          Security isn't an afterthought—it's built into every layer of Keythings Wallet:
        </p>
        <ul>
          <li>Seeds stored only in volatile service worker memory</li>
          <li>Capability-based authorization system for granular permissions</li>
          <li>Origin isolation preventing cross-site request forgery</li>
          <li>Progressive security delays on failed unlock attempts</li>
        </ul>

        <h3>Developer Experience</h3>
        <p>
          Built by developers, for developers. Keythings Wallet provides a solid foundation for Keeta integration:
        </p>
        <ul>
          <li>Comprehensive SDK integration examples and documentation</li>
          <li>Modular architecture with clear separation of concerns</li>
          <li>Extensive TypeScript definitions for better development experience</li>
          <li>Automated security validation and manifest compatibility checks</li>
        </ul>

        <h2>The Keeta Advantage</h2>
        <p>
          The Keeta Network represents the next evolution of blockchain technology, and Keythings Wallet is your key to accessing it:
        </p>
        <ul>
          <li><strong>High Performance</strong>: Sub-second transaction confirmations with low fees</li>
          <li><strong>Developer Friendly</strong>: Comprehensive SDK and tooling for seamless integration</li>
          <li><strong>Interoperability</strong>: Works with existing Ethereum tooling and standards</li>
          <li><strong>Scalability</strong>: Designed to handle global adoption with infrastructure suitable for large deployments</li>
        </ul>

        <h2>User Experience</h2>
        <p>
          Keythings Wallet is designed to make wallet usability and security approachable:
        </p>
        <ul>
          <li><strong>Intuitive Interface</strong>: Clean, modern design that makes complex operations simple</li>
          <li><strong>Transaction Review</strong>: Clear approval dialogs show exactly what each transaction will do before signing</li>
          <li><strong>Auto-Lock Protection</strong>: Configurable idle timeout automatically locks the wallet for security</li>
          <li><strong>Contact Management</strong>: Save and manage frequently used addresses for quick, safe transfers</li>
        </ul>

        <h2>Why Keythings Wallet?</h2>
        <ul>
          <li><strong>Security</strong>: Security-focused practices with documented controls and tests</li>
          <li><strong>Privacy</strong>: Zero data collection—your activities stay private and under your control</li>
          <li><strong>Reliability</strong>: Architecture exercised by tests and used in production-like environments</li>
          <li><strong>Community</strong>: Built by and for the decentralized finance community</li>
        </ul>

        <h2>TL; DR</h2>
        <p>
          Keythings Wallet is a secure, non-custodial gateway to the Keeta Network ecosystem. It aims to balance
          self-sovereign control with a straightforward user experience so you can work with Keeta applications
          from your browser.
        </p>
        <p>
          For questions or feedback about Keythings Wallet, email{' '}
          <a href="mailto:info@keythings.xyz" className="text-accent-gradient hover:underline">
            info@keythings.xyz
          </a>
          .
        </p>
      </div>
    </div>
  )
}


