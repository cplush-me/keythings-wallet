import { Roboto } from 'next/font/google';
import './globals.css';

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
	metadataBase: new URL('https://keythings.xyz'),
	title: {
		default: 'Keythings Wallet — the Keeta Network wallet',
		template: '%s — Keythings Wallet'
	},
	description: DESCRIPTION,
	applicationName: 'Keythings Wallet',
	alternates: { canonical: '/' },
	openGraph: {
		type: 'website',
		url: 'https://keythings.xyz',
		siteName: 'Keythings Wallet',
		title: 'Keythings Wallet — the Keeta Network wallet',
		description: DESCRIPTION
	},
	twitter: {
		card: 'summary_large_image',
		title: 'Keythings Wallet — the Keeta Network wallet',
		description: DESCRIPTION
	},
	robots: { index: true, follow: true }
};

export const viewport = {
	themeColor: '#0B0F14',
	colorScheme: 'dark'
};

export default function RootLayout({ children }) {
	return (
		<html lang="en" className={roboto.variable}>
			<body>{children}</body>
		</html>
	);
}
