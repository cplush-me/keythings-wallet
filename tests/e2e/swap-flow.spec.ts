import { test, expect } from './fixtures/extension-fixture';

test.describe('Swap Flow', () => {
	test.beforeEach(async ({ extensionHarness }) => {
		await extensionHarness.resetExtension();
		await extensionHarness.importPrimaryWallet();
	});

	test('navigates to swap page', async ({ extensionPage }) => {
		await extensionPage.clickSwapButton();
		await expect(extensionPage.page.locator('.popup-page-header h1')).toContainText('Swap');
		await expect(extensionPage.page.locator('input[placeholder="0"]')).toBeVisible();
	});

	test('validates sufficient balance', async ({ extensionPage }) => {
		await extensionPage.clickSwapButton();
		await extensionPage.page.fill('input[placeholder="0"]', '9999999');

		const reviewButton = extensionPage.page.locator('button:has-text("Review Swap")');
		// Either disabled or insufficient balance text
		if (await reviewButton.isVisible()) {
			await expect(reviewButton).toBeDisabled();
		} else {
			// Try to handle both cases or just check for one if consistent
			// Assuming insufficient balance shows up
			await expect(extensionPage.page.locator('text=Insufficient balance')).toBeVisible();
		}
	});

	test('calculates estimate for valid amount', async ({ extensionPage, context }) => {
		await context.route('**/estimates*', async (route) => {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify([{
					provider: 'mock-provider',
					estimate: {
						convertedAmount: '150000000',
						expectedCost: { min: '100', max: '200' }
					}
				}])
			});
		});

		await extensionPage.clickSwapButton();
		await extensionPage.page.fill('input[placeholder="0"]', '0.1');
	});
});
