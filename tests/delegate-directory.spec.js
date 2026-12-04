// @ts-check
const { test, expect } = require('./delegate-fixtures');

const { EVENT_SLUG, DELEGATES } = require('./utils/mr_lib');

const BASE = `/delegate/${EVENT_SLUG}`;

test.describe('One2One Meet — Delegate Directory', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/delegates`, { waitUntil: 'networkidle' });
  });

  test('Delegates directory renders the table with all known columns', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Delegates' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Participants' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Company' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Country' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Available Slot' })).toBeVisible();
    await expect(page.getByText(/Showing \d+ to \d+ of \d+ results/)).toBeVisible();
  });

  test('Filters panel exposes Search and all filter fields', async ({ page }) => {
    await page.getByRole('button', { name: 'Filters', exact: true }).click();

    await expect(page.getByText('Search', { exact: true })).toBeVisible();
    await expect(page.getByText('Services', { exact: true })).toBeVisible();
    await expect(page.getByText('Country', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Offers', { exact: true })).toBeVisible();
    await expect(page.getByText('Needs', { exact: true })).toBeVisible();
    await expect(page.getByText('Coverage Area', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Apply Filters' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reset' })).toBeVisible();
  });

  test('searching by name filters the table down to matching rows', async ({ page }) => {
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.locator('input').first().fill(DELEGATES.PRIME.name);
    await page.getByRole('button', { name: 'Apply Filters' }).click();

    await expect(page.getByText(DELEGATES.PRIME.company, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/Showing 1 to \d of \d results/)).toBeVisible();
  });

  test('searching for a non-existent delegate shows an empty state', async ({ page }) => {
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.locator('input').first().fill('zzzzznoresults9999');
    await page.getByRole('button', { name: 'Apply Filters' }).click();

    await expect(page.getByText('No delegates found').first()).toBeVisible();
  });

  test('View opens a delegate detail page with company and contact info', async ({ page }) => {
    await page.getByRole('button', { name: 'View' }).first().click();

    await expect(page.getByRole('button', { name: 'Back to Delegates' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'About Company' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Services', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /Contact Persons?/ })).toBeVisible();
  });
});
