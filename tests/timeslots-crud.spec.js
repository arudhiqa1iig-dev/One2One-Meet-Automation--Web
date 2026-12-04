// @ts-check
const { test, expect } = require('@playwright/test');
const { login, selectEvent, newOrganizerSession } = require('./utils/organizer');

test.use({ storageState: { cookies: [], origins: [] } });

const LIST_PATH = '/organizer/timeslots';
const MIN = 10;
const MAX = 1440;

/**
 * Durations (minutes) these tests may create. None of them are real durations used by the event, and cleanup only
 * ever deletes these exact values, so the event's real time slots (used by agendas and meetings) are never touched.
 */
const TEST_DURATIONS = { crud: 47, keep: 53, agenda: 41, min: MIN, max: MAX, decimalStored: 125, raceSame: 77, raceDiffA: 83, raceDiffB: 89, raceDelete: 97, count: 101 };

const MSG = {
  created: /Time ?slot (created|added) successfully/i,
  deleted: 'Time slot deleted successfully',
  required: 'Duration is required',
  tooSmall: `Duration must be greater than or equal to ${MIN}`,
  duplicate: 'Time Slot with this same duration already exists.',
};

function hhmm(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

async function gotoList(page) {
  const listed = page.waitForResponse((r) => r.url().includes('getAllTimeSlots'), { timeout: 45 * 1000 }).catch(() => null);
  await page.goto(LIST_PATH, { waitUntil: 'networkidle' });
  await listed;
  await expect(page.getByRole('heading', { name: 'All Timeslot', level: 1 })).toBeVisible({ timeout: 45 * 1000 });
  await expect(page.locator('tbody tr').first()).toBeVisible();
}

function rowFor(page, minutes) {
  return page.locator('tbody tr').filter({ has: page.getByRole('cell', { name: hhmm(minutes), exact: true }) });
}

async function totalCount(page) {
  return parseInt(await page.getByText(/^\d+ total number of Timeslot$/).innerText(), 10);
}

function durationInput(page) {
  return page.getByRole('spinbutton', { name: 'Duration (minutes)' });
}

function addButton(page) {
  return page.getByRole('main').getByRole('button', { name: 'Add New Timeslot' });
}

async function openAddForm(page) {
  await page.getByRole('button', { name: 'Add New Timeslot' }).click();
  await expect(page.getByRole('heading', { name: 'Add New Timeslot', level: 1 })).toBeVisible();
  await expect(durationInput(page)).toBeVisible();
}

async function createTimeslot(page, minutes) {
  await gotoList(page);
  await openAddForm(page);
  await durationInput(page).fill(String(minutes));
  await addButton(page).click();
  await page.waitForURL(`**${LIST_PATH}`, { timeout: 30000 });
}

function deleteDialog(page) {
  return page.getByRole('dialog').filter({ hasText: 'Delete Time Slot' });
}

async function deleteRow(page, row) {
  await row.getByRole('button', { name: 'Delete' }).click();
  await deleteDialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(deleteDialog(page)).toBeHidden();
}

async function removeTestTimeslots(page) {
  for (const minutes of new Set(Object.values(TEST_DURATIONS))) {
    await gotoList(page);
    for (let guard = 0; guard < 5 && (await rowFor(page, minutes).count()); guard++) {
      await deleteRow(page, rowFor(page, minutes).first());
      await gotoList(page);
    }
  }
}

test.describe('One2One Meet — Timeslots (CRUD, validation, concurrency)', () => {
  test.describe.configure({ timeout: 240 * 1000 });

  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
    await gotoList(page);
  });

  test.describe('Read & UI', () => {
    test('list shows the count, columns and View/Delete actions, durations formatted as HH:MM', async ({ page }) => {
      await expect(page.getByText(/^\d+ total number of Timeslot$/)).toBeVisible();
      for (const header of ['S No.', 'Duration', 'Actions']) {
        await expect(page.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
      }
      const first = page.locator('tbody tr').first();
      await expect(first.getByRole('button', { name: 'View' })).toBeVisible();
      await expect(first.getByRole('button', { name: 'Delete' })).toBeVisible();
      for (const cell of await page.locator('tbody tr td:nth-child(2)').allInnerTexts()) {
        expect(cell.trim()).toMatch(/^\d{2}:\d{2}$/);
      }
    });

    test('View shows the duration in minutes', async ({ page }) => {
      const firstDuration = (await page.locator('tbody tr td:nth-child(2)').first().innerText()).trim();
      const [h, m] = firstDuration.split(':').map(Number);
      await page.locator('tbody tr').first().getByRole('button', { name: 'View' }).click();

      await expect(page.getByRole('heading', { name: 'Time Slot Information' })).toBeVisible();
      await expect(page.getByText(`Duration: ${firstDuration}`)).toBeVisible();
      await expect(page.getByText(`${h * 60 + m} minutes`)).toBeVisible();
    });

    test('KNOWN BUG: the timeslot detail page is headed "Add New Timeslot"', async ({ page }) => {
      await page.locator('tbody tr').first().getByRole('button', { name: 'View' }).click();
      await expect(page.getByRole('heading', { name: 'Time Slot Information' })).toBeVisible();

      await expect(page.getByRole('heading', { name: 'Add New Timeslot', level: 1 })).toBeVisible();
    });

    test('Add form defaults to 60 minutes with a 10–1440 range', async ({ page }) => {
      await openAddForm(page);
      await expect(durationInput(page)).toHaveValue('60');
      await expect(durationInput(page)).toHaveAttribute('min', String(MIN));
      await expect(durationInput(page)).toHaveAttribute('max', String(MAX));
    });

    test('Cancel on the Add form returns to the list without creating anything', async ({ page }) => {
      await openAddForm(page);
      await durationInput(page).fill(String(TEST_DURATIONS.count));

      await page.getByRole('button', { name: 'Cancel' }).click();

      await gotoList(page);
      await expect(rowFor(page, TEST_DURATIONS.count)).toHaveCount(0);
    });
  });

  test.describe('Negative & boundary', () => {
    test.beforeEach(async ({ page }) => {
      await openAddForm(page);
    });

    test('an empty duration is required and Add is disabled', async ({ page }) => {
      await durationInput(page).fill('');
      await expect(page.getByText(MSG.required)).toBeVisible();
      await expect(addButton(page)).toBeDisabled();
    });

    for (const value of ['0', '-5', String(MIN - 1)]) {
      test(`a duration of ${value} is below the minimum and Add is disabled`, async ({ page }) => {
        await durationInput(page).fill(value);
        await expect(page.getByText(MSG.tooSmall)).toBeVisible();
        await expect(addButton(page)).toBeDisabled();
      });
    }

    test(`a duration of ${MAX + 1} is above the maximum and Add is disabled`, async ({ page }) => {
      await durationInput(page).fill(String(MAX + 1));
      await expect(addButton(page)).toBeDisabled();
      expect(await durationInput(page).evaluate((el) => /** @type {HTMLInputElement} */ (el).validity.valid)).toBe(false);
    });

    test('a duplicate of an existing duration (60) is rejected', async ({ page }) => {
      await durationInput(page).fill('60');
      await addButton(page).click();

      await expect(page.getByText(MSG.duplicate)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${LIST_PATH}/add$`));
    });
  });

  test.describe('CRUD lifecycle & data integrity', () => {
    test.describe.configure({ mode: 'default' });

    test.afterEach(async ({ page }) => {
      await removeTestTimeslots(page);
    });

    test('create → read (list + detail) → delete, persisted across reloads, with the count kept in step', async ({ page }) => {
      const minutes = TEST_DURATIONS.crud;
      const before = await totalCount(page);

      await createTimeslot(page, minutes);

      await gotoList(page);
      await expect(rowFor(page, minutes)).toHaveCount(1);
      expect(await totalCount(page)).toBe(before + 1);
      await rowFor(page, minutes).getByRole('button', { name: 'View' }).click();
      await expect(page.getByText(`${minutes} minutes`)).toBeVisible();

      await gotoList(page);
      await rowFor(page, minutes).getByRole('button', { name: 'Delete' }).click();
      await expect(deleteDialog(page)).toContainText('This action cannot be undone.');
      await deleteDialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.getByText(MSG.deleted)).toBeVisible();

      await gotoList(page);
      await expect(rowFor(page, minutes)).toHaveCount(0);
      expect(await totalCount(page)).toBe(before);
    });

    test('cancelling the delete confirmation keeps the timeslot', async ({ page }) => {
      const minutes = TEST_DURATIONS.keep;
      await createTimeslot(page, minutes);
      await gotoList(page);

      await rowFor(page, minutes).getByRole('button', { name: 'Delete' }).click();
      await deleteDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();

      await gotoList(page);
      await expect(rowFor(page, minutes)).toHaveCount(1);
    });

    for (const [label, minutes] of [['minimum', TEST_DURATIONS.min], ['maximum', TEST_DURATIONS.max]]) {
      test(`the ${label} duration (${minutes} minutes) is accepted and shown as ${hhmm(minutes)}`, async ({ page }) => {
        await createTimeslot(page, minutes);

        await gotoList(page);
        await expect(rowFor(page, minutes)).toHaveCount(1);
      });
    }

    test('creating the same new duration twice is rejected and leaves one record', async ({ page }) => {
      const minutes = TEST_DURATIONS.crud;
      await createTimeslot(page, minutes);

      await openAddForm(page);
      await durationInput(page).fill(String(minutes));
      await addButton(page).click();

      await expect(page.getByText(MSG.duplicate)).toBeVisible();
      await gotoList(page);
      await expect(rowFor(page, minutes)).toHaveCount(1);
    });

    test('KNOWN BUG: a decimal duration of 12.5 is saved as 125 minutes (02:05) instead of being rejected', async ({ page }) => {
      await openAddForm(page);
      await durationInput(page).fill('12.5');
      await addButton(page).click();
      await page.waitForURL(`**${LIST_PATH}`, { timeout: 30000 });

      await gotoList(page);
      await expect(rowFor(page, TEST_DURATIONS.decimalStored)).toHaveCount(1);
    });

    test('a new duration becomes an end-time preset in the Agenda form', async ({ page }) => {
      const minutes = TEST_DURATIONS.agenda;
      await createTimeslot(page, minutes);

      await page.goto('/organizer/agenda', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /^1st May, 2027/ }).click();
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: 'View All Day Agenda' }).click();
      await page.getByRole('button', { name: 'Add All Day Event' }).click();
      const dialog = page.getByRole('dialog', { name: 'Add New Agenda' });
      await dialog.locator('#allDay').click();
      await page.locator('input[name="startTime"]').fill('10:00');

      await expect(dialog.getByRole('button', { name: `10:${minutes} AM`, exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
    });

    test.describe('concurrent organizers (separate browser contexts)', () => {
      /** @type {{ context: import('@playwright/test').BrowserContext, page: import('@playwright/test').Page }[]} */
      let sessions = [];

      test.beforeEach(async ({ browser }) => {
        sessions = await Promise.all([newOrganizerSession(browser), newOrganizerSession(browser)]);
      });

      test.afterEach(async () => {
        await Promise.all(sessions.map((s) => s.context.close()));
      });

      test('two organizers adding the same new duration at the same time must produce exactly one timeslot', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const minutes = TEST_DURATIONS.raceSame;

        await Promise.all([a, b].map(async (p) => {
          await gotoList(p);
          await openAddForm(p);
          await durationInput(p).fill(String(minutes));
        }));
        await Promise.all([addButton(a).click(), addButton(b).click()]);
        await Promise.all([a, b].map((p) => p.waitForLoadState('networkidle')));

        await gotoList(page);
        await expect(rowFor(page, minutes)).toHaveCount(1);
      });

      test('two organizers adding different durations at the same time both persist', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const before = await totalCount(page);

        await Promise.all([createTimeslot(a, TEST_DURATIONS.raceDiffA), createTimeslot(b, TEST_DURATIONS.raceDiffB)]);

        await gotoList(page);
        await expect(rowFor(page, TEST_DURATIONS.raceDiffA)).toHaveCount(1);
        await expect(rowFor(page, TEST_DURATIONS.raceDiffB)).toHaveCount(1);
        expect(await totalCount(page)).toBe(before + 2);
      });

      test('two organizers deleting the same timeslot at the same time end with it gone and the real ones intact', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const minutes = TEST_DURATIONS.raceDelete;
        await createTimeslot(page, minutes);
        await gotoList(page);
        const before = await totalCount(page);

        await Promise.all([a, b].map(async (p) => {
          await gotoList(p);
          await rowFor(p, minutes).getByRole('button', { name: 'Delete' }).click();
        }));
        await Promise.all([a, b].map((p) => deleteDialog(p).getByRole('button', { name: 'Delete', exact: true }).click()));
        await Promise.all([a, b].map((p) => expect(deleteDialog(p)).toBeHidden({ timeout: 30000 })));

        await gotoList(page);
        await expect(rowFor(page, minutes)).toHaveCount(0);
        expect(await totalCount(page)).toBe(before - 1);
      });
    });
  });
});
