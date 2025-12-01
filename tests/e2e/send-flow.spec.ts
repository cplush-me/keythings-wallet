import { test, expect } from './fixtures/extension-fixture';
import { TEST_WALLETS, TEST_TIMEOUTS } from './fixtures/test-wallet-data';

// E2E coverage for the Send flow inside the popup UI. These tests focus on
// validating the send form behaviour and reaching the review screen without
// depending on any specific on-chain state.

test.describe('Send Flow', () => {
  test.beforeEach(async ({ extensionHarness }) => {
    await extensionHarness.resetExtension();
    await extensionHarness.importPrimaryWallet();
  });

  test('opens send form from dashboard and validates required fields', async ({ extensionPage }) => {
    await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_IMPORT);

    // Open the Send flow from the dashboard primary action buttons
    await extensionPage.page.click('text=Send');

    // Ensure the Send Token form is visible (unique heading selector to avoid strict-mode issues)
    const sendHeading = extensionPage.page.getByRole('heading', { name: 'Send Token' });
    await expect(sendHeading).toBeVisible({
      timeout: TEST_TIMEOUTS.ANIMATION,
    });

    // Review button should be disabled when required fields are empty
    const reviewButton = extensionPage.page.locator('button:has-text("Review Transaction")');
    await expect(reviewButton).toBeDisabled();
  });

  test('shows validation error for invalid recipient address', async ({ extensionPage }) => {
    const DESTINATION = 'keeta_aabsrdwxse6eg6kqtifx7we6ldkzbgrws3lnurk6wuvtvr2nj4pjvfstzndll3a';

    await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_IMPORT);
    await extensionPage.page.click('text=Send');

    const sendHeading = extensionPage.page.getByRole('heading', { name: 'Send Token' });
    await expect(sendHeading).toBeVisible({
      timeout: TEST_TIMEOUTS.ANIMATION,
    });

    // Enter an obviously invalid address and a small amount
    await extensionPage.page.fill('.send-input', 'not-a-keeta-address');
    await extensionPage.page.fill('.send-amount-input', '1');

    await extensionPage.page.click('button:has-text("Review Transaction")');

    // Expect a specific validation error about the recipient
    const recipientError = extensionPage.page.locator('.send-field-error').first();
    await expect(recipientError).toContainText('Enter a valid Keeta address.');

    // Now correct the recipient to a valid Keeta address and ensure the error clears
    await extensionPage.page.fill('.send-input', DESTINATION);
    await extensionPage.page.click('button:has-text("Review Transaction")');

    // The error element for an invalid recipient should no longer be present
    const invalidRecipientError = extensionPage.page.locator(
      '.send-field-error:has-text("Enter a valid Keeta address.")'
    );
    await expect(invalidRecipientError).toHaveCount(0);
  });

  test('can reach review screen for a simple send', async ({ extensionPage }) => {
    const DESTINATION = 'keeta_aabsrdwxse6eg6kqtifx7we6ldkzbgrws3lnurk6wuvtvr2nj4pjvfstzndll3a';

    await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_IMPORT);
    await extensionPage.page.click('text=Send');

    const sendHeading = extensionPage.page.getByRole('heading', { name: 'Send Token' });
    await expect(sendHeading).toBeVisible({
      timeout: TEST_TIMEOUTS.ANIMATION,
    });

    // Fill minimal valid form values
    await extensionPage.page.fill('.send-input', DESTINATION);
    await extensionPage.page.fill('.send-amount-input', '1');

    await extensionPage.page.click('button:has-text("Review Transaction")');

    // With valid form values, the Review button should become enabled
    const reviewButton = extensionPage.page.locator('button:has-text("Review Transaction")');
    await expect(reviewButton).toBeEnabled();
  });
});
