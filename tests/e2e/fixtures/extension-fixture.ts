/**
 * Custom Playwright fixture for testing Chrome MV3 extensions
 *
 * This fixture properly loads the extension using launchPersistentContext
 * which is the recommended approach for extension testing.
 */

import { test as base, chromium } from '@playwright/test';
import type { BrowserContext, ConsoleMessage, Page } from '@playwright/test';
import path from 'path';
import { tmpdir } from 'os';
import { mkdtemp, rm } from 'fs/promises';

import { ExtensionPage } from './extension-page';
import { TEST_WALLETS, TEST_TIMEOUTS } from './test-wallet-data';

export type ExtensionTestHarness = {
	pageModel: ExtensionPage;
	resetExtension: () => Promise<void>;
	importPrimaryWallet: () => Promise<void>;
	lockWalletViaRuntime: () => Promise<void>;
};

type ExtensionFixtures = {
	context: BrowserContext;
	extensionId: string;
	extensionPage: ExtensionPage;
	extensionHarness: ExtensionTestHarness;
};

export const test = base.extend<ExtensionFixtures>({
	// Override context to use persistent context with extension
	context: async ({ context: _ignoreBaseContext }, use) => {
		const extensionPath = path.join(__dirname, '..', '..', '..', 'apps', 'extension', 'dist');

		// Create temporary user data directory
		const userDataDir = await mkdtemp(path.join(tmpdir(), 'playwright-extension-'));

		// Launch persistent context with extension
		const context = await chromium.launchPersistentContext(userDataDir, {
			headless: false, // Extensions require non-headless mode
			args: [
				`--disable-extensions-except=${extensionPath}`,
				`--load-extension=${extensionPath}`,
				'--no-sandbox',
				'--disable-setuid-sandbox'
			]
		});

		const logConsoleMessage = (source: string, message: ConsoleMessage): void => {
			const text = message.text();
			const type = message.type();
			const suppressedSubstrings = [
				'Video failed to load, showing fallback avatar',
				'Failed to fetch KTA price data',
				'Recipient validation failed for fee calculation'
			];

			if (suppressedSubstrings.some((pattern) => text.includes(pattern))) {
				return;
			}

			console.log(`[pw:${source}:console:${type}] ${text}`);
		};

		const attachLogging = (page: Page, source: string): void => {
			page.on('console', (msg) => logConsoleMessage(source, msg));

			page.on('pageerror', (error) => {
				console.error(`[pw:${source}:pageerror]`, error);
			});
		};

		for (const page of context.pages()) {
			attachLogging(page, 'page');
		}

		await context.route(
			/https:\/\/api\.coingecko\.com\/api\/v3\/simple\/price.*ids=keeta/i,
			(route) => {
				void route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ keeta: { usd: 0.15, usd_24h_change: 0 }})
				});
			}
		);

		await context.route('**/processing-animation.mp4', (route) => {
			void route.fulfill({
				status: 200,
				contentType: 'video/mp4',
				body: ''
			});
		});

		// Mock Keeta Explorer and Node APIs to provide test balances and avoid 429s/0 balance
		await context.route(/https:\/\/.*\.keeta\.com\/.*/i, (route) => {
			const url = route.request().url();
			// Skip actual API calls if they're not data requests (though mostly they are)
			if (!url.includes('/api/')) {
				return (route.continue());
			}

			console.log(`[pw:mock] Intercepted Keeta API request: ${url}`);

			// Handle representatives request
			if (url.includes('/representatives')) {
				void route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						ok: true,
						representatives: [
							{
								key: 'keeta_aabnbni4wzpbxcsbdwffi3bsbtso4dftgwhixafwkgcwigvs6cwwznrb3qnmqxa',
								endpoints: {
									api: 'https://rep1.test.network.api.keeta.com',
									p2p: 'rep1.test.network.p2p.keeta.com:443'
								}
							}
						]
					})
				});
				return;
			}

			const ktaMetadata =
				'eyJ0aWNrZXIiOiJLVEEiLCJuYW1lIjoiS2VldGEiLCJkZWNpbWFsX3BsYWNlcyI6OSwiZGVjaW1hbFBsYWNlcyI6OSwidiI6Mn0=';

			// Mock generic response for any account/balance request
			const mockData = {
				ok: true,
				balance: '1000000000000',
				amount: '1000000000000',
				total_balance: '1000000000000',
				confirmed_balance: '1000000000000',
				available_balance: '1000000000000',
				decimal_places: 9,
				decimalPlaces: 9,
				ticker: 'KTA',
				name: 'Keeta',
				metadata: ktaMetadata,
				info: {
					name: 'KTA',
					ticker: 'KTA',
					description: 'Keeta',
					metadata: ktaMetadata,
					decimal_places: 9,
					decimalPlaces: 9
				},
				account: {
					balance: '1000000000000',
					amount: '1000000000000',
					nonce: '1',
					token_balances: [
						{
							token: 'keeta_anyiff4v34alvumupagmdyosydeq24lc4def5mrpmmyhx3j6vj2uucckeqn52',
							balance: '1000000000000',
							amount: '1000000000000',
							metadata: ktaMetadata,
							info: {
								name: 'KTA',
								description: 'Keeta',
								metadata: ktaMetadata,
								decimal_places: 9,
								decimalPlaces: 9
							}
						}
					],
					metadata: ktaMetadata,
					info: {
						name: 'KTA',
						description: 'Keeta',
						metadata: ktaMetadata,
						decimal_places: 9,
						decimalPlaces: 9
					}
				},
				tokens: [
					{
						token: 'keeta_anyiff4v34alvumupagmdyosydeq24lc4def5mrpmmyhx3j6vj2uucckeqn52',
						balance: '1000000000000',
						amount: '1000000000000',
						metadata: ktaMetadata,
						info: {
							name: 'KTA',
							description: 'Keeta',
							metadata: ktaMetadata,
							decimal_places: 9,
							decimalPlaces: 9
						}
					}
				],
				balances: [
					{
						token: 'keeta_anyiff4v34alvumupagmdyosydeq24lc4def5mrpmmyhx3j6vj2uucckeqn52',
						balance: '1000000000000',
						amount: '1000000000000',
						metadata: ktaMetadata,
						decimal_places: 9,
						decimalPlaces: 9
					}
				]
			};



			if (url.includes('keeta_aj5pgcaced3jjixdn7unsybr4bx2v2p22zyhwubggp3i7474dze3ehhc5b4u4')) {
				console.log('[pw:mock] Handling Anchor Root Account request');
				void route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						account: 'keeta_aj5pgcaced3jjixdn7unsybr4bx2v2p22zyhwubggp3i7474dze3ehhc5b4u4',
						currentHeadBlock: '79EE978EB86C781270BE391BFBAA74EC5EE2E5A412909B6C4E237041B405F0CF',
						currentHeadBlockHeight: '0x9',
						representative: null,
						info: {
							name: 'KEETA',
							description: 'KeetaNet Network Address',
							metadata:
								'eJy9zU0OwiAQQOG7zJqfFAwCd/AQFKaRaGkD00bTcHd1YzyBu7d4yXfAjrXlpYAfGMStVizxeQkr+APwQVhLuIMHNVplUWuujFP8ZNBxO5yRu9HpZPSk7JSAwVY/85VobV7KRoFyFISNxA2RgojLLOd3pEBB/mqdQcO654jtD/KX6v0FYXJTqA==',
							defaultPermission: ['0x121', '0x0']
						},
						balances: []
					})
				});
				return;
			}

			if (url.includes('/countries')) {
				console.log('[pw:mock] Handling KYC countries request');
				void route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify([
						{ code: 'US', name: 'United States' },
						{ code: 'GB', name: 'United Kingdom' }
					])
				});
				return;
			}

			if (url.includes('/verification/providers')) {
				console.log('[pw:mock] Handling KYC providers request');
				void route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify([{ id: 'provider1', ca: 'base64ca' }])
				});
				return;
			}

			void route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(mockData)
			});
		});

		context.on('page', (page) => {
			attachLogging(page, 'page');
		});

		context.on('serviceworker', (worker) => {
			worker.on('close', () => {
				console.log('[pw:serviceworker] closed');
			});
		});

		context.on('requestfailed', (request) => {
			if (request.failure()?.errorText === 'net::ERR_FILE_NOT_FOUND') {
				console.error(`[pw:requestfailed] ${request.url()} - ${request.failure()?.errorText}`);
			}
		});

		context.on('console', (msg) => {
			const page = msg?.page();
			if (page) {
				logConsoleMessage('page', msg);
				return;
			}

			const worker = msg.location()?.url?.startsWith('chrome-extension://') ? 'serviceworker' : 'context';
			logConsoleMessage(worker, msg);
		});

		// Use the context in tests
		await use(context);

		// Cleanup
		await context.close();
		await rm(userDataDir, { recursive: true, force: true });
	},

	// Get extension ID from service worker
	extensionId: async ({ context }, use) => {
		// Wait a bit for extension to initialize
		await new Promise((resolve) => setTimeout(resolve, 1000));

		const extractId = (url: string | undefined): string | null =>
			url ? url.match(/chrome-extension:\/\/([^/]+)/)?.[1] ?? null : null;

		const deadline = Date.now() + 30000;
		while (Date.now() < deadline) {
			const serviceWorker = context.serviceWorkers()[0];
			const workerId = extractId(serviceWorker?.url());
			if (workerId) {
				await use(workerId);
				return;
			}

			try {
				const sw = await context.waitForEvent('serviceworker', { timeout: 500 });
				const swId = extractId(sw?.url());
				if (swId) {
					await use(swId);
					return;
				}
			} catch {
				// ignore and retry until deadline
			}

			await new Promise((resolve) => setTimeout(resolve, 200));
		}

		throw (new Error('Could not determine extension ID'));
	},

	extensionPage: async ({ page, extensionId }, use) => {
		const model = new ExtensionPage(page, extensionId);
		await use(model);
	},

	extensionHarness: async ({ extensionPage }, use) => {
		const harness: ExtensionTestHarness = {
			pageModel: extensionPage,
			resetExtension: async () => {
				await extensionPage.clearStorage();
				await extensionPage.waitForInitialization();
			},
			importPrimaryWallet: async () => {
				const { mnemonic, name, password } = TEST_WALLETS.PRIMARY;
				// Always navigate to the popup landing screen to ensure the Import wallet
				// CTA is present before trying to interact with the import form.
				await extensionPage.goto();
				await extensionPage.clickImportWallet();
				await extensionPage.fillImportForm(mnemonic, name, password);
				await extensionPage.submitImport();
				await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_IMPORT);
			},
			lockWalletViaRuntime: async () => {
				await extensionPage.page.evaluate(() => {
					return (new Promise<void>((resolve) => {
						chrome.runtime.sendMessage({ type: 'keeta:session:lock' }, () => resolve());
					}));
				});
			}
		};

		await use(harness);
	}
});

export { expect } from '@playwright/test';
