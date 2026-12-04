// @ts-check
const { test, expect } = require('@playwright/test');

const LOGIN_PATH = '/auth/login';
const DASHBOARD_PATH = '/organizer/dashboard';

const { USERNAME, PASSWORD, ORG_NAME } = require('./utils/organizer');

async function submitLogin(page, username, password) {
  if (username) await page.getByLabel('Username').fill(username);
  if (password) await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Login' }).click();
}

test.describe('One2One Meet — login', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto(LOGIN_PATH);
  });

  test('login page renders all of its controls', async ({ page }) => {
    await expect(page).toHaveURL(new RegExp(`${LOGIN_PATH}$`));
    await expect(page).toHaveTitle(/One2One Meet/i);

    await expect(page.getByText('CONNECT. SCHEDULE. GROW')).toBeVisible();
    await expect(page.getByLabel('Username')).toBeVisible();
    await expect(page.getByLabel('Password')).toBeVisible();

    await expect(page.getByLabel('Password')).toHaveAttribute('type', 'password');

    await expect(page.getByText('Remember me')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Forgot Password?' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Login' })).toBeEnabled();
  });

  test('submitting an empty form shows required-field errors and does not navigate', async ({ page }) => {
    await page.getByRole('button', { name: 'Login' }).click();

    await expect(page.getByText('Username is required')).toBeVisible();
    await expect(page.getByText('Password is required')).toBeVisible();

    await expect(page).toHaveURL(new RegExp(`${LOGIN_PATH}$`));
  });

  test('wrong password is rejected and keeps the user on the login page', async ({ page }) => {
    await submitLogin(page, USERNAME, 'definitely-not-the-password');

    await expect(page.getByText('Invalid credentials')).toBeVisible();

    await expect(page).toHaveURL(new RegExp(`${LOGIN_PATH}$`));
    await expect(page.getByRole('button', { name: 'Login' })).toBeVisible();
  });

  test('valid password with an unknown username is rejected', async ({ page }) => {
    await submitLogin(page, `${USERNAME}-does-not-exist`, PASSWORD);

    await expect(page.getByText('User not found.')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${LOGIN_PATH}$`));
    await expect(page.getByRole('button', { name: 'Login' })).toBeVisible();
  });

  test('valid credentials land on the organizer dashboard', async ({ page }) => {
    await submitLogin(page, USERNAME, PASSWORD);

    await expect(page.getByText('Login successful!')).toBeVisible();

    await page.waitForURL(`**${DASHBOARD_PATH}`);
    await expect(page).toHaveURL(new RegExp(`${DASHBOARD_PATH}$`));

    await expect(page.getByText(ORG_NAME).first()).toBeVisible();
    await expect(page.getByText('Organizer').first()).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Current Event' })).toBeVisible();
    await expect(page.getByText('Registered Delegates')).toBeVisible();

    await expect(page.getByRole('link', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Events', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Delegates' })).toBeVisible();

    await expect(page.getByRole('button', { name: 'Login' })).toBeHidden();
  });

  test('session survives a page reload', async ({ page }) => {
    await submitLogin(page, USERNAME, PASSWORD);
    await page.waitForURL(`**${DASHBOARD_PATH}`);

    await page.reload();

    await expect(page).toHaveURL(new RegExp(`${DASHBOARD_PATH}$`));
    await expect(page.getByRole('heading', { name: 'Current Event' })).toBeVisible();
  });

  test('an authenticated user can navigate to Delegates', async ({ page }) => {
    await submitLogin(page, USERNAME, PASSWORD);
    await page.waitForURL(`**${DASHBOARD_PATH}`);

    await page.getByRole('link', { name: 'Delegates' }).click();

    await expect(page).toHaveURL(/\/organizer\/delegates$/);
  });
});
