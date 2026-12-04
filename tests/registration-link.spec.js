// @ts-check
const { test, expect } = require('@playwright/test');
const { login, selectEvent } = require('./utils/organizer');

test.use({ storageState: { cookies: [], origins: [] } });

const REGISTRATION_LINKS_PATH = '/organizer/registration-links';

test.describe('One2One Meet — Registration Links', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
    await page.goto(REGISTRATION_LINKS_PATH, { waitUntil: 'networkidle' });
  });

  test('Registration Links page renders the list and Add New Link control', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Registration Links' })).toBeVisible();
    await expect(page.getByText('Add or edit delegate registration links')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add New Link' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Registration Link' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Access Type' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Valid Till' })).toBeVisible();
  });

  test('Add Registration Link form renders Access Type and Link Expiry Date', async ({ page }) => {
    await page.getByRole('button', { name: 'Add New Link' }).click();

    await expect(page.getByRole('heading', { name: 'Add Registration Link' })).toBeVisible();
    await expect(page.getByText('Access Type *', { exact: true })).toBeVisible();
    await expect(page.getByText('Link Expiry Date', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Link' })).toBeVisible();
  });

  test('KNOWN BUG: the Link Expiry Date calendar has every day disabled and no month navigation', async ({ page }) => {
    await page.getByRole('button', { name: 'Add New Link' }).click();
    await page.getByPlaceholder('eg: 2025-12-16').click();

    await expect(page.locator('.react-datepicker__navigation')).toHaveCount(0);
    await expect(page.locator('.react-datepicker__header__dropdown')).toBeEmpty();

    const days = page.locator('.react-datepicker__day');
    const dayCount = await days.count();
    expect(dayCount).toBeGreaterThan(0);
    const enabledDays = page.locator('.react-datepicker__day:not(.react-datepicker__day--disabled)');
    await expect(enabledDays).toHaveCount(0);
  });

  test('KNOWN BUG: submitting the Add Registration Link form with its own default date fails', async ({ page }) => {
    await page.getByRole('button', { name: 'Add New Link' }).click();
    await page.getByRole('button', { name: 'Add Link' }).click();

    await expect(page.getByText('Registration window has ended.')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${REGISTRATION_LINKS_PATH}/add$`));
  });
});
