import { test, expect } from './fixtures/extension-fixture';
import { TEST_WALLETS, TEST_TIMEOUTS } from './fixtures/test-wallet-data';

test.describe('Wallet Import Flow', () => {
  test.beforeEach(async ({ extensionHarness }) => {
    await extensionHarness.resetExtension();
  });

  test('shows error for invalid mnemonic', async ({ extensionPage }) => {
    const invalidMnemonic = 'invalid mnemonic phrase';
    const { name, password } = TEST_WALLETS.PRIMARY;
    
    await extensionPage.clickImportWallet();
    await extensionPage.fillImportForm(invalidMnemonic, name, password);
    await extensionPage.submitImport();
    
    // Wait for error message using the helper method
    const errorMessage = await extensionPage.waitForError();
    expect(errorMessage).toContain('invalid mnemonic phrase');
  });

  test('validates password strength on import', async ({ extensionPage }) => {
    const { mnemonic, name } = TEST_WALLETS.PRIMARY;
    const weakPassword = 'weak';

    await extensionPage.clickImportWallet();
    await extensionPage.page.fill('#importSecret', mnemonic);
    await extensionPage.page.fill('#importName', name);
    await extensionPage.page.fill('#importPassword', weakPassword);
    await extensionPage.page.fill('#importConfirm', weakPassword);
    
    // Check password strength indicator shows weak
    const strengthIndicator = extensionPage.page.locator('.password-strength');
    // Weak password shows missing requirements
    await expect(strengthIndicator).toBeVisible();
    const importButton = extensionPage.page.locator('button[type="submit"]:has-text("Import wallet")');
    await expect(importButton).toBeDisabled();
  });

  test('validates passwords match on import', async ({ extensionPage }) => {
    const { mnemonic, name, password } = TEST_WALLETS.PRIMARY;

    await extensionPage.clickImportWallet();
    await extensionPage.page.fill('#importSecret', mnemonic);
    await extensionPage.page.fill('#importName', name);
    await extensionPage.page.fill('#importPassword', password);
    await extensionPage.page.fill('#importConfirm', 'DifferentPassword123!');

    // Should show password mismatch
    await expect(extensionPage.page.locator('text=Passwords do not match')).toBeVisible();
    const importButton = extensionPage.page.locator('button[type="submit"]:has-text("Import wallet")');
    await expect(importButton).toBeDisabled();
  });

  test('handles Enter key press on import form', async ({ extensionPage }) => {
    const { mnemonic, name, password } = TEST_WALLETS.PRIMARY;

    await extensionPage.clickImportWallet();
    await extensionPage.fillImportForm(mnemonic, name, password);

    // Press Enter on last input field
    await extensionPage.page.fill('#importConfirm', password);
    await extensionPage.page.press('#importConfirm', 'Enter');

    await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_IMPORT);
  });
});

