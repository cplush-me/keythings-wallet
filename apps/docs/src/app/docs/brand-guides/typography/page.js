import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

export const metadata = {
  title: "Typography & Fonts  Keythings Wallet Docs",
  description: "Inter + system font stacks and typography guidelines for Keythings apps.",
  alternates: { canonical: "/docs/brand-guides/typography" },
}

export default function BrandTypographyPage() {
  return (
    <div className="rounded-2xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-3">Typography &amp; Fonts</h1>
      <div className="docs-prose">
        <p>
          Keythings uses a single, shared typography system across the browser extension, example dapp,
          documentation site, and mobile wallet. The goal is to keep text crisp and familiar on every platform
          while staying future-proof for the Inter type family.
        </p>

        <h2>Primary Sans-Serif Stack</h2>
        <p>
          All product surfaces share the same primary sans-serif stack. Inter is the first choice when available,
          and we intentionally fall back to the native system UI font on each platform (SF Pro, Segoe UI, Roboto, etc.).
        </p>

        <Alert>
          <AlertTitle>Sans-Serif Token</AlertTitle>
          <AlertDescription>
            <p className="mb-2">CSS design token used on the web:</p>
            <pre className="text-xs overflow-x-auto"><code>{`--font-sans: 'Inter', system-ui, -apple-system, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;`}</code></pre>
            <p className="mt-2 mb-1"><strong>Usage:</strong></p>
            <ul className="list-disc pl-5 space-y-1">
              <li><code>font-family: var(--font-sans);</code> in raw CSS.</li>
              <li><code>font-sans</code> Tailwind class (via <code>--font-sans</code> mapping).</li>
            </ul>
          </AlertDescription>
        </Alert>

        <h3>Where this is used</h3>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>Extension wallet (monorepo):</strong> <code>body</code> and <code>.popup-root</code> use
            <code>var(--font-sans)</code>, so the popup UI is Inter + system by default.
          </li>
          <li>
            <strong>Example dapp:</strong> the app layout uses Tailwind&apos;s <code>font-sans</code>, which is backed
            by <code>--font-sans</code>.
          </li>
          <li>
            <strong>Docs site:</strong> navigation chrome and UI components use <code>font-sans</code> with the same
            stack.
          </li>
          <li>
            <strong>Mobile wallet:</strong> uses the native platform sans (SF Pro / Roboto) today, with a roadmap
            to optionally bundle Inter as a custom font in the future.
          </li>
        </ul>

        <h2>Monospace Stack</h2>
        <p>
          For code, addresses, and hashes we use JetBrains Mono where available, with a familiar monospace fallback
          stack. This keeps developer content highly readable while matching the overall brand tone.
        </p>

        <Alert>
          <AlertTitle>Monospace Token</AlertTitle>
          <AlertDescription>
            <p className="mb-2">CSS design token used on the web:</p>
            <pre className="text-xs overflow-x-auto"><code>{`--font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;`}</code></pre>
            <p className="mt-2 mb-1"><strong>Usage:</strong></p>
            <ul className="list-disc pl-5 space-y-1">
              <li><code>font-family: var(--font-mono);</code> or <code>var(--font-mono, &lt;fallback&gt;)</code> in CSS.</li>
              <li><code>font-mono</code> Tailwind class where appropriate (code blocks, inline code, technical pills).</li>
            </ul>
          </AlertDescription>
        </Alert>

        <h2>Type Roles &amp; Scale</h2>
        <p>
          Across products we reuse a small, consistent set of type roles. Exact Tailwind classes may vary by surface,
          but the intent stays the same:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li><strong>Page Title:</strong> large, bold (e.g. <code>text-4xl font-bold</code> on the web).</li>
          <li><strong>Section Title:</strong> medium heading (e.g. <code>text-xl font-semibold</code>).</li>
          <li><strong>Body:</strong> default copy (e.g. <code>text-base</code> or <code>text-sm</code>).</li>
          <li><strong>Caption / Meta:</strong> small supporting text (e.g. <code>text-xs</code>).</li>
          <li><strong>Numeric / Balance:</strong> larger numerals using the same sans stack for consistency.</li>
        </ul>

        <p>
          The browser extension and example dapp apply these roles with Tailwind classes. The mobile wallet mirrors
          the same hierarchy with React Native <code>fontSize</code> / <code>fontWeight</code> settings using the
          system font.
        </p>

        <h2>Implementation Guidelines</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            Always use <code>--font-sans</code> / <code>--font-mono</code> (or the corresponding Tailwind utilities)
            instead of hard-coding <code>font-family</code> values.
          </li>
          <li>
            Prefer semantic roles (page title, section title, body, caption) over ad-hoc sizes when adding new UI.
          </li>
          <li>
            Keep addresses, hashes, and code in monospace to preserve alignment and legibility.
          </li>
          <li>
            On mobile, treat the platform system font as the &quot;Inter&quot; equivalent until we explicitly ship bundled
            Inter font files.
          </li>
        </ul>
      </div>
    </div>
  )
}
