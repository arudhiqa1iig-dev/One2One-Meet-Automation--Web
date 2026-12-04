// @ts-check
const { test, expect } = require('./fixtures');
const path = require('path');
const { pickOption, pickFirstOption } = require('./utils/dropdowns');

const ADD_EVENT_PATH = '/organizer/events/add';
const BANNER_FIXTURE = path.join(__dirname, 'fixtures', 'test-banner.png');

const VENUE_LABEL = /^Venue\s*\*?\s*$/;

const TIMEZONE_LABEL = 'Select Timezone';
const VENUE_COUNTRY_LABEL = 'Select Venue Country';
const VENUE_CITY_LABEL = 'Select Venue City';

async function pickDay(page, monthName, day) {
  await page
    .getByRole('gridcell', { name: new RegExp(`Choose .*${monthName} ${day}(st|nd|rd|th), \\d{4}`) })
    .click();
}

async function navigateToMonth(page, monthsFromNow) {
  const target = new Date();
  target.setDate(1);
  target.setMonth(target.getMonth() + monthsFromNow);
  const monthYearLabel = target.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  const heading = page.locator('.react-datepicker__current-month');
  for (let i = 0; i < 24; i++) {
    if ((await heading.innerText()) === monthYearLabel) return;
    await page.getByRole('button', { name: 'Next Month' }).click();
  }
  throw new Error(`Datepicker never reached ${monthYearLabel} after 24 "Next Month" clicks.`);
}

test.describe('One2One Meet — Add Event', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(ADD_EVENT_PATH, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Add New Event' })).toBeVisible();
  });

  test('Add Event page renders its required fields', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Add New Event' })).toBeVisible();

    await expect(page.getByLabel('Event Name', { exact: false })).toBeVisible();
    await expect(page.getByPlaceholder(/2025-12-16/)).toBeVisible();
    await expect(page.getByLabel(TIMEZONE_LABEL, { exact: true })).toBeVisible();
    await expect(page.getByLabel(VENUE_LABEL)).toBeVisible();
    await expect(page.getByLabel('Venue Address', { exact: false })).toBeVisible();
    await expect(page.getByLabel(VENUE_COUNTRY_LABEL, { exact: true })).toBeVisible();
    await expect(page.getByLabel('Event Email', { exact: false })).toBeVisible();

    await expect(page.getByRole('button', { name: 'Add New Event' })).toBeEnabled();
  });

  test('submitting an empty form shows required-field errors and does not navigate', async ({ page }) => {
    await page.getByRole('button', { name: 'Add New Event' }).click();

    await expect(page.getByText('Event name is required', { exact: true })).toBeVisible();
    await expect(page.getByText('Event start date is required', { exact: true })).toBeVisible();
    await expect(page.getByText('Venue is required', { exact: true })).toBeVisible();
    await expect(page.getByText('Venue address is required', { exact: true })).toBeVisible();
    await expect(page.getByText('Venue country is required', { exact: true })).toBeVisible();
    await expect(page.getByText('Venue city is required', { exact: true })).toBeVisible();
    await expect(page.getByText('Event email is required', { exact: true })).toBeVisible();

    await expect(page).toHaveURL(new RegExp(`${ADD_EVENT_PATH}$`));
  });

  test('creating an event with all required fields succeeds', async ({ page }) => {
    const eventName = `PW Test Event ${Date.now()}`;

    await page.getByLabel('Event Name', { exact: false }).fill(eventName);

    await page.getByPlaceholder(/2025-12-16/).click();
    await navigateToMonth(page, 2);
    const target = new Date();
    target.setDate(1);
    target.setMonth(target.getMonth() + 2);
    const monthName = target.toLocaleString('en-US', { month: 'long' });
    await pickDay(page, monthName, 15);
    await pickDay(page, monthName, 20);

    const timezoneInput = page.getByLabel(TIMEZONE_LABEL, { exact: true });
    await timezoneInput.click();
    await timezoneInput.fill('Kathmandu');
    await pickOption(page, 'Asia/Kathmandu (UTC+05:45)');

    await page.getByLabel(VENUE_LABEL).fill('Test Convention Center');
    await page.getByLabel('Venue Address', { exact: false }).fill('123 Test Street');

    const countryInput = page.getByLabel(VENUE_COUNTRY_LABEL, { exact: true });
    await countryInput.click();
    await countryInput.fill('Nepal');
    await pickOption(page, 'Nepal');

    await page.getByLabel(VENUE_CITY_LABEL, { exact: true }).click();
    await pickFirstOption(page);

    await page.getByLabel('Event Email', { exact: false }).fill('pwtest@example.com');

    await page.getByLabel('Phone number country', { exact: false }).selectOption({ label: 'Nepal' });
    await page.getByLabel('Event Contact Number', { exact: false }).fill('9801234567');

    await page.locator('input[type="file"]').first().setInputFiles(BANNER_FIXTURE);

    await page.getByRole('button', { name: 'Add New Event' }).click();

    await expect(page.getByRole('heading', { name: 'Event created successfully' })).toBeVisible();

    await page.getByRole('button', { name: 'Later' }).click();

    await expect(page.getByRole('banner').getByRole('button', { name: eventName })).toBeVisible();
  });
});
