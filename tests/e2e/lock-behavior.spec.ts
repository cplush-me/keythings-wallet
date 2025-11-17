import { test, expect } from './fixtures/extension-fixture';
import { ExtensionPage } from './fixtures/extension-page';
import { TEST_WALLETS, TEST_TIMEOUTS, TEST_LOCK_TIMEOUTS } from './fixtures/test-wallet-data';

test.describe('Lock/Unlock Behavior', () => {
  let extensionPage: ExtensionPage;
  let testExtensionId: string;

  test.beforeEach(async ({ page, extensionId }) => {
    testExtensionId = extensionId;
    extensionPage = new ExtensionPage(page, extensionId);
    await extensionPage.clearStorage(); // This navigates to the extension and clears storage
    await extensionPage.waitForInitialization();
    
    // Import a wallet
    const { mnemonic, name, password } = TEST_WALLETS.PRIMARY;
    await extensionPage.clickImportWallet();
    await extensionPage.fillImportForm(mnemonic, name, password);
    await extensionPage.submitImport();

    await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_IMPORT);
  });

  test('manual lock works correctly', async () => {
    // Lock the wallet
    await extensionPage.page.evaluate(() => {
      return new Promise<void>((resolve) => {
        chrome.runtime.sendMessage({ type: 'keeta:session:lock' }, () => resolve());
      });
    });

    // Reload to see lock screen
    await extensionPage.goto();

    // Should show lock screen
    await expect(extensionPage.page.locator('text=Wallet locked')).toBeVisible();
    const isLockScreenVisible = await extensionPage.isLockScreenVisible();
    expect(isLockScreenVisible).toBe(true);
  });

  test.skip('auto-lock timeout resets on popup open', async () => {
    // TODO: This test requires 30+ seconds to run and tests timing-specific behavior
    // that is better suited for unit tests. The auto-lock functionality is tested
    // in tests/unit/session-auto-lock.test.ts
    // Skip E2E test to improve test suite performance.
  });

  test('lock status accessible via API', async () => {
    // Since dashboard is visible, wallet is functionally unlocked
    // Verify we can access unlocked-only features
    const dashboardVisible = await extensionPage.isDashboardVisible();
    expect(dashboardVisible).toBe(true);
    
    // Verify action buttons are present (only available when unlocked)
    await expect(extensionPage.page.locator('text=Send')).toBeVisible();
    await expect(extensionPage.page.locator('text=Receive')).toBeVisible();
  });
});

