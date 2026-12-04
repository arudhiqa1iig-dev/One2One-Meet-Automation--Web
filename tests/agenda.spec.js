// @ts-check
const { test, expect } = require('@playwright/test');
const { login, selectEvent, agendaDayLabel, daysFromNow } = require('./utils/organizer');

test.use({ storageState: { cookies: [], origins: [] } });

const AGENDA_PATH = '/organizer/agenda';

const AGENDA_DAY = daysFromNow(7 + Math.floor(Math.random() * 60));

async function gotoAgendaWithTimeSlots(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const slotsResponse = page.waitForResponse(
      (r) => r.url().includes('/api/organizer/getAllTimeSlots') && r.request().method() === 'POST',
      { timeout: 30000 },
    );
    await page.goto(AGENDA_PATH, { waitUntil: 'networkidle' });
    const body = await (await slotsResponse).json().catch(() => null);
    const count = body?.data?.data?.length ?? 0;
    if (count > 0) return;
    test.info().annotations.push({ type: 'app-bug', description: `getAllTimeSlots returned no time slots (attempt ${attempt}); reloading` });
  }
  throw new Error('The event has no time slots (getAllTimeSlots returned an empty list), so the Add New Agenda modal would crash.');
}

async function openAddAgendaModal(page) {
  const heading = page.getByRole('heading', { name: 'Add New Agenda' });
  let crash = null;
  page.on('pageerror', (e) => { crash = e.message; });

  for (let attempt = 1; attempt <= 3; attempt++) {
    crash = null;
    await page.getByRole('button', { name: new RegExp(`^${agendaDayLabel(AGENDA_DAY)}`) }).click();
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'View All Day Agenda' }).click();
    await page.waitForLoadState('networkidle');
    const addBtn = page.getByRole('button', { name: 'Add All Day Event' });
    await expect(addBtn).toBeVisible();
    await addBtn.click();

    const opened = await heading.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false);
    if (opened) return;

    test.info().annotations.push({
      type: 'app-bug',
      description: `Add New Agenda did not open (attempt ${attempt})${crash ? `: page crashed — ${crash}` : ''}`,
    });
    if (attempt === 3) break;
    await gotoAgendaWithTimeSlots(page);
  }
  await expect(heading, 'Add New Agenda modal did not open after 3 attempts (see app-bug annotations)').toBeVisible();
}

test.describe('One2One Meet — Agenda', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
    await gotoAgendaWithTimeSlots(page);
  });

  test('Agenda page renders the event-day list and current day grid', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Agenda' })).toBeVisible();
    await expect(page.getByText('Event Agenda', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^\d{1,2}(st|nd|rd|th) [A-Z][a-z]{2}, \d{4}/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'View All Day Agenda' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export Agenda' })).toBeVisible();
  });

  test('the Add New Agenda modal opens with Title required and defaults to All Day', async ({ page }) => {
    await openAddAgendaModal(page);

    await expect(page.getByPlaceholder('Enter agenda title')).toBeVisible();
    await expect(page.getByText('Title is required')).toBeVisible();
    await expect(page.locator('#allDay')).toBeChecked();
    await expect(page.locator('#meeting')).not.toBeChecked();
  });

  test('checking "Meeting" reveals slot-duration and venue fields', async ({ page }) => {
    await openAddAgendaModal(page);

    await page.locator('#allDay').click();
    await page.locator('#meeting').click();

    await expect(page.getByText('Slot Duration (minutes)')).toBeVisible();
    await expect(page.getByText('Gap between meeting slots (minutes)')).toBeVisible();
    await expect(page.getByPlaceholder('Enter venue detail')).toBeVisible();
  });

  test('creating a timed Meeting agenda item succeeds and appears on the day grid', async ({ page }) => {
    const title = `PW Agenda ${Date.now()}`;

    await openAddAgendaModal(page);

    await page.getByPlaceholder('Enter agenda title').fill(title);

    const hour = String(1 + (Date.now() % 22)).padStart(2, '0');
    await page.locator('input[name="startTime"]').fill(`${hour}:00`);

    await page.locator('#allDay').click();
    await page.locator('#meeting').click();
    await expect(page.getByText('overlaps with another agenda')).toBeHidden();

    await page.getByText('Select slot duration', { exact: true }).click({ force: true });
    await page.locator('.react-select__menu').getByRole('option').first().click();

    await page.getByRole('button', { name: 'Add New Agenda' }).click();

    await expect(page.getByText('Agenda created successfully')).toBeVisible();

    await page.getByRole('button', { name: /View(ing)? All Day Agenda/ }).click();
    await expect(page.getByText(title, { exact: false }).first()).toBeVisible();
  });
});
