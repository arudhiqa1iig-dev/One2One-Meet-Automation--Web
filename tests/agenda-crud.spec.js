// @ts-check
const { test, expect } = require('@playwright/test');
const { login, selectEvent, newOrganizerSession, uniqueSuffix } = require('./utils/organizer');

test.use({ storageState: { cookies: [], origins: [] } });

const AGENDA_PATH = '/organizer/agenda';
/** Last day of the event: far from today's live sessions. Only plain (non-meeting) agendas are created, so no meeting slots are generated. */
const DAY = '1st May, 2027';
const TITLE_PREFIX = 'PW AgendaCrud';

const MSG = {
  created: 'Agenda created successfully',
  updated: 'Agenda updated successfully',
  deleted: 'Agenda deleted successfully',
  titleRequired: 'Title is required',
  overlapNoMeeting: 'The start time overlaps with another agenda so it cannot be a meeting agenda.',
};

function uniqueTitle(label) {
  return `${TITLE_PREFIX} ${label} ${uniqueSuffix()}`;
}

/** Each test gets its own start hour so cards never share a cell. */
const HOURS = { crud: 1, cancel: 2, html: 3, long: 4, desc: 5, deleteModal: 6, keep: 7, overlap: 8, raceDiffA: 9, raceDiffB: 10, raceEdit: 11, raceDelete: 12, stale: 13, count: 14 };
const hh = (h) => `${String(h).padStart(2, '0')}:00`;

async function gotoDay(page) {
  await page.goto(AGENDA_PATH, { waitUntil: 'networkidle' });
  const dayButton = page.getByRole('button', { name: new RegExp(`^${DAY}`) });
  await expect(dayButton).toBeVisible({ timeout: 45 * 1000 });
  const loaded = page.waitForResponse((r) => /agenda/i.test(r.url()), { timeout: 20000 }).catch(() => null);
  await dayButton.click();
  await loaded;
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: DAY, level: 2 })).toBeVisible();
}

function card(page, title) {
  return page.getByText(title, { exact: true });
}

async function scheduledCount(page) {
  return parseInt(await page.getByText(/^\d+ agendas? scheduled$/).innerText(), 10);
}

