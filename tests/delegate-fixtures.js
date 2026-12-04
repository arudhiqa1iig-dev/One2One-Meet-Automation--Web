// @ts-check
const base = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const SESSION_STORAGE_FILE = path.join(__dirname, '..', 'playwright', '.auth', 'delegate-session-storage.json');

const test = base.test.extend({
  page: async ({ page }, use) => {
    const sessionData = JSON.parse(fs.readFileSync(SESSION_STORAGE_FILE, 'utf-8'));
    await page.addInitScript((data) => {
      for (const [key, value] of Object.entries(data)) {
        window.sessionStorage.setItem(key, value);
      }
    }, sessionData);
    await use(page);
  },
});

module.exports = { test, expect: base.expect };
