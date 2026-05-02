import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

export const metadata = {
  title: "Tech Stack  Keythings Wallet Docs",
  description: "Short overview of the Keythings Wallet extension and frontend tech stack.",
  alternates: { canonical: "/docs/developer/stack" },
}

export default function DeveloperStackPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Tech Stack</h1>
      <div className="docs-prose">
        <p>
          A quick reference for the technologies that power the Keythings Wallet browser extension and its
          developer surface.
        </p>

        <Alert>
          <AlertTitle>Wallet Tech Stack</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Platform:</strong> Chrome Manifest V3 browser extension
              </li>
              <li>
                <strong>Framework:</strong> React 19 with TypeScript
              </li>
              <li>
                <strong>State:</strong> Zustand + KeetaProvider for wallet/session state
              </li>
              <li>
                <strong>Data Fetching:</strong> TanStack Query for caching and server state
              </li>
              <li>
                <strong>Functional Core:</strong> Idiomatic Effect TS & @effect/rpc for type-safe error handling and background communication
              </li>
              <li>
                <strong>Validation:</strong> Effect Schema & Zod for runtime validation of all external inputs
              </li>
              <li>
                <strong>Build & Tooling:</strong> Vite + Bun, with Vitest, Playwright, and security suites for testing
              </li>
              <li>
                <strong>Keeta Integration:</strong>
                <ul className="list-disc pl-5 mt-1 space-y-1 text-sm text-muted-foreground">
                  <li><code>@keetanetwork/keetanet-client</code> & <code>@keetanetwork/wallet-core</code></li>
                  <li><code>@keetanetwork/currency-info</code> & <code>@keetanetwork/anchor</code></li>
                  <li><a href="https://github.com/KeetaNetwork/asn1-napi-rs" target="_blank" className="hover:text-foreground underline decoration-border mx-1">asn1-napi-rs</a> (Performance)</li>
                  <li><a href="https://github.com/KeetaNetwork/eslint-config-typescript" target="_blank" className="hover:text-foreground underline decoration-border mx-1">eslint-config-typescript</a></li>
                </ul>
              </li>
            </ul>
          </AlertDescription>
        </Alert>
      </div>
    </div>
  )
}
