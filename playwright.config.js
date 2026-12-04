// @ts-check
const { defineConfig, devices } = require('@playwright/test');

try { process.loadEnvFile(require('path').join(__dirname, '.env')); } catch {}

module.exports = defineConfig({
  testDir: './tests',

  forbidOnly: !!process.env.CI,

  retries: process.env.CI ? 2 : 1,

  fullyParallel: true,
  workers: process.env.CI ? 1 : undefined,

  timeout: 60 * 1000,
  expect: {
    timeout: 15 * 1000,
  },

  reporter: [['html', { open: 'never', outputFolder: 'archive/playwright-report' }], ['list']],

  outputDir: './archive/test-results',

  use: {
    baseURL: 'https://one2one.techarttrekkies.com.np',

    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',

    actionTimeout: 20 * 1000,
    navigationTimeout: 45 * 1000,
  },

  projects: [
    {
      name: 'setup',
      testMatch: /(?<!delegate-)auth\.setup\.js/,
    },
    {
      name: 'delegate-setup',
      testMatch: /delegate-auth\.setup\.js/,
    },
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/user.json',
      },
      dependencies: ['setup'],
      testMatch: /(^|[\\/])(events|delegates|manual-booking|login)\.spec\.js$/,
    },
    {
      name: 'organizer',
      use: {
        ...devices['Desktop Chrome'],
      },
      testMatch: /(^|[\\/])(sponsors|table-formation|agenda|registration-link|attendance|sponsor-categories|access-types|delegates-crud|events-crud|agenda-crud|timeslots-crud|events-duplicate)\.spec\.js$/,
    },
    {
      name: 'delegate',
      use: {
        ...devices['Desktop Chrome'],
      },
      dependencies: ['delegate-setup'],
      testMatch: /delegate-.*\.spec\.js$/,
    },
  ],
});
