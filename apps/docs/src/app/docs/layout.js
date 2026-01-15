import DocsShell from "./DocsShell"

export const metadata = {
    title: "Keythings Docs",
    description: "Documentation for Keythings - The secure wallet ecosystem.",
    openGraph: {
        title: "Keythings Docs",
        description: "Documentation for Keythings - The secure wallet ecosystem.",
        url: "/docs",
        siteName: "Keythings Docs",
        images: [
            { url: "/icons/keythings-logo.png", width: 1200, height: 630, alt: "Keythings" },
        ],
        locale: "en_US",
        type: "website",
    },
    twitter: {
        card: "summary_large_image",
        title: "Keythings Docs",
        description: "Documentation for Keythings - The secure wallet ecosystem.",
        images: ["/icons/keythings-logo.png"],
    },
}

export default function DocsLayout({ children }) {
    return (
        <main className="min-h-[80vh] max-w-7xl mx-auto px-6 py-10" role="main">
            <DocsShell>{children}</DocsShell>
        </main>
    )
}
