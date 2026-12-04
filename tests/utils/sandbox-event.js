// @ts-check
const path = require('path');
const { expect } = require('@playwright/test');
const { pickOption, pickFirstOption } = require('./dropdowns');

const BANNER = path.join(__dirname, '..', 'fixtures', 'test-banner.png');

/**
 * Creates a throwaway event and makes it the current event, so tests that change event-wide configuration
 * (e.g. table formation) never touch the real event. Events cannot be deleted, so call cancelSandboxEvent() afterwards.
 * @param {import('@playwright/test').Page} page
 * @param {string} name
 */
async function createSandboxEvent(page, name) {
  await page.goto('/organizer/events/add', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Add New Event' })).toBeVisible({ timeout: 45 * 1000 });
  await page.getByLabel('Event Name', { exact: false }).fill(name);
  await page.getByPlaceholder(/2025-12-16/).click();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next Month' }).click();
  const days = page.locator('.react-datepicker__day:not(.react-datepicker__day--outside-month):not(.react-datepicker__day--disabled)');
  await days.nth(9).click();
  await days.nth(11).click();
  const tz = page.getByLabel('Select Timezone', { exact: true });
  await tz.click();
  await tz.fill('Kathmandu');
  await pickOption(page, 'Asia/Kathmandu (UTC+05:45)');
  await page.getByLabel(/^Venue\s*\*?\s*$/).fill('PW Sandbox Venue');
  await page.getByLabel('Venue Address', { exact: false }).fill('PW Sandbox Address');
  const country = page.getByLabel('Select Venue Country', { exact: true });
  await country.click();
  await country.fill('Nepal');
  await pickOption(page, 'Nepal');
  await page.getByLabel('Select Venue City', { exact: true }).click();
  await pickFirstOption(page);
  await page.getByLabel('Event Email', { exact: false }).fill('pw.sandbox@example.com');
  await page.getByLabel('Phone number country', { exact: false }).first().selectOption({ label: 'Nepal' });
  await page.getByLabel('Event Contact Number', { exact: false }).fill('+9779801234567');
  await page.locator('input[type="file"]').first().setInputFiles(BANNER);
  await page.getByRole('button', { name: 'Add New Event' }).click();
  await expect(page.getByRole('heading', { name: 'Event created successfully' })).toBeVisible({ timeout: 45 * 1000 });
  await page.getByRole('button', { name: 'Later' }).click();
  await expect(page.getByRole('banner').getByRole('button', { name, exact: true })).toBeVisible({ timeout: 30000 });
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} name
 */
async function cancelSandboxEvent(page, name) {
  await page.goto('/organizer/events', { waitUntil: 'networkidle' });
  await page.getByRole('searchbox', { name: 'Search Event Name' }).fill(name);
  await page.waitForLoadState('networkidle');
  const row = page.getByRole('row')
    .filter({ has: page.getByRole('button', { name, exact: true }) })
    .filter({ has: page.getByRole('button', { name: 'Cancel Event' }) });
  await expect(row.or(page.getByRole('row').filter({ hasText: name }))).toHaveCount(1, { timeout: 30000 });
  if (!(await row.count())) return;
  await row.getByRole('button', { name: 'Cancel Event' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cancel Event' });
  await dialog.getByRole('textbox', { name: 'Cancellation Reason' }).fill('PW sandbox cleanup');
  await dialog.getByRole('button', { name: 'Confirm Cancellation' }).click();
  await expect(dialog).toBeHidden();
}

module.exports = { createSandboxEvent, cancelSandboxEvent };
