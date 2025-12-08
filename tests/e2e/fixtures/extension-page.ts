/**
 * Page Object Model for Keythings Wallet Extension
 *
 * Provides helper methods and selectors for interacting with
 * the extension UI in E2E tests.
 */

import { expect, type Page, type ElementHandle } from '@playwright/test';

export class ExtensionPage {
	constructor(
		public readonly page: Page,
		public readonly extensionId: string
	) { }

	/**
   * Navigate to the extension popup
   */
	async goto(): Promise<void> {
		await this.page.goto(`chrome-extension://${this.extensionId}/apps/extension/src/popup/index.html`);
		await this.page.waitForLoadState('domcontentloaded');
	}

	/**
   * Wait for the wallet to initialize
   */
	async waitForInitialization(): Promise<void> {
		// Wait for loading spinner to disappear
		await this.page.waitForSelector('.journey-loading', { state: 'hidden', timeout: 10000 }).catch(() => {
			// Loading might not appear if already initialized
		});
	}

	/**
   * Click "New wallet" button on landing page
   */
	async clickNewWallet(): Promise<void> {
		await this.page.click('text=New wallet');
	}

	/**
   * Click "Import wallet" button on landing page
   */
	async clickImportWallet(): Promise<void> {
		await this.page.getByRole('button', { name: 'Import wallet' }).click();
	}

	/**
   * Click "Unlock saved wallet" button on landing page
   */
	async clickUnlockWallet(): Promise<void> {
		await this.page.click('text=Unlock saved wallet');
	}

	/**
   * Fill in wallet creation form
   */
	async fillCreationForm(name: string, password: string): Promise<void> {
		await this.page.fill('#createName', name);
		await this.page.fill('#createPassword', password);
		await this.page.fill('#createConfirm', password);
	}

	/**
   * Fill in wallet import form
   */
	async fillImportForm(mnemonic: string, name: string, password: string): Promise<void> {
		await this.page.fill('#importSecret', mnemonic);
		await this.page.fill('#importName', name);
		await this.page.fill('#importPassword', password);
		await this.page.fill('#importConfirm', password);
	}

	/**
   * Click generate recovery phrase button
   */
	async generateRecoveryPhrase(): Promise<void> {
		await this.page.click('text=Generate recovery phrase');
	}

	/**
   * Get the displayed mnemonic words from the backup screen
   */
	async getMnemonicWords(): Promise<string[]> {
		const cells = await this.page.locator('.mnemonic-word').allTextContents();
		return(cells);
	}

	/**
   * Click "I've backed it up" to proceed to challenge
   */
	async confirmBackup(): Promise<void> {
		await this.page.click('text=I\'ve backed it up');
	}

	/**
   * Complete the recovery phrase challenge
   * (fills in the requested words)
   */
	async completeChallenge(mnemonicWords: string[]): Promise<void> {
		// Find all challenge inputs
		const inputs = await this.page.locator('input[id^="challenge-"]').all();

		for (const input of inputs) {
			const label = await this.page.locator(`label[for="${await input.getAttribute('id')}"]`).textContent();
			const wordNumber = label?.match(/Word (\d+)/)?.[1];

			if (wordNumber) {
				const wordIndex = parseInt(wordNumber) - 1;
				await input.fill(mnemonicWords[wordIndex]);
			}
		}
	}

	/**
   * Click "Complete setup" after challenge
   */
	async completeSetup(): Promise<void> {
		await this.page.click('text=Complete setup');
	}

	/**
   * Click "Import wallet" submit button
   */
	async submitImport(): Promise<void> {
		await this.page.click('button[type="submit"]:has-text("Import wallet")');
	}

	/**
   * Fill unlock password and submit
   */
	async unlockWithPassword(password: string): Promise<void> {
		await this.page.fill('#unlockPassword', password);
		await this.page.click('text=Unlock wallet');
	}

	/**
   * Check if dashboard is visible
   */
	async isDashboardVisible(): Promise<boolean> {
		return(await this.page.locator('[data-testid="dashboard"], .dashboard-view').first().isVisible());
	}

	/**
   * Attempt to read a wallet address from visible UI elements.
   */
	async getWalletAddress(): Promise<string | null> {
		try {
			console.log('Starting getWalletAddress...');

			const selectors = [
				'[data-testid*="wallet-address"]',
				'[data-testid*="address"]',
				'[class*="wallet-address"]',
				'[class*="account-address"]',
				'.wallet-address',
				'.public-key',
				'.address-text',
				'code',
				'pre'
			];

			for (const selector of selectors) {
				let elements: ElementHandle<HTMLElement | SVGElement>[] = [];
				try {
					elements = await this.page.$$(selector);
				} catch (queryError) {
					console.error(`Error querying selector ${selector}`, queryError);
					continue;
				}

				for (const element of elements) {
					try {
						if (!(await element.isVisible())) {
							continue;
						}

						const text = (await element.textContent())?.trim();
						if (!text) {
							continue;
						}

						const match = text.match(/keeta_[a-z0-9]{60,}/i);
						if (match) {
							console.log(`Found wallet address using selector ${selector}`);
							return(match[0]);
						}
					} catch (elementError) {
						console.error('Error inspecting potential address element', elementError);
					}
				}
			}

			try {
				const pageContent = await this.page.content();
				const match = pageContent.match(/keeta_[a-z0-9]{60,}/i);
				if (match) {
					console.log('Found wallet address in page content');
					return(match[0]);
				}
			} catch (contentError) {
				console.error('Error searching page content for wallet address', contentError);
			}

			console.log('Wallet address not found in UI');
			return(null);
		} catch (error) {
			console.error('Error in getWalletAddress', error);
			return(null);
		}
	}

