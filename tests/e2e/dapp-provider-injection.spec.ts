import { test, expect } from './fixtures/extension-fixture';

/**
 * The dApp-facing half of the extension had no end-to-end coverage at all:
 * nothing asserted that window.keeta actually appears on a real page. That gap
 * is why changes to web_accessible_resources could not be evaluated — a
 * regression there stops provider injection everywhere, silently, and every
 * existing spec would still pass because they only drive the popup.
 *
 * A stub page is served on an https origin that the content_scripts matches
 * cover. It deliberately avoids *.keeta.com, which the fixture already routes.
 */
const DAPP_URL = 'https://dapp.test/';

test.describe('dApp provider injection', () => {
	test.beforeEach(async ({ context }) => {
		await context.route('https://dapp.test/**', (route) => {
			void route.fulfill({
				status: 200,
				contentType: 'text/html',
				body: '<!doctype html><html><body><h1>stub dapp</h1></body></html>'
			});
		});
	});

	test('exposes window.keeta on a matching https page', async ({ page }) => {
		await page.goto(DAPP_URL);

		await page.waitForFunction(
			() => (typeof Reflect.get(window, 'keeta') !== 'undefined'),
			null,
			{ timeout: 20_000 }
		);

		const provider = await page.evaluate(() => {
			const keeta = Reflect.get(window, 'keeta');
			if (!keeta || typeof keeta !== 'object') {
				return (null);
			}
			return ({
				isKeeta: Reflect.get(keeta, 'isKeeta'),
				requestType: typeof Reflect.get(keeta, 'request'),
				onType: typeof Reflect.get(keeta, 'on')
			});
		});

		expect(provider).not.toBeNull();
		expect(provider?.isKeeta).toBe(true);
		// The EIP-1193-style surface is the contract dApps actually code against.
		expect(provider?.requestType).toBe('function');
		expect(provider?.onType).toBe('function');
	});

	test('defines the provider as non-configurable so a page cannot replace it', async ({ page }) => {
		await page.goto(DAPP_URL);
		await page.waitForFunction(
			() => (typeof Reflect.get(window, 'keeta') !== 'undefined'),
			null,
			{ timeout: 20_000 }
		);

		const descriptor = await page.evaluate(() => {
			const d = Object.getOwnPropertyDescriptor(window, 'keeta');
			return (d ? { configurable: d.configurable, writable: d.writable } : null);
		});

		expect(descriptor).not.toBeNull();
		expect(descriptor?.configurable).toBe(false);
		expect(descriptor?.writable).toBe(false);
	});
});
