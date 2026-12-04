// @ts-check
const { test: setup, expect } = require('@playwright/test');
const fs = require('fs');
const { DELEGATES, EVENT_SLUG, acceptEulaIfShown } = require('./utils/mr_lib');

const AUTH_FILE = 'playwright/.auth/delegate-user.json';
const SESSION_STORAGE_FILE = 'playwright/.auth/delegate-session-storage.json';
const { u: USERNAME, p: PASSWORD } = DELEGATES.SILVERLINE;

setup('authenticate delegate', async ({ page }) => {
  await page.goto(`/delegate/${EVENT_SLUG}`);

  await page.getByLabel('Username').fill(USERNAME);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Login' }).click();

  await page.waitForURL(/\/delegate\/.+\/dashboard|terms-of-service/, { timeout: 20000 });
  await acceptEulaIfShown(page);
  await page.waitForURL(/\/delegate\/.+\/dashboard/, { timeout: 20000 });

  await expect(page.getByText('My Profile')).toBeVisible();

  await page.context().storageState({ path: AUTH_FILE });

  const sessionStorageData = await page.evaluate(() => ({ ...sessionStorage }));
  fs.writeFileSync(SESSION_STORAGE_FILE, JSON.stringify(sessionStorageData));
});
