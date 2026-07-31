/**
 * Every outbound link on the site, in one place. The old site shipped a footer
 * link to a repository that had been deleted; keeping these together makes a
 * stale link obvious.
 */

export const CHROME_WEB_STORE =
	'https://chromewebstore.google.com/detail/keythings-wallet/jhngbkboonmpephhenljbljnpffabloh';

export const DOCS = 'https://docs.keythings.xyz';

export const links = {
	install: CHROME_WEB_STORE,
	docs: DOCS,
	gettingStarted: `${DOCS}/introduction`,
	integration: `${DOCS}/developer/integration`,
	apiReference: `${DOCS}/developer/api-reference`,
	security: `${DOCS}/security`,
	x: 'https://x.com/trdrmorz',
	email: 'mailto:info@keythings.xyz'
};

/** Screenshots are captured from the built extension, not mocked up. */
export const screens = [
	{
		src: '/images/wallet/dashboard.png',
		alt: 'Keythings Wallet dashboard showing token balances and their USD value',
		title: 'Every balance, the moment it opens',
		body: 'Live token balances, USD value and 24-hour movement — no refresh, no hunting for what you hold.'
	},
	{
		src: '/images/wallet/send.png',
		alt: 'Choosing a destination network before sending tokens',
		title: 'Send with nothing hidden',
		body: 'Destination, amount and network fee are laid out before you approve. Nothing is signed until you say so.'
	},
	{
		src: '/images/wallet/transactions.png',
		alt: 'Transaction history reconciled against the Keeta Network',
		title: 'History that tells the truth',
		body: 'Every transfer is reconciled against the chain, so what you see is what actually settled.'
	},
	{
		src: '/images/wallet/messaging.png',
		alt: 'Encrypted inbox tied to Keeta addresses',
		title: 'Message the people you transact with',
		body: 'End-to-end encrypted notes tied to Keeta addresses, recoverable from your seed and readable only by you.'
	},
	{
		src: '/images/wallet/connections.png',
		alt: 'Connected dApps, each able to be revoked',
		title: 'Connections stay on your terms',
		body: 'See which sites are connected and cut them off whenever you like. Keys never leave the extension.'
	}
];

export const features = [
	{
		title: 'Self-custodial by design',
		body: 'Create or import a wallet in seconds and protect it with a password. Private keys are encrypted and stored on your device — never on a server.'
	},
	{
		title: 'Simple asset management',
		body: 'View balances, send and receive tokens, and browse your activity from one clean interface.'
	},
	{
		title: 'Safe dApp access',
		body: 'Review exactly what each site asks for, approve or reject connections, and see every transaction before you sign it.'
	},
	{
		title: 'Developer-friendly',
		body: 'A standards-compliant window.keeta provider, with a workflow for building, testing and debugging on Mainnet or Testnet.'
	},
	{
		title: 'Privacy-first',
		body: 'No telemetry, no tracking, no analytics SDKs. Your data never leaves your device.'
	},
	{
		title: 'Source available',
		body: 'The source is published so you can read and audit it, rather than take anyone’s word for what the code does.'
	}
];
