import { test, expect } from './fixtures/extension-fixture';

test.describe('KYC Verification Flow', () => {
	test.beforeEach(async ({ extensionHarness }) => {
		await extensionHarness.resetExtension();
		await extensionHarness.importPrimaryWallet();
	});

	test('navigates to KYC certificates page', async ({ extensionPage }) => {
		await extensionPage.clickCertificates();
		await expect(extensionPage.page.locator('.popup-page-header h1')).toContainText('Certificates');
		// Button text must match case
		// "Add certificate" (from Certificates.tsx line 805)
		await expect(extensionPage.page.locator('button:has-text("Add certificate")')).toBeVisible();
	});

	test('selects region and provider', async ({ extensionPage }) => {
		await extensionPage.clickCertificates();
		await extensionPage.page.click('button:has-text("Add certificate")');

		// Check for region search input
		await expect(extensionPage.page.locator('input[placeholder="Search country..."]')).toBeVisible();
	});
});
