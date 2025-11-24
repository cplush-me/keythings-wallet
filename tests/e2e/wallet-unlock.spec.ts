import { test, expect } from './fixtures/extension-fixture';
import { TEST_WALLETS, TEST_TIMEOUTS } from './fixtures/test-wallet-data';

test.describe('Wallet Unlock Flow', () => {
  test.beforeEach(async ({ extensionHarness, extensionPage }) => {
    await extensionHarness.resetExtension();
    await extensionHarness.importPrimaryWallet();
    await extensionHarness.lockWalletViaRuntime();
    await extensionPage.goto();
  });

  test('unlocks wallet with correct password', async ({ extensionPage }) => {
    const { password } = TEST_WALLETS.PRIMARY;

    await expect(extensionPage.page.locator('text=Wallet locked')).toBeVisible();

    await extensionPage.unlockWithPassword(password);
    await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_UNLOCK);
  });

  test('shows error for incorrect password', async ({ extensionPage }) => {
    await expect(extensionPage.page.locator('text=Wallet locked')).toBeVisible();

    await extensionPage.page.fill('#unlockPassword', 'WrongPassword123!');
    await extensionPage.page.click('text=Unlock wallet');

    const error = await extensionPage.waitForError();
    expect(error).toBe('Incorrect password');
  });

  test('implements rate limiting after failed attempts', async ({ extensionPage }) => {
    await expect(extensionPage.page.locator('text=Wallet locked')).toBeVisible();

    for (let i = 0; i < 3; i += 1) {
      await extensionPage.page.fill('#unlockPassword', `Wrong${i}`);
      await extensionPage.page.click('text=Unlock wallet');
      await extensionPage.page.waitForTimeout(500);
    }

    const error = await extensionPage.waitForError();
    expect(error).toMatch(/Please wait \d+ second before trying again\./);

    const sessionState = await extensionPage.page.evaluate(() => {
      return new Promise<{ nextAttemptAllowedAt?: number | null }>((resolve, reject) => {
        chrome.runtime.sendMessage({ type: 'keeta:session:get-state' }, (response) => {
          if (!response?.ok) {
            reject(new Error(response?.error ?? 'no-response'));
            return;
          }
          resolve({ nextAttemptAllowedAt: response.state.session?.nextAttemptAllowedAt ?? null });
        });
      });
    });

    const now = Date.now();
    // Allow small timing jitter between when the session state was computed and when we perform the check.
    // The important guarantee is that the nextAttemptAllowedAt is not in the distant past.
    expect(sessionState.nextAttemptAllowedAt).toBeGreaterThan(now - 1000);
  });
});
