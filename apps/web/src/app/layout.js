import { Roboto } from 'next/font/google';

// Self-hosted by next/font, so the page makes no runtime request to Google and
// the brand typeface cannot fail to arrive.
const roboto = Roboto({
	subsets: ['latin'],
	weight: ['400', '500', '700', '900'],
	display: 'swap',
	variable: '--font-roboto'
});

const DESCRIPTION =
	'Keythings Wallet is a self-custodial browser extension for the Keeta Network. Manage your assets and connect to Keeta dApps without giving up control of your keys.';

export const metadata = {
	metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://keythings.xyz'),
	title: {
		default: 'Keythings Wallet — the Keeta Network wallet',
		template: '%s — Keythings Wallet'
	},
	description: DESCRIPTION,
	applicationName: 'Keythings Wallet',
	alternates: { canonical: '/' },
	icons: {
		icon: '/icons/keythingslogo.ico',
		shortcut: '/icons/keythingslogo.ico',
		apple: '/icons/keythings-logo.PNG'
	},
	openGraph: {
		type: 'website',
		url: process.env.NEXT_PUBLIC_SITE_URL ?? 'https://keythings.xyz',
		siteName: 'Keythings Wallet',
		title: 'Keythings Wallet — the Keeta Network wallet',
		description: DESCRIPTION,
		images: [{ url: '/icons/keythings-logo.PNG' }]
	},
	twitter: {
		card: 'summary_large_image',
		title: 'Keythings Wallet — the Keeta Network wallet',
		description: DESCRIPTION
	},
	robots: { index: true, follow: true }
};

export const viewport = {
	themeColor: '#0B0F14'
};

export default function RootLayout({ children }) {
	return (
		<html lang="en" className={roboto.variable} suppressHydrationWarning>
			<body className="antialiased" suppressHydrationWarning>
				{children}
			</body>
		</html>
	);
}
