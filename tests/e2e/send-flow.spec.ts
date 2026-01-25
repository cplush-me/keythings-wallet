import { test, expect } from './fixtures/extension-fixture';
import { TEST_TIMEOUTS } from './fixtures/test-wallet-data';
import type { ExtensionPage } from './fixtures/extension-page';

// E2E coverage for the Send flow inside the popup UI. These tests focus on
// validating the send form behaviour and reaching the review screen without
// depending on any specific on-chain state.

test.describe('Send Flow', () => {
	test.beforeEach(async ({ extensionHarness }) => {
		await extensionHarness.resetExtension();
		await extensionHarness.importPrimaryWallet();
	});

	const openSendForm = async (extensionPage: ExtensionPage) => {
		// Open the Send flow from the dashboard primary action buttons
		await extensionPage.page.click('text=Send');

		// New flow starts with a "Select Destination" step; older builds may land directly on the form.
		const selectDestinationHeading = extensionPage.page.getByRole('heading', { name: 'Select Destination' });
		const sendTokensHeading = extensionPage.page.getByRole('heading', { name: 'Send tokens' });

		let requiresDestinationSelection = false;
		try {
			await expect(selectDestinationHeading).toBeVisible({
				timeout: TEST_TIMEOUTS.ANIMATION
			});
			requiresDestinationSelection = true;
		} catch {
			// ignore and fall through to form assertion below
		}

		if (requiresDestinationSelection) {
			await extensionPage.page.getByRole('button', { name: /Keeta Network/i }).click();
		}

		await expect(sendTokensHeading).toBeVisible({
			timeout: TEST_TIMEOUTS.ANIMATION
		});
	};

	const selectKtaToken = async (extensionPage: ExtensionPage) => {
		await extensionPage.page.locator('button.send-token-selector').click();
		const tokenMenu = extensionPage.page.getByRole('dialog', { name: 'Select Token' });
		await expect(tokenMenu).toBeVisible({ timeout: TEST_TIMEOUTS.ANIMATION });
		await tokenMenu.getByRole('option', { name: /KTA/i }).click();
		await expect(extensionPage.page.locator('button.send-token-selector')).toContainText('KTA');

		await extensionPage.page.waitForFunction(
			() => {
				const button = document.querySelector('button.send-form-label-action');
				if (!button) {
					return (false);
				}
				const text = button.textContent ?? '';
				console.log(`[DEBUG] Max button text: "${text}"`);
				const match = text.match(/Available:\s*([0-9,]+(?:\.[0-9]+)?)/);
				if (!match) {
					return (false);
				}
				const value = Number(match[1].replace(/,/g, ''));
				return (Number.isFinite(value) && value >= 0);
			},
			null,
			{ timeout: TEST_TIMEOUTS.NETWORK_REQUEST }
		);
	};

	test('opens send form from dashboard and validates required fields', async ({ extensionPage }) => {
		await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_IMPORT);

		await openSendForm(extensionPage);

		// Review button should be disabled when required fields are empty
		const reviewButton = extensionPage.page.locator('button:has-text("Review Transaction")');
		await expect(reviewButton).toBeDisabled();
	});

	test('shows validation error for invalid recipient address', async ({ extensionPage }) => {
		const DESTINATION = 'keeta_aabsrdwxse6eg6kqtifx7we6ldkzbgrws3lnurk6wuvtvr2nj4pjvfstzndll3a';

		await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_IMPORT);
		await openSendForm(extensionPage);

		await selectKtaToken(extensionPage);

		// Enter an obviously invalid address and a small amount
		await extensionPage.page.getByPlaceholder(/Enter a valid .* address/i).fill('not-a-keeta-address');
		await extensionPage.page.fill('.send-amount-input', '1');

		// Trigger validation
		await extensionPage.page.click('button:has-text("Review Transaction")');

		// Expect a specific validation error about the recipient
		const recipientError = extensionPage.page.locator('.send-field-error:has-text("Enter a valid")');
		await expect(recipientError).toBeVisible();

		// Now correct the recipient to a valid Keeta address and ensure the error clears
		await extensionPage.page.getByPlaceholder(/Enter a valid .* address/i).fill(DESTINATION);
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
		await openSendForm(extensionPage);

		// Fill minimal valid form values
		await extensionPage.page.getByPlaceholder(/Enter a valid .* address/i).fill(DESTINATION);

		// Token selection + a valid amount are required for the review step.
		// Use a tiny amount to avoid flaky balance/decimal differences in CI.

		await selectKtaToken(extensionPage);

		await extensionPage.page.fill('.send-amount-input', '1');
		await expect(extensionPage.page.locator('.send-amount-input')).toHaveValue('1');
		await expect(
			extensionPage.page.locator('.send-field-error:has-text("Amount exceeds available balance.")')
		).toHaveCount(0);

		// With valid form values, the Review button should become enabled
		const reviewButton = extensionPage.page.getByRole('button', { name: 'Review Transaction' });
		await expect(reviewButton).toBeEnabled();

		await reviewButton.click();

		// After clicking, we should be on the review step
		await expect(extensionPage.page.getByRole('heading', { name: 'Review Transaction' })).toBeVisible({
			timeout: TEST_TIMEOUTS.NETWORK_REQUEST
		});
		await expect(extensionPage.page.getByRole('button', { name: 'Sign & Send' })).toBeVisible();
	});
});
