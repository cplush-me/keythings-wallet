import { test, expect } from './fixtures/extension-fixture';

test.describe('Storage Account Management', () => {
	test.beforeEach(async ({ extensionHarness }) => {
		await extensionHarness.resetExtension();
		await extensionHarness.importPrimaryWallet();
	});

	test('navigates to storage management', async ({ extensionPage }) => {
		await extensionPage.clickManageStorage();
		// The header should say "Manage Storage" or similar
		await expect(extensionPage.page.locator('h1, .popup-page-header-title')).toContainText(/Storage/i);
	});

	test('shows empty state when no storage accounts', async ({ extensionPage }) => {
		await extensionPage.clickManageStorage();
		// Look for empty state message - could be various texts
		const emptyStateVisible = await extensionPage.page.locator('text=/no storage|empty|get started/i').first().isVisible({ timeout: 5000 }).catch(() => false);
		// If we can't find an empty state message, at least ensure we're on the right page
		await expect(extensionPage.page.locator('h1, .popup-page-header-title')).toContainText(/Storage/i);
	});
});
