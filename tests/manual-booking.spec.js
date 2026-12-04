// @ts-check
const { test, expect } = require('./fixtures');
const { openComboboxByPlaceholder, pickFirstOption } = require('./utils/dropdowns');

const MANUAL_BOOKING_PATH = '/organizer/manual-booking';

test.describe('One2One Meet — Manual Booking', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(MANUAL_BOOKING_PATH, { waitUntil: 'networkidle' });
    await expect(page.getByText('Select requesting delegate', { exact: true })).toBeVisible();
  });

  test('Manual Booking page renders its required fields', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Manual Meeting Booking' })).toBeVisible();

    await expect(page.getByText('Requesting Delegate *', { exact: true })).toBeVisible();
    await expect(page.getByText('Target Delegate *', { exact: true })).toBeVisible();
    await expect(page.getByText('Meeting Slot *', { exact: true })).toBeVisible();

    await expect(page.getByRole('button', { name: 'Book Meeting' })).toBeVisible();
  });

  test('submitting without any selection shows validation errors', async ({ page }) => {
    await page.getByRole('button', { name: 'Book Meeting' }).click();

    await expect(page.getByText('Requesting delegate is required')).toBeVisible();
    await expect(page.getByText('Target delegate is required')).toBeVisible();
    await expect(page.getByText('Meeting slot is required')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${MANUAL_BOOKING_PATH}$`));
  });

  test('booking a meeting between two delegates succeeds', async ({ page }) => {
    await openComboboxByPlaceholder(page, 'Select requesting delegate');
    await pickFirstOption(page);

    const targetInput = await openComboboxByPlaceholder(page, 'Select target delegate');
    const targetCount = await page.locator('.react-select__menu').getByRole('option').count();

    let booked = false;
    for (let i = 0; i < targetCount; i++) {
      if (i > 0) await targetInput.click();
      await page.locator('.react-select__menu').getByRole('option').nth(i).click();

      await openComboboxByPlaceholder(page, 'Select time slot');
      const hasSlots = await page.locator('.react-select__menu').getByRole('option').first()
        .isVisible({ timeout: 3000 }).catch(() => false);
      if (hasSlots) {
        await pickFirstOption(page);
        booked = true;
        break;
      }
      await page.keyboard.press('Escape');
    }
    if (!booked) throw new Error('No target delegate had any meeting slot open with the requesting delegate.');

    await page.getByRole('button', { name: 'Book Meeting' }).click();

    await expect(page.getByText('Meeting booked successfully')).toBeVisible();
  });
});
