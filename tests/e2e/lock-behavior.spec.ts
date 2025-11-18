import { test, expect } from './fixtures/extension-fixture';
import { TEST_WALLETS, TEST_TIMEOUTS } from './fixtures/test-wallet-data';

test.describe('Lock/Unlock Behavior', () => {
  test.beforeEach(async ({ extensionHarness }) => {
    await extensionHarness.resetExtension();
    await extensionHarness.importPrimaryWallet();
  });

  test('manual lock works correctly', async ({ extensionHarness, extensionPage }) => {
    // Lock the wallet
    await extensionHarness.lockWalletViaRuntime();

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

  test('lock status accessible via API', async ({ extensionPage }) => {
    // Since dashboard is visible, wallet is functionally unlocked
    // Verify we can access unlocked-only features
    const dashboardVisible = await extensionPage.isDashboardVisible();
    expect(dashboardVisible).toBe(true);
    
    // Verify action buttons are present (only available when unlocked)
    await expect(extensionPage.page.locator('text=Send')).toBeVisible();
    await expect(extensionPage.page.locator('text=Receive')).toBeVisible();
  });
});