	/**
   * Click settings/profile button
   */
	async openSettings(): Promise<void> {
		await this.page.click('[data-testid="settings-button"], text=Settings');
	}

	/**
   * Lock the wallet from settings/dashboard
   */
	async lockWallet(): Promise<void> {
		await this.page.click('text=Lock wallet');
	}

	/**
   * Check if wallet is showing lock screen
   */
	async isLockScreenVisible(): Promise<boolean> {
		return(await this.page.locator('text=Wallet locked').isVisible());
	}

	/**
   * Wait for an error message to appear in the UI
   */
	async waitForError(timeout = 5000): Promise<string | null> {
		try {
			// First, try to find any visible error message
			const errorSelectors = [
				// Common error message selectors
				'[role="alert"]',
				'[data-testid*="error"]',
				'.error-message',
				'.text-red-500',
				'.text-red-600',
				'.Mui-error',
				'.ant-form-explain',
				'.ant-form-item-has-error',
				// More specific selectors based on common patterns
				'div[class*="error"]',
				'div[class*="Error"]',
				'p[class*="error"]',
				'span[class*="error"]',
				// Generic text that might indicate an error
				':text("error"):visible',
				':text("Error"):visible',
				':text("failed"):visible',
				':text("Failed"):visible',
				// Form validation errors
				':text("is required"):visible',
				':text("invalid"):visible',
				':text("Invalid"):visible'
			];

			// Wait for any error element to appear
			const errorElement = await this.page.waitForSelector(
				errorSelectors.join(','),
				{ timeout, state: 'visible' }
			).catch(() => null);

			if (errorElement) {
				const errorText = await errorElement.textContent();
				if (errorText?.trim()) {
					return(errorText.trim());
				}
			}

			// If no error element found, check for toast notifications
			const toastSelectors = [
				'.toast-error',
				'.ant-message-error',
				'.MuiAlert-filledError',
				'.MuiSnackbarContent-root',
				'.chakra-toast',
				'[role="status"]',
				'[aria-live="assertive"]'
			];

			for (const selector of toastSelectors) {
				const toast = this.page.locator(selector).first();
				if (await toast.isVisible({ timeout: 1000 })) {
					const toastText = await toast.textContent();
					if (toastText?.trim()) {
						return(toastText.trim());
					}
				}
			}

			// As a last resort, look for any red text on the page
			const redText = this.page.locator('*', { hasText: /./ }).filter({
				has: this.page.locator(':is([style*="color: red"], [style*="color:red"], .text-red-500, .text-red-600)')
			}).first();

			if (await redText.isVisible({ timeout: 1000 })) {
				const redTextContent = await redText.textContent();
				if (redTextContent?.trim()) {
					return(redTextContent.trim());
				}
			}

			// If we still haven't found an error, log the page content for debugging
			const pageContent = await this.page.content();
			console.log('Page content when waiting for error:', pageContent);

			// Take a screenshot for debugging
			await this.page.screenshot({ path: 'error-not-found.png' });

			return(null);
		} catch (error) {
			console.error('Error in waitForError:', error);
			return(null);
		}
	}

	/**
   * Clear Chrome extension storage (for test cleanup)
   * Must be called after navigating to an extension page
   */
	async clearStorage(): Promise<void> {
		// Navigate to extension page first to access chrome APIs
		await this.goto();

		await this.page.evaluate(() => {
			return(new Promise<void>((resolve, reject) => {
				if (typeof chrome === 'undefined' || !chrome.storage?.local) {
					reject(new Error('Chrome storage API is not available in this context'));
					return;
				}

				chrome.storage.local.clear(() => {
					if (chrome.runtime?.lastError) {
						reject(new Error(chrome.runtime.lastError.message));
						return;
					}

					if (chrome.storage.session) {
						chrome.storage.session.clear(() => {
							if (chrome.runtime?.lastError) {
								reject(new Error(chrome.runtime.lastError.message));
								return;
							}
							resolve();
						});
					} else {
						resolve();
					}
				});
			}));
		});
	}

	async expectDashboardVisible(timeout: number): Promise<void> {
		const dashboard = this.page.locator('[data-testid="dashboard"], .dashboard-view').first();
		await expect(dashboard).toBeVisible({ timeout });

		const errorCount = await this.page
			.locator('.journey-feedback--error, .journey-validation-message--error')
			.count();
		expect(errorCount, 'Unexpected error banners rendered on dashboard').toBe(0);
	}

	/**
	 * Open Profile/Account menu
	 */
	async clickProfileMenu(): Promise<void> {
		await this.page.click('.account-selector, [title="Account menu"]');
		await this.page.waitForSelector('.account-menu-content', { state: 'visible' });
	}

	/**
	 * Click "Swap" button on dashboard
	 */
	async clickSwapButton(): Promise<void> {
		// ActionButton renders a button with text
		await this.page.click('button:has-text("Swap")');
	}

	/**
	 * Click "Manage Storage" from Profile menu
	 */
	async clickManageStorage(): Promise<void> {
		await this.clickProfileMenu();
		await this.page.click('button:has-text("Manage Storage")');
	}

	/**
	 * Click "Certificates" from Profile menu
	 */
	async clickCertificates(): Promise<void> {
		await this.clickProfileMenu();
		await this.page.click('button:has-text("Certificates")');
	}

	/**
	 * Select a token in the Swap/Send flow
	 */
	async selectToken(ticker: string): Promise<void> {
		// Assuming token rows have text matching ticker or specific testid
		await this.page.click(`text=${ticker}, [data-testid="token-row-${ticker}"]`);
	}
}

