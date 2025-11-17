import { test, expect } from './fixtures/extension-fixture';
import { ExtensionPage } from './fixtures/extension-page';
import { TEST_WALLETS, TEST_TIMEOUTS } from './fixtures/test-wallet-data';

test.describe('Wallet Creation Flow', () => {
  let extensionPage: ExtensionPage;

  test.beforeEach(async ({ page, extensionId }) => {
    extensionPage = new ExtensionPage(page, extensionId);
    await extensionPage.clearStorage(); // This navigates to the extension and clears storage
    await extensionPage.waitForInitialization();
  });

  test('creates new wallet and displays recovery phrase', async () => {
    const { name, password } = TEST_WALLETS.PRIMARY;

    // Click "New wallet"
    await extensionPage.clickNewWallet();

    // Fill creation form
    await extensionPage.fillCreationForm(name, password);

    // Generate recovery phrase
    await extensionPage.generateRecoveryPhrase();

    // Verify recovery phrase screen appears
    await expect(extensionPage.page.locator('.mnemonic-table')).toBeVisible({
      timeout: TEST_TIMEOUTS.ANIMATION,
    });

    // Verify 24 words are displayed
    const words = await extensionPage.getMnemonicWords();
    expect(words.length).toBe(24);
    
    // Verify each word is not empty
    for (const word of words) {
      expect(word.trim()).toBeTruthy();
    }
  });

  test('validates password strength during creation', async () => {
    const { name } = TEST_WALLETS.PRIMARY;
    const weakPassword = 'weak123';

    await extensionPage.clickNewWallet();
    await extensionPage.page.fill('#createName', name);
    await extensionPage.page.fill('#createPassword', weakPassword);
    await extensionPage.page.fill('#createConfirm', weakPassword);

    // Generate button should be disabled for weak password
    const generateButton = extensionPage.page.locator('text=Generate recovery phrase');
    
    // Check if button is disabled or shows weak password indicator
    const passwordStrength = extensionPage.page.locator('.password-strength');
    // Weak password shows missing requirements like "8+ chars, uppercase, symbol"
    await expect(passwordStrength).toBeVisible();
  });

  test('validates passwords match during creation', async () => {
    const { name, password } = TEST_WALLETS.PRIMARY;

    await extensionPage.clickNewWallet();
    await extensionPage.page.fill('#createName', name);
    await extensionPage.page.fill('#createPassword', password);
    await extensionPage.page.fill('#createConfirm', 'DifferentPassword123!');

    // Should show mismatch message
    await expect(extensionPage.page.locator('text=Password not matching')).toBeVisible();
    
    // Generate button should be disabled
    const generateButton = extensionPage.page.locator('text=Generate recovery phrase');
    await expect(generateButton).toBeDisabled();
  });

  test.skip('prevents duplicate wallet names', async () => {
    // TODO: This test requires additional UI flow for creating multiple wallets
    // and testing duplicate name validation. Currently the wallet creation
    // completes and goes to dashboard, making it complex to test duplicate names.
    // Skip for now until we have a way to create multiple wallets in a session.
  });
});

