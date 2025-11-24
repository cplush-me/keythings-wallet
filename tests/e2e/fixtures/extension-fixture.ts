/**
 * Custom Playwright fixture for testing Chrome MV3 extensions
 * 
 * This fixture properly loads the extension using launchPersistentContext
 * which is the recommended approach for extension testing.
 */

import { test as base, chromium } from '@playwright/test';
import type { BrowserContext, ConsoleMessage, Page } from '@playwright/test';
import path from 'path';
import { tmpdir } from 'os';
import { mkdtemp, rm } from 'fs/promises';

import { ExtensionPage } from './extension-page';
import { TEST_WALLETS, TEST_TIMEOUTS } from './test-wallet-data';

export type ExtensionTestHarness = {
  pageModel: ExtensionPage;
  resetExtension: () => Promise<void>;
  importPrimaryWallet: () => Promise<void>;
  lockWalletViaRuntime: () => Promise<void>;
};

type ExtensionFixtures = {
  context: BrowserContext;
  extensionId: string;
  extensionPage: ExtensionPage;
  extensionHarness: ExtensionTestHarness;
};

export const test = base.extend<ExtensionFixtures>({
  // Override context to use persistent context with extension
  context: async ({}, use) => {
    const extensionPath = path.join(__dirname, '..', '..', '..', 'dist');
    
    // Create temporary user data directory
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'playwright-extension-'));
    
    // Launch persistent context with extension
    const context = await chromium.launchPersistentContext(userDataDir, {
      headless: false, // Extensions require non-headless mode
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        '--no-sandbox',
        '--disable-setuid-sandbox',
      ],
    });

    const logConsoleMessage = (source: string, message: ConsoleMessage): void => {
      const text = message.text();
      const type = message.type();
      // eslint-disable-next-line no-console
      console.log(`[pw:${source}:console:${type}] ${text}`);
    };

    const attachLogging = (page: Page, source: string): void => {
      page.on('console', (msg) => logConsoleMessage(source, msg));

      page.on('pageerror', (error) => {
        // eslint-disable-next-line no-console
        console.error(`[pw:${source}:pageerror]`, error);
      });
    };

    for (const page of context.pages()) {
      attachLogging(page, 'page');
    }

    context.on('page', (page) => {
      attachLogging(page, 'page');
    });

    context.on('backgroundpage', (page) => {
      attachLogging(page, 'background');
    });

    context.on('serviceworker', (worker) => {
      worker.on('close', () => {
        // eslint-disable-next-line no-console
        console.log('[pw:serviceworker] closed');
      });
    });

    context.on('console', (msg) => {
      const page = msg?.page();
      if (page) {
        const source = context.backgroundPages().includes(page) ? 'background' : 'page';
        logConsoleMessage(source, msg);
        return;
      }

      const worker = msg.location()?.url?.startsWith('chrome-extension://') ? 'serviceworker' : 'context';
      logConsoleMessage(worker, msg);
    });

    // Use the context in tests
    await use(context);

    // Cleanup
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
  },

  // Get extension ID from service worker
  extensionId: async ({ context }, use) => {
    // Wait a bit for extension to initialize
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    // Try to get service worker
    let serviceWorker = context.serviceWorkers()[0];
    
    // If not available, wait for it
    if (!serviceWorker) {
      try {
        serviceWorker = await context.waitForEvent('serviceworker', { timeout: 5000 });
      } catch {
        // Service worker might not activate immediately
        // Try getting it from a background page as fallback
        const backgrounds = context.backgroundPages();
        if (backgrounds.length > 0) {
          const url = backgrounds[0].url();
          const id = url.match(/chrome-extension:\/\/([^\/]+)/)?.[1];
          if (id) {
            await use(id);
            return;
          }
        }
        
        throw new Error('Could not determine extension ID');
      }
    }
    
    const url = serviceWorker.url();
    const id = url.match(/chrome-extension:\/\/([^\/]+)/)?.[1];
    
    if (!id) {
      throw new Error('Could not extract extension ID from service worker URL');
    }
    
    await use(id);
  },

  extensionPage: async ({ page, extensionId }, use) => {
    const model = new ExtensionPage(page, extensionId);
    await use(model);
  },

  extensionHarness: async ({ extensionPage }, use) => {
    const harness: ExtensionTestHarness = {
      pageModel: extensionPage,
      resetExtension: async () => {
        await extensionPage.clearStorage();
        await extensionPage.waitForInitialization();
      },
      importPrimaryWallet: async () => {
        const { mnemonic, name, password } = TEST_WALLETS.PRIMARY;
        // Always navigate to the popup landing screen to ensure the Import wallet
        // CTA is present before trying to interact with the import form.
        await extensionPage.goto();
        await extensionPage.clickImportWallet();
        await extensionPage.fillImportForm(mnemonic, name, password);
        await extensionPage.submitImport();
        await extensionPage.expectDashboardVisible(TEST_TIMEOUTS.WALLET_IMPORT);
      },
      lockWalletViaRuntime: async () => {
        await extensionPage.page.evaluate(() => {
          return new Promise<void>((resolve) => {
            chrome.runtime.sendMessage({ type: 'keeta:session:lock' }, () => resolve());
          });
        });
      },
    };

    await use(harness);
  },
});

export { expect } from '@playwright/test';