async function openAddModal(page) {
  await page.getByRole('button', { name: 'View All Day Agenda' }).click();
  await page.getByRole('button', { name: 'Add All Day Event' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add New Agenda' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Fills a timed (not all-day, not meeting) agenda. `end` is the label of an end-time preset such as "1:30 AM". */
async function fillTimed(dialog, { title, start, end, description, venue }) {
  const page = dialog.page();
  await dialog.getByPlaceholder('Enter agenda title').fill(title);
  if (await dialog.locator('#allDay').isChecked()) await dialog.locator('#allDay').click();
  await page.locator('input[name="startTime"]').fill(start);
  if (end) await dialog.getByRole('button', { name: end, exact: true }).click();
  if (description !== undefined) await dialog.getByRole('textbox', { name: 'Enter detailed function or description' }).fill(description);
  if (venue !== undefined) await dialog.getByRole('textbox', { name: 'Enter venue detail' }).fill(venue);
}

async function createAgenda(page, fields) {
  await gotoDay(page);
  const dialog = await openAddModal(page);
  await fillTimed(dialog, fields);
  await dialog.getByRole('button', { name: 'Add New Agenda' }).click();
  await expect(page.getByText(MSG.created)).toBeVisible({ timeout: 30000 });
  await expect(dialog).toBeHidden();
}

async function openDetails(page, title) {
  await card(page, title).click();
  await expect(page.getByRole('heading', { name: title, level: 3 })).toBeVisible();
}

async function openEdit(page, title) {
  await gotoDay(page);
  await openDetails(page, title);
  await page.getByRole('button', { name: 'Edit Agenda' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Agenda' });
  await expect(dialog.getByPlaceholder('Enter agenda title')).toHaveValue(title);
  return dialog;
}

function deleteDialog(page) {
  return page.getByRole('dialog', { name: 'Delete Agenda' });
}

async function deleteAgenda(page, title) {
  await openDetails(page, title);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await deleteDialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(deleteDialog(page)).toBeHidden();
}

async function removeTestAgendas(page) {
  await gotoDay(page);
  const cards = page.getByText(new RegExp(`^${TITLE_PREFIX} `));
  for (let guard = 0; guard < 30 && (await cards.count()); guard++) {
    const title = (await cards.first().innerText()).trim();
    await deleteAgenda(page, title);
    await gotoDay(page);
  }
}

test.describe('One2One Meet — Agenda (CRUD, validation, concurrency)', () => {
  test.describe.configure({ timeout: 240 * 1000 });

  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
  });

  test.describe('Read & UI', () => {
    test('the day list groups pre-event, event and post-event days and the selected day shows its header', async ({ page }) => {
      await gotoDay(page);
      for (const group of ['Pre-Event Agenda', 'Event Agenda', 'Post-Event Agenda']) {
        await expect(page.getByText(group, { exact: true })).toBeVisible();
      }
      await expect(page.getByText(/^\d+ agendas? scheduled$/)).toBeVisible();
      await expect(page.getByText('Timezone: Asia/Kathmandu')).toBeVisible();
      for (const button of ['View All Day Agenda', 'Agenda Notes', 'Export Agenda']) {
        await expect(page.getByRole('button', { name: button })).toBeVisible();
      }
    });

    test('the Add modal defaults to All Day with the date pre-filled and Add disabled', async ({ page }) => {
      await gotoDay(page);
      const dialog = await openAddModal(page);

      await expect(dialog.getByText(MSG.titleRequired)).toBeVisible();
      await expect(dialog.locator('#allDay')).toBeChecked();
      await expect(dialog.getByRole('checkbox', { name: 'Meeting' })).toBeDisabled();
      await expect(dialog.getByRole('textbox').nth(1)).toHaveValue(DAY);
      await expect(dialog.getByRole('button', { name: 'Add New Agenda' })).toBeDisabled();
    });

    test('turning All Day off enables the end-time presets', async ({ page }) => {
      await gotoDay(page);
      const dialog = await openAddModal(page);
      await expect(dialog.getByRole('button', { name: 'Custom' })).toBeDisabled();

      await dialog.locator('#allDay').click();
      await page.locator('input[name="startTime"]').fill('10:00');

      await expect(dialog.getByRole('button', { name: '10:15 AM' })).toBeEnabled();
      await expect(dialog.getByRole('button', { name: 'Custom' })).toBeEnabled();
    });
  });

  test.describe('Negative & boundary', () => {
    test.beforeEach(async ({ page }) => {
      await gotoDay(page);
    });

    test('a whitespace-only title keeps Add disabled', async ({ page }) => {
      const dialog = await openAddModal(page);
      await dialog.getByPlaceholder('Enter agenda title').fill('    ');

      await expect(dialog.getByText(MSG.titleRequired)).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Add New Agenda' })).toBeDisabled();
    });

    for (const [label, close] of [
      ['Cancel button', (dialog) => dialog.getByRole('button', { name: 'Cancel' }).click()],
      ['Close (X) button', (dialog) => dialog.getByRole('button', { name: 'Close' }).click()],
      ['Escape key', (dialog) => dialog.page().keyboard.press('Escape')],
    ]) {
      test(`dismissing a filled Add modal with the ${label} saves nothing`, async ({ page }) => {
        const title = uniqueTitle('dismiss');
        const dialog = await openAddModal(page);
        await fillTimed(dialog, { title, start: hh(HOURS.cancel) });

        await close(dialog);

        await expect(dialog).toBeHidden();
        await gotoDay(page);
        await expect(card(page, title)).toHaveCount(0);
      });
    }
  });

  test.describe('CRUD lifecycle & data integrity', () => {
    test.describe.configure({ mode: 'default' });

    test.afterEach(async ({ page }) => {
      await removeTestAgendas(page);
    });

    test('create → read → update → delete, persisted across reloads, with the day count kept in step', async ({ page }) => {
      const title = uniqueTitle('crud');
      const renamed = uniqueTitle('crud-renamed');
      await gotoDay(page);
      const before = await scheduledCount(page);

      await createAgenda(page, { title, start: hh(HOURS.crud), end: '1:30 AM', description: 'First description', venue: 'PW Hall A' });

      await gotoDay(page);
      expect(await scheduledCount(page)).toBe(before + 1);
      await expect(page.getByRole('button', { name: new RegExp(`^${DAY}\\s*${before + 1} agendas?`) })).toBeVisible();
      await expect(card(page, title)).toBeVisible();
      await openDetails(page, title);
      await expect(page.getByText('01:00 - 01:30', { exact: true }).first()).toBeVisible();
      await expect(page.getByText('First description')).toBeVisible();
      await expect(page.getByText('PW Hall A')).toBeVisible();

      const dialog = await openEdit(page, title);
      await expect(page.locator('input[name="startTime"]')).toHaveValue(hh(HOURS.crud));
      await dialog.getByPlaceholder('Enter agenda title').fill(renamed);
      await dialog.getByRole('textbox', { name: 'Enter detailed function or description' }).fill('Second description');
      await dialog.getByRole('textbox', { name: 'Enter venue detail' }).fill('PW Hall B');
      await dialog.getByRole('button', { name: 'Update' }).click();
      await expect(page.getByText(MSG.updated)).toBeVisible({ timeout: 30000 });

      await gotoDay(page);
      await expect(card(page, title)).toHaveCount(0);
      await openDetails(page, renamed);
      await expect(page.getByText('Second description')).toBeVisible();
      await expect(page.getByText('PW Hall B')).toBeVisible();
      expect(await scheduledCount(page)).toBe(before + 1);

      await gotoDay(page);
      await openDetails(page, renamed);
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(deleteDialog(page)).toContainText(`This will permanently delete "${renamed}"`);
      await deleteDialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.getByText(MSG.deleted)).toBeVisible();

      await gotoDay(page);
      await expect(card(page, renamed)).toHaveCount(0);
      expect(await scheduledCount(page)).toBe(before);
    });

    test('Delete inside the Edit modal also removes the agenda', async ({ page }) => {
      const title = uniqueTitle('delete-modal');
      await createAgenda(page, { title, start: hh(HOURS.deleteModal) });

      const dialog = await openEdit(page, title);
      await dialog.getByRole('button', { name: 'Delete' }).click();
      await deleteDialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.getByText(MSG.deleted)).toBeVisible();

      await gotoDay(page);
      await expect(card(page, title)).toHaveCount(0);
    });

    test('cancelling the delete confirmation keeps the agenda', async ({ page }) => {
      const title = uniqueTitle('keep');
      await createAgenda(page, { title, start: hh(HOURS.keep) });
      await gotoDay(page);

      await openDetails(page, title);
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await deleteDialog(page).getByRole('button', { name: 'Cancel' }).click();

      await gotoDay(page);
      await expect(card(page, title)).toHaveCount(1);
    });

    test('Cancel in the Edit modal discards changes', async ({ page }) => {
      const title = uniqueTitle('edit-cancel');
      await createAgenda(page, { title, start: hh(HOURS.cancel), description: 'original' });

      const dialog = await openEdit(page, title);
      await dialog.getByPlaceholder('Enter agenda title').fill(`${title} never saved`);
      await dialog.getByRole('button', { name: 'Cancel' }).click();

      await gotoDay(page);
      await expect(card(page, title)).toHaveCount(1);
      await expect(card(page, `${title} never saved`)).toHaveCount(0);
    });

    test('editing to an empty title is blocked and the original title is kept', async ({ page }) => {
      const title = uniqueTitle('edit-empty');
      await createAgenda(page, { title, start: hh(HOURS.desc) });

      const dialog = await openEdit(page, title);
      await dialog.getByPlaceholder('Enter agenda title').fill('');
      await expect(dialog.getByText(MSG.titleRequired)).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Update' })).toBeDisabled();
      await dialog.getByRole('button', { name: 'Cancel' }).click();

      await gotoDay(page);
      await expect(card(page, title)).toHaveCount(1);
    });

    test('two plain agendas may overlap, but the overlapping one cannot be a meeting', async ({ page }) => {
      const first = uniqueTitle('overlap-a');
      const second = uniqueTitle('overlap-b');
      await createAgenda(page, { title: first, start: hh(HOURS.overlap) });

      await gotoDay(page);
      const dialog = await openAddModal(page);
      await fillTimed(dialog, { title: second, start: hh(HOURS.overlap) });
      await expect(dialog.getByText(MSG.overlapNoMeeting)).toBeVisible();
      await dialog.getByRole('button', { name: 'Add New Agenda' }).click();
      await expect(page.getByText(MSG.created)).toBeVisible({ timeout: 30000 });

      await gotoDay(page);
      await expect(card(page, first)).toHaveCount(1);
      await expect(card(page, second)).toHaveCount(1);
    });

    test('HTML in the title and description is shown as plain text', async ({ page }) => {
      const title = `${uniqueTitle('html')} <b>x</b>`;
      await createAgenda(page, { title, start: hh(HOURS.html), description: '<i>desc</i> & "q"' });

      await gotoDay(page);
      await openDetails(page, title);
      await expect(page.getByText('<i>desc</i> & "q"')).toBeVisible();
      await expect(page.locator('main b, main i').filter({ hasText: /^(x|desc)$/ })).toHaveCount(0);
    });

    test('a long (300-character) title is either saved in full or rejected cleanly, never truncated silently', async ({ page }) => {
      const prefix = uniqueTitle('long');
      const title = prefix.padEnd(300, 'L');
      await gotoDay(page);
      const dialog = await openAddModal(page);
      await fillTimed(dialog, { title, start: hh(HOURS.long) });
      await dialog.getByRole('button', { name: 'Add New Agenda' }).click();

      const outcome = await Promise.race([
        page.getByText(MSG.created).waitFor({ timeout: 30000 }).then(() => 'created'),
        page.getByText(/SQLSTATE|too long|must not be greater|Network error/i).first().waitFor({ timeout: 30000 }).then(() => 'rejected'),
      ]);
      test.info().annotations.push({ type: 'outcome', description: `300-character agenda title: ${outcome}` });
      await gotoDay(page);
      if (outcome === 'created') {
        await openDetails(page, title);
      } else {
        await expect(page.getByText(new RegExp(`^${prefix}`))).toHaveCount(0);
        await expect(page.getByText(/SQLSTATE/)).toHaveCount(0);
      }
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

      test('two organizers adding agendas at the same time both persist and the day count rises by two', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const titleA = uniqueTitle('race-diff-a');
        const titleB = uniqueTitle('race-diff-b');
        await gotoDay(page);
        const before = await scheduledCount(page);

        const [dialogA, dialogB] = await Promise.all([a, b].map(async (p) => {
          await gotoDay(p);
          return openAddModal(p);
        }));
        await fillTimed(dialogA, { title: titleA, start: hh(HOURS.raceDiffA) });
        await fillTimed(dialogB, { title: titleB, start: hh(HOURS.raceDiffB) });
        await Promise.all([dialogA, dialogB].map((d) => d.getByRole('button', { name: 'Add New Agenda' }).click()));
        await Promise.all([a, b].map((p) => expect(p.getByText(MSG.created)).toBeVisible({ timeout: 30000 })));

        await gotoDay(page);
        await expect(card(page, titleA)).toHaveCount(1);
        await expect(card(page, titleB)).toHaveCount(1);
        expect(await scheduledCount(page)).toBe(before + 2);
      });

      test('two organizers editing the same agenda at the same time leave exactly one card', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const title = uniqueTitle('race-edit');
        const titleA = uniqueTitle('race-edit-a');
        const titleB = uniqueTitle('race-edit-b');
        await createAgenda(page, { title, start: hh(HOURS.raceEdit) });

        const [dialogA, dialogB] = await Promise.all([a, b].map((p) => openEdit(p, title)));
        await dialogA.getByPlaceholder('Enter agenda title').fill(titleA);
        await dialogB.getByPlaceholder('Enter agenda title').fill(titleB);
        await Promise.all([dialogA, dialogB].map((d) => d.getByRole('button', { name: 'Update' }).click()));
        await Promise.all([a, b].map((p) => expect(p.getByText(MSG.updated)).toBeVisible({ timeout: 30000 })));

        await gotoDay(page);
        await expect(card(page, title)).toHaveCount(0);
        const winners = (await card(page, titleA).count()) + (await card(page, titleB).count());
        expect(winners, 'exactly one of the two edits should win').toBe(1);
      });

      test('two organizers deleting the same agenda at the same time end with it gone', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const title = uniqueTitle('race-delete');
        await createAgenda(page, { title, start: hh(HOURS.raceDelete) });

        await Promise.all([a, b].map(async (p) => {
          await gotoDay(p);
          await openDetails(p, title);
          await p.getByRole('button', { name: 'Delete', exact: true }).click();
        }));
        await Promise.all([a, b].map((p) => deleteDialog(p).getByRole('button', { name: 'Delete', exact: true }).click()));
        await Promise.all([a, b].map((p) => expect(deleteDialog(p)).toBeHidden({ timeout: 30000 })));

        for (const viewer of [a, b, page]) {
          await gotoDay(viewer);
          await expect(card(viewer, title)).toHaveCount(0);
        }
      });

      test('saving an edit after another organizer deleted the agenda does not recreate it', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const title = uniqueTitle('stale');
        const staleTitle = uniqueTitle('stale-new');
        await createAgenda(page, { title, start: hh(HOURS.stale) });

        const dialogB = await openEdit(b, title);
        await gotoDay(a);
        await deleteAgenda(a, title);
        await expect(a.getByText(MSG.deleted)).toBeVisible();

        await dialogB.getByPlaceholder('Enter agenda title').fill(staleTitle);
        await dialogB.getByRole('button', { name: 'Update' }).click();
        await b.waitForLoadState('networkidle');

        await gotoDay(page);
        await expect(card(page, title)).toHaveCount(0);
        await expect(card(page, staleTitle)).toHaveCount(0);
      });
    });
  });
});
