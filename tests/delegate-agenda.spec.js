// @ts-check
const { test, expect } = require('./delegate-fixtures');

const { EVENT_SLUG, FRONTEND, BOOKING_EVENT_SLUG, BOOKING_DELEGATES, loginDelegate, openBookableDay } = require('./utils/mr_lib');

const BASE = `/delegate/${EVENT_SLUG}`;

test.describe('One2One Meet — Delegate Agenda', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/itinerary`, { waitUntil: 'networkidle' });
  });

  test('Agenda renders the event day and a time-slot grid', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Agenda' })).toBeVisible();
    await expect(page.getByText('27', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('NOV', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export Agenda' })).toBeVisible();
  });

  test('the Meeting block lists its 15-minute time slots', async ({ page }) => {
    await expect(page.getByText('15:00 - 18:00').first()).toBeVisible();
    await expect(page.getByText('15:00 - 15:15').first()).toBeVisible();
    await expect(page.getByText(/^(Available|Confirmed|Pending|Requested)/).first()).toBeVisible();
  });
});

test.describe('One2One Meet — Delegate Agenda (booking)', () => {
  test.beforeEach(async ({ browser }, testInfo) => {
    const context = await browser.newContext();
    const { page } = await loginDelegate(context, BOOKING_DELEGATES.SENDER);
    await page.goto(`${FRONTEND}/delegate/${BOOKING_EVENT_SLUG}/itinerary`, { waitUntil: 'networkidle' });
    expect(await openBookableDay(page), 'a bookable slot ("Add Meeting") — is the booking window open?').toBe(true);
    bookingPage = page;
  });
  test.afterEach(async () => { await bookingPage?.context().close(); });

  /** @type {import('@playwright/test').Page | undefined} */
  let bookingPage;

  test('an available slot offers an Add Meeting action', async () => {
    const page = /** @type {import('@playwright/test').Page} */ (bookingPage);
    await expect(page.getByText('Available').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Meeting' }).first()).toBeVisible();
  });

  test('opening Add Meeting shows the booking form with a pre-filled remarks template', async () => {
    const page = /** @type {import('@playwright/test').Page} */ (bookingPage);
    await page.getByRole('button', { name: 'Add Meeting' }).first().click();

    await expect(page.getByRole('heading', { name: 'Book a Meeting' })).toBeVisible();
    await expect(page.getByText('Meeting with')).toBeVisible();
    await expect(page.getByText('Self Note')).toBeVisible();
    await expect(page.getByText('Remarks (Add a message)')).toBeVisible();
    await expect(page.locator('textarea').first()).not.toBeEmpty();
    await expect(page.getByRole('button', { name: 'Book Meeting' })).toBeVisible();
  });
});
