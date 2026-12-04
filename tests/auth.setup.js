// @ts-check
const { test: setup, expect } = require('@playwright/test');
const fs = require('fs');
const { login, selectEvent, EVENT_NAME } = require('./utils/organizer');

const AUTH_FILE = 'playwright/.auth/user.json';
const SESSION_STORAGE_FILE = 'playwright/.auth/session-storage.json';

setup('authenticate', async ({ page }) => {
  await login(page);
  await expect(page.getByRole('heading', { name: 'Current Event' })).toBeVisible();

  await selectEvent(page, EVENT_NAME);
  await expect(page.getByText(EVENT_NAME, { exact: true }).first()).toBeVisible();

  await page.context().storageState({ path: AUTH_FILE });

  const sessionStorageData = await page.evaluate(() => ({ ...sessionStorage }));
  fs.writeFileSync(SESSION_STORAGE_FILE, JSON.stringify(sessionStorageData));
});
