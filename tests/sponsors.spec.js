// @ts-check
const { test, expect } = require('@playwright/test');
const { login, selectEvent } = require('./utils/organizer');
const { openComboboxByPlaceholder, pickFirstOption } = require('./utils/dropdowns');

const SPONSOR_CATEGORIES_PATH = '/organizer/sponsor-categories';
const SPONSORS_ADD_PATH = '/organizer/sponsors/add';
const ADD_DELEGATE_PATH = '/organizer/delegates/add';

test.describe('One2One Meet — Sponsor Categories', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
  });

  test('Sponsor Category list renders and Add Sponsor Category opens the form', async ({ page }) => {
    await page.goto(SPONSOR_CATEGORIES_PATH, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Sponsor Category' })).toBeVisible();

    await page.getByRole('button', { name: 'Add Sponsor Category' }).click();
    await expect(page.getByRole('heading', { name: 'Add Sponsor Category' })).toBeVisible();
    await expect(page.getByPlaceholder('Enter category name')).toBeVisible();
    await expect(page.getByText('Hierarchy')).toBeVisible();
    await expect(page.getByText('Display', { exact: true })).toBeVisible();
    await expect(page.getByText('Promote', { exact: true })).toBeVisible();
  });

  test('creating a sponsor category with a name succeeds', async ({ page }) => {
    const categoryName = `PW Category ${Date.now()}`;

    await page.goto(SPONSOR_CATEGORIES_PATH, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Add Sponsor Category' }).click();
    await page.getByPlaceholder('Enter category name').fill(categoryName);
    await page.getByRole('button', { name: 'Add Sponsor Category' }).click();

    await expect(page.getByText('Sponsor category created successfully')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${SPONSOR_CATEGORIES_PATH}$`));

    await page.getByPlaceholder('Search category name').fill(categoryName);
    await expect(page.getByText(categoryName, { exact: true }).first()).toBeVisible();
  });
});

test.describe('One2One Meet — Add Sponsor', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
  });

  test('Add Sponsor page renders the Delegate and Sponsor Category pickers', async ({ page }) => {
    await page.goto(SPONSORS_ADD_PATH, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Add Sponsor' })).toBeVisible();
    await expect(page.getByText('Delegate', { exact: true })).toBeVisible();
    await expect(page.getByText('Sponsor Category', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create Sponsor' })).toBeVisible();
  });

  test('promoting a freshly-created delegate into a sponsor category succeeds', async ({ page }) => {
    const companyName = `PW Sponsor Delegate ${Date.now()}`;

    await page.goto(ADD_DELEGATE_PATH, { waitUntil: 'networkidle' });
    await page.getByLabel('Company Name', { exact: false }).fill(companyName);
    await openComboboxByPlaceholder(page, 'Select access type');
    await pickFirstOption(page);
    const countryInput = page.getByLabel('Select Country', { exact: true });
    await countryInput.click();
    await countryInput.fill('Nepal');
    await page.locator('.react-select__menu').getByText('Nepal', { exact: true }).click();
    await page.getByPlaceholder('Enter first name').fill('Sponsor');
    await page.getByPlaceholder('Enter last name').fill('Delegate');
    await page.getByPlaceholder('Enter contact email').fill(`sponsor.${Date.now()}@example.com`);
    await page.getByRole('button', { name: 'Create Delegate' }).click();
    await expect(page.getByText('Delegate created successfully')).toBeVisible();

    await page.goto(SPONSORS_ADD_PATH, { waitUntil: 'networkidle' });
    const selectControls = page.locator('[class*="select__control"]');

    await selectControls.nth(0).click();
    await page.keyboard.type(companyName);
    await page.waitForTimeout(500);
    await page.locator('.react-select__menu').getByText(companyName, { exact: false }).click();

    await selectControls.nth(1).click();
    await page.locator('.react-select__menu').getByText('Gold', { exact: true }).click();

    await page.getByRole('button', { name: 'Create Sponsor' }).click();
    await expect(page.getByText('Sponsor created successfully')).toBeVisible();
    await expect(page).toHaveURL(/\/organizer\/sponsors$/);

    await page.getByPlaceholder('Search sponsors').fill(companyName);
    await expect(page.getByText(companyName, { exact: true }).first()).toBeVisible();
  });
});
