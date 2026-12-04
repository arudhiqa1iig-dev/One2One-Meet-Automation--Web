// @ts-check
const { test, expect } = require('./delegate-fixtures');

const { EVENT_SLUG } = require('./utils/mr_lib');

const FEEDBACKS_PATH = `/delegate/${EVENT_SLUG}/feedbacks`;

test.describe('One2One Meet — Delegate Feedback', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(FEEDBACKS_PATH, { waitUntil: 'networkidle' });
  });

  test('Feedback page renders the list and Submit Feedback control', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Feedback' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit Feedback' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Subject' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Status' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Created At' })).toBeVisible();
  });

  test('Submit Feedback stays disabled until Feedback Type, Subject, and Comment are filled', async ({ page }) => {
    await page.getByRole('button', { name: 'Submit Feedback' }).click();
    const dialog = page.locator('[role="dialog"]').last();
    const submitBtn = dialog.getByRole('button', { name: 'Submit' });

    await expect(submitBtn).toBeDisabled();

    await dialog.getByPlaceholder('Enter feedback subject').fill('PW feedback subject only');
    await expect(submitBtn).toBeDisabled();

    await dialog.getByText('Select Feedback Type', { exact: true }).click({ force: true });
    await page.locator('.react-select__menu').getByRole('option').first().click();
    await expect(submitBtn).toBeDisabled();

    await dialog.locator('textarea').fill('PW feedback comment');
    await expect(submitBtn).toBeEnabled();
  });

  test('submitting a complete feedback form succeeds and appears in the list', async ({ page }) => {
    const subject = `PW Feedback ${Date.now()}`;

    await page.getByRole('button', { name: 'Submit Feedback' }).click();
    const dialog = page.locator('[role="dialog"]').last();

    await dialog.getByPlaceholder('Enter feedback subject').fill(subject);
    await dialog.getByText('Select Feedback Type', { exact: true }).click({ force: true });
    await page.locator('.react-select__menu').getByRole('option').first().click();
    await dialog.locator('textarea').fill('PW automated feedback comment.');

    await dialog.getByRole('button', { name: 'Submit' }).click();

    await expect(page.getByText(subject, { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Pending').first()).toBeVisible();
  });
});
