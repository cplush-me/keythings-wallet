import { test, expect } from './fixtures/extension-fixture';

test.describe('KYC Verification Flow', () => {
	test.beforeEach(async ({ extensionHarness }) => {
		await extensionHarness.resetExtension();
		await extensionHarness.importPrimaryWallet();
	});

	test('navigates to KYC certificates page', async ({ extensionPage }) => {
		await extensionPage.clickCertificates();
		// Check for page title
		await expect(extensionPage.page.locator('h1, .popup-page-header-title')).toContainText(/Certificate/i);
		// Check for "Add certificate" button (footer button)
		await expect(extensionPage.page.locator('button:has-text(\"Add certificate\")')).toBeVisible({ timeout: 10000 });
	});

	test('selects region and provider', async ({ extensionPage }) => {
		await extensionPage.clickCertificates();

		// Click the "Add certificate" button in the footer
		await extensionPage.page.click('button:has-text(\"Add certificate\")');

		// Check for region search input
		await expect(extensionPage.page.locator('input[placeholder*=\"Search country\"]')).toBeVisible({ timeout: 10000 });
	});
});
