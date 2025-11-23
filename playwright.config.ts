import { defineConfig, devices } from '@playwright/test';
import path from 'path';

const extensionPath = path.join(__dirname, 'dist');

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false, // Run tests sequentially for extension tests
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1, // Extension tests must run in sequence
  reporter: process.env.CI
    ? [['dot'], ['html', { outputFolder: 'tests/reports/playwright-report', open: 'never' }]]
    : [['list']],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    bypassCSP: true,
    // Store extension path for tests to use
    // extensionPath, // Commented out due to type incompatibility
  },
  projects: [
    {
      name: 'chromium-extension',
      use: {
        ...devices['Desktop Chrome'],
        // Load Chrome extension for testing
        // Note: Extensions cannot be loaded in headless mode
        // Set HEADLESS=true environment variable to force headless (tests will fail)
        headless: process.env.HEADLESS === 'true' ? true : false,
        launchOptions: {
          args: [
            `--disable-extensions-except=${extensionPath}`,
            `--load-extension=${extensionPath}`,
            '--no-sandbox',
            '--disable-setuid-sandbox',
            // Enable extension debugging
            '--enable-logging',
            '--v=1',
          ],
        },
      },
    },
  ],
  outputDir: 'tests/reports/playwright-test-results',
});
