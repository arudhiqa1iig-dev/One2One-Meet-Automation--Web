// @ts-check
const { test, expect } = require('./fixtures');
const { openComboboxByPlaceholder, pickFirstOption } = require('./utils/dropdowns');

const DELEGATES_PATH = '/organizer/delegates';
const ADD_DELEGATE_PATH = '/organizer/delegates/add';

const COUNTRIES_LABEL = 'Select Country';

test.describe('One2One Meet — Add Delegate', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(ADD_DELEGATE_PATH, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Add New Delegate' })).toBeVisible();
  });

  test('Add Delegate page renders its required fields', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Add New Delegate' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Company Information' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Participant 1(Primary)' })).toBeVisible();

    await expect(page.getByLabel('Company Name', { exact: false })).toBeVisible();
    await expect(page.getByText('Access Type *', { exact: true })).toBeVisible();
    await expect(page.getByLabel(COUNTRIES_LABEL, { exact: true })).toBeVisible();
    await expect(page.getByPlaceholder('Enter first name')).toBeVisible();
    await expect(page.getByPlaceholder('Enter last name')).toBeVisible();
    await expect(page.getByPlaceholder('Enter contact email')).toBeVisible();
  });

  test('Create Delegate stays disabled until the required fields are filled', async ({ page }) => {
    const submit = page.getByRole('button', { name: 'Create Delegate' });
    await expect(submit).toBeDisabled();

    await page.getByLabel('Company Name', { exact: false }).fill(`PW Delegate ${Date.now()}`);
    await expect(submit).toBeDisabled();

    await openComboboxByPlaceholder(page, 'Select access type');
    await pickFirstOption(page);

    const countryInput = page.getByLabel(COUNTRIES_LABEL, { exact: true });
    await countryInput.click();
    await countryInput.fill('Nepal');
    await page.locator('.react-select__menu').getByText('Nepal', { exact: true }).click();

    await page.getByPlaceholder('Enter first name').fill('Test');
    await page.getByPlaceholder('Enter last name').fill('Delegate');
    await page.getByPlaceholder('Enter contact email').fill('test.delegate@example.com');

    await expect(submit).toBeEnabled();
  });

  test('creating a delegate with all required fields succeeds', async ({ page }) => {
    const companyName = `PW Delegate ${Date.now()}`;

    await page.getByLabel('Company Name', { exact: false }).fill(companyName);

    await openComboboxByPlaceholder(page, 'Select access type');
    await pickFirstOption(page);

    const countryInput = page.getByLabel(COUNTRIES_LABEL, { exact: true });
    await countryInput.click();
    await countryInput.fill('Nepal');
    await page.locator('.react-select__menu').getByText('Nepal', { exact: true }).click();

    await page.getByPlaceholder('Enter first name').fill('Test');
    await page.getByPlaceholder('Enter last name').fill('Delegate');
    await page.getByPlaceholder('Enter contact email').fill('test.delegate@example.com');

    await page.getByRole('button', { name: 'Create Delegate' }).click();

    await expect(page.getByText('Delegate created successfully')).toBeVisible();
    await page.waitForURL(`**${DELEGATES_PATH}`);
    await expect(page).toHaveURL(new RegExp(`${DELEGATES_PATH}$`));

    await expect(page.getByText(companyName, { exact: true }).first()).toBeVisible();
  });
});
