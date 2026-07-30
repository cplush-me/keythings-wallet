import "./globals.css";
import Navbar from "../shared/ui/Navbar";
import Footer from "../shared/ui/Footer";
import ConditionalFooter from "../shared/ui/ConditionalFooter";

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
  title: "Keythings Wallet Docs",
  description: "Secure non-custodial browser extension for the Keeta Network. Complete documentation and developer guides.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://docs.keythings.xyz"),
  icons: {
    icon: "/icons/keythingslogo.ico",
    shortcut: "/icons/keythingslogo.ico",
    apple: "/icons/keythings-logo.PNG",
  },
  openGraph: {
    title: "Keythings Wallet Documentation",
    description: "Secure non-custodial browser extension for the Keeta Network. Complete documentation and developer guides.",
    url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://docs.keythings.xyz",
    images: [{ url: "/icons/keythings-logo.PNG" }]
  }
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`antialiased font-sans`} suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <Navbar />
        <div className="pt-16 min-h-screen flex flex-col">
          <main className="flex-1">{children}</main>
          <ConditionalFooter />
        </div>
      </body>
    </html>
  );
}
