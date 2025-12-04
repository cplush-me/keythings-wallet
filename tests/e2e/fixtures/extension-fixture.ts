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
    const extensionPath = path.join(__dirname, '..', '..', '..', 'apps', 'extension', 'dist');
    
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
      const suppressedSubstrings = [
        'Video failed to load, showing fallback avatar',
        'Failed to fetch KTA price data',
        'Recipient validation failed for fee calculation'
      ];

      if (suppressedSubstrings.some((pattern) => text.includes(pattern))) {
        return;
      }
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

    await context.route(
      /https:\/\/api\.coingecko\.com\/api\/v3\/simple\/price.*ids=keeta/i,
      (route) => {
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ keeta: { usd: 0.15, usd_24h_change: 0 } })
        });
      }
    );

    await context.route('**/processing-animation.mp4', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'video/mp4',
        body: ''
      });
    });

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

    context.on('requestfailed', (request) => {
      if (request.failure()?.errorText === 'net::ERR_FILE_NOT_FOUND') {
        // eslint-disable-next-line no-console
        console.error(`[pw:requestfailed] ${request.url()} - ${request.failure()?.errorText}`);
      }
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
    
    const extractId = (url: string | undefined): string | null =>
      url ? url.match(/chrome-extension:\/\/([^/]+)/)?.[1] ?? null : null;

    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const serviceWorker = context.serviceWorkers()[0];
      const workerId = extractId(serviceWorker?.url());
      if (workerId) {
        await use(workerId);
        return;
      }

      const background = context.backgroundPages()[0];
      const bgId = extractId(background?.url());
      if (bgId) {
        await use(bgId);
        return;
      }

      try {
        const sw = await context.waitForEvent('serviceworker', { timeout: 500 });
        const swId = extractId(sw?.url());
        if (swId) {
          await use(swId);
          return;
        }
      } catch {
        // ignore and retry until deadline
      }

      await new Promise((resolve) => setTimeout(resolve, 200));
    }

    throw new Error('Could not determine extension ID');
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

