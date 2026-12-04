// @ts-check
const { test, expect } = require('@playwright/test');
const { login, selectEvent } = require('./utils/organizer');

test.use({ storageState: { cookies: [], origins: [] } });

const TABLE_CONFIG_PATH = '/organizer/tables-config';

test.describe('One2One Meet — Table Configuration', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
    await page.goto(TABLE_CONFIG_PATH, { waitUntil: 'networkidle' });
  });

  test('Tables tab lists configured table types', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Table Configuration' })).toBeVisible();
    await expect(page.getByText('Table Types')).toBeVisible();
    await expect(page.getByRole('cell', { name: 'General Floating' })).toBeVisible();
  });

  test('Table Formation tab renders the formation-type selector and saved table types', async ({ page }) => {
    await page.getByRole('button', { name: /Table Formation/ }).click();

    await expect(page.getByText('Table Formation Method')).toBeVisible();
    await expect(page.getByText('Table Formation Type')).toBeVisible();
    await expect(page.getByText('Table Types', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '+ Add Table Type' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save Table Formation' })).toBeVisible();
  });

  test('adding a table type scoped to a fresh sponsor category saves successfully', async ({ page }) => {
    const categoryName = `PW Table Category ${Date.now()}`;
    await page.goto('/organizer/sponsor-categories', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Add Sponsor Category' }).click();
    await page.getByPlaceholder('Enter category name').fill(categoryName);
    await page.getByRole('button', { name: 'Add Sponsor Category' }).click();
    await expect(page.getByText('Sponsor category created successfully')).toBeVisible();

    await page.goto(TABLE_CONFIG_PATH, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Table Formation/ }).click();
    await page.waitForLoadState('networkidle');

    const nameInputs = page.getByPlaceholder('e.g., Gold, Silver, Floating');
    const prefixInputs = page.getByPlaceholder('e.g., GOLD, TABLE');

    let countBefore = -1;
    for (let stableReads = 0; stableReads < 2; ) {
      const c = await nameInputs.count();
      if (c === countBefore) {
        stableReads++;
      } else {
        stableReads = 0;
        countBefore = c;
      }
      await page.waitForTimeout(300);
    }

    await page.getByRole('button', { name: '+ Add Table Type' }).click();

    await expect(nameInputs).toHaveCount(countBefore + 1);
    const idx = countBefore;

    const tableName = `PW Table ${Date.now()}`;
    const prefix = `PW${Date.now().toString().slice(-6)}`;
    await nameInputs.nth(idx).fill(tableName);
    await prefixInputs.nth(idx).fill(prefix);

    await page.getByTestId(`sponsor-category-${idx}`).getByRole('button', { name: categoryName, exact: true }).click();

    await page.getByRole('button', { name: 'Save Table Formation' }).click();

    await expect(page.getByText('Table formation saved successfully')).toBeVisible();

    await page.getByRole('button', { name: /Tables/ }).first().click();
    const row = page.getByRole('row', { name: new RegExp(tableName) });
    await expect(row).toBeVisible();
    await expect(row.getByText(categoryName, { exact: true })).toBeVisible();
  });
});
