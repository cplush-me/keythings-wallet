import "./docs.css"
import Navbar from "../../shared/ui/Navbar"
import ConditionalFooter from "../../shared/ui/ConditionalFooter"
import DocsShell from "./DocsShell"

const themeInitScript = `(() => {
  try {
    const storageKey = 'theme';
    const root = document.documentElement;
    const saved = localStorage.getItem(storageKey);
    const theme = saved || 'light';
    if (theme === 'light') {
      root.setAttribute('data-theme', 'light');
      root.classList.remove('dark');
    } else {
      root.removeAttribute('data-theme');
      root.classList.add('dark');
    }
  } catch (error) {
    const root = document.documentElement;
    root.setAttribute('data-theme', 'light');
    root.classList.remove('dark');
  }
})();`;

export const metadata = {
    title: "Keythings Docs",
    description: "Documentation for Keythings - The secure wallet ecosystem.",
    openGraph: {
        title: "Keythings Docs",
        description: "Documentation for Keythings - The secure wallet ecosystem.",
        url: "/docs",
        siteName: "Keythings Docs",
        images: [
            { url: "/icons/keythings-logo.PNG", width: 1200, height: 630, alt: "Keythings" },
        ],
        locale: "en_US",
        type: "website",
    },
    twitter: {
        card: "summary_large_image",
        title: "Keythings Docs",
        description: "Documentation for Keythings - The secure wallet ecosystem.",
        images: ["/icons/keythings-logo.PNG"],
    },
}

export default function DocsLayout({ children }) {
    return (
        <>
            <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
            <Navbar />
            <div className="pt-16 min-h-screen flex flex-col">
                <main className="flex-1 min-h-[80vh] w-full max-w-7xl mx-auto px-6 py-10" role="main">
                    <DocsShell>{children}</DocsShell>
                </main>
                <ConditionalFooter />
            </div>
        </>
    )
}
