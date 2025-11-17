import { test, expect } from './fixtures/extension-fixture';
import { ExtensionPage } from './fixtures/extension-page';
import { TEST_WALLETS, TEST_TIMEOUTS } from './fixtures/test-wallet-data';

test.describe('Wallet Unlock Flow', () => {
  let extensionPage: ExtensionPage;

  test.beforeEach(async ({ page, extensionId }) => {
    extensionPage = new ExtensionPage(page, extensionId);
    await extensionPage.clearStorage(); // This navigates to the extension and clears storage
    await extensionPage.waitForInitialization();
    
    // Import a wallet first so we have something to unlock
    const { mnemonic, name, password } = TEST_WALLETS.PRIMARY;
    await extensionPage.clickImportWallet();
    await extensionPage.fillImportForm(mnemonic, name, password);
    await extensionPage.submitImport();
    
    // Ensure dashboard is fully rendered before manipulating lock state
    await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_IMPORT);

    // Lock the wallet
    await extensionPage.page.evaluate(() => {
      return new Promise<void>((resolve) => {
        chrome.runtime.sendMessage({ type: 'keeta:session:lock' }, () => resolve());
      });
    });
    
    // Reload to show lock screen
    await extensionPage.goto();
  });

  test('unlocks wallet with correct password', async () => {
    const { password } = TEST_WALLETS.PRIMARY;

    // Should show lock screen
    await expect(extensionPage.page.locator('text=Wallet locked')).toBeVisible();

    // Enter password and unlock
    await extensionPage.unlockWithPassword(password);

    await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_UNLOCK);
  });

  test('shows error for incorrect password', async () => {
    await expect(extensionPage.page.locator('text=Wallet locked')).toBeVisible();

    // Try wrong password
    await extensionPage.page.fill('#unlockPassword', 'WrongPassword123!');
    await extensionPage.page.click('text=Unlock wallet');

    // Should show error
    const error = await extensionPage.waitForError();
    expect(error).toBe('Incorrect password');
  });

  test('implements rate limiting after failed attempts', async () => {
    await expect(extensionPage.page.locator('text=Wallet locked')).toBeVisible();

    // Try wrong password multiple times
    for (let i = 0; i < 3; i++) {
      await extensionPage.page.fill('#unlockPassword', `Wrong${i}`);
      await extensionPage.page.click('text=Unlock wallet');
      await extensionPage.page.waitForTimeout(500);
    }

    // Match the actual rate limit message
    const error = await extensionPage.waitForError();
    expect(error).toMatch(/Please wait \d+ second before trying again\./);
  });

});

