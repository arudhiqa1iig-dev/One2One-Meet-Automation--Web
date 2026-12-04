// @ts-check
const { test, expect } = require('./delegate-fixtures');

const { EVENT_SLUG, DELEGATES } = require('./utils/mr_lib');

const BASE = `/delegate/${EVENT_SLUG}`;
const COMPANY = DELEGATES.SILVERLINE.company;

test.describe('One2One Meet — Delegate My Profile', () => {
  test.describe.configure({ mode: 'serial' });

  test('My Profile view renders company, contact, and location info', async ({ page }) => {
    await page.goto(`${BASE}/myProfile`, { waitUntil: 'networkidle' });

    await expect(page.getByText('Profile Completion')).toBeVisible();
    await expect(page.getByText(COMPANY, { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Contact' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Location' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Company' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit Profile' })).toBeVisible();
  });

  test('Edit Profile renders the Company Information tab by default', async ({ page }) => {
    await page.goto(`${BASE}/profile`, { waitUntil: 'networkidle' });

    await expect(page.getByRole('heading', { name: 'Company Information' })).toBeVisible();
    await expect(page.locator('#company_name')).toHaveValue(COMPANY);
    await expect(page.getByPlaceholder('Enter Company Address')).toBeVisible();
    await expect(page.getByPlaceholder('Enter Headquarter Address')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Update Profile' })).toBeVisible();

    await expect(page.getByRole('button', { name: 'Participant Information' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
  });

  test('clearing the required Company Name disables Update Profile and shows an inline error', async ({ page }) => {
    await page.goto(`${BASE}/profile`, { waitUntil: 'networkidle' });

    const nameInput = page.locator('#company_name');
    const updateBtn = page.getByRole('button', { name: 'Update Profile' });

    await expect(nameInput).toHaveValue(COMPANY);
    await nameInput.fill('');
    await expect(page.getByText('Company name is required')).toBeVisible();
    await expect(updateBtn).toBeDisabled();

    await nameInput.fill(COMPANY);
    await expect(page.getByText('Company name is required')).toBeHidden();
  });

  test('editing a free-text field and saving succeeds', async ({ page }) => {
    await page.goto(`${BASE}/profile`, { waitUntil: 'networkidle' });

    await expect(page.locator('#company_name')).toHaveValue(COMPANY);
    const headquarter = `PW HQ ${Date.now()}`;
    await page.getByPlaceholder('Enter Headquarter Address').fill(headquarter);

    const updateBtn = page.getByRole('button', { name: 'Update Profile' });
    await expect(updateBtn).toBeEnabled();
    await updateBtn.click();

    await expect(page.getByText('Profile updated successfully')).toBeVisible();

    await page.goto(`${BASE}/myProfile`, { waitUntil: 'networkidle' });
    await expect(page.getByText(headquarter, { exact: true })).toBeVisible();
  });

  test('Settings tab renders notification and meeting-automation toggles', async ({ page }) => {
    await page.goto(`${BASE}/profile`, { waitUntil: 'networkidle' });

    await page.getByRole('button', { name: 'Settings', exact: true }).click();

    await expect(page.getByText('Configure Automated Meeting Settings')).toBeVisible();
    await expect(page.getByText('Auto accept meeting requests')).toBeVisible();
    await expect(page.getByText('Configure Notification Settings')).toBeVisible();
    await expect(page.getByText('Enable Email Notification')).toBeVisible();
  });
});
