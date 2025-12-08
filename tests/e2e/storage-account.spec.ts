import { test, expect } from './fixtures/extension-fixture';

test.describe('Storage Account Management', () => {
	test.beforeEach(async ({ extensionHarness }) => {
		await extensionHarness.resetExtension();
		await extensionHarness.importPrimaryWallet();
	});

	test('navigates to storage management', async ({ extensionPage }) => {
		await extensionPage.clickManageStorage();
		// Header might be "Storage" or "Manage Storage"
		await expect(extensionPage.page.locator('.popup-page-header')).toContainText(/Manage Storage/i);
	});

	test('shows empty state when no storage accounts', async ({ extensionPage }) => {
		await extensionPage.clickManageStorage();
		await expect(extensionPage.page.locator('text=No storage accounts found')).toBeVisible();
	});

	test('navigates to create storage via menu', async ({ extensionPage }) => {
		await extensionPage.clickProfileMenu();
		await extensionPage.page.click('button:has-text("Create Storage")');
		await expect(extensionPage.page.locator('.popup-page-header')).toContainText(/Create Storage/i);
	});
});
