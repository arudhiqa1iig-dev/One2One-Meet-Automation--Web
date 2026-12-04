// @ts-check
const { test, expect } = require('@playwright/test');
const { login, selectEvent, newOrganizerSession: openSession } = require('./utils/organizer');

test.use({ storageState: { cookies: [], origins: [] } });

const ATTENDANCE_PATH = '/organizer/attendance';
const TEST_DELEGATE_SEARCH = 'PW Delegate';
const REMARK_PREFIX = 'PW attendance';
const REMARKS_MAX = 500;
const COL = { delegate: 1, absentDate: 2, markedAt: 3, remarks: 4 };

function uniqueRemark(label) {
  return `${REMARK_PREFIX} ${label} ${Date.now()}-${Math.floor(Math.random() * 1e4)}`;
}

async function gotoAttendance(page) {
  await page.goto(ATTENDANCE_PATH, { waitUntil: 'networkidle' });
  await waitForAbsencesLoaded(page);
}

async function waitForAbsencesLoaded(page) {
  await expect(
    page.getByRole('button', { name: 'Mark present' }).first()
      .or(page.getByRole('cell', { name: 'No absences recorded for this event.' })),
  ).toBeVisible({ timeout: 45 * 1000 });
}

async function recordCount(page) {
  await waitForAbsencesLoaded(page);
  const text = await page.getByText(/^\d+ absence records?$/).innerText();
  return Number(text.split(' ')[0]);
}

function markAbsentDialog(page) {
  return page.getByRole('dialog', { name: 'Mark delegate absent' });
}

function markPresentDialog(page) {
  return page.getByRole('dialog', { name: 'Mark delegate present again?' });
}

function rowsWithRemark(page, remark) {
  return page.getByRole('row').filter({ hasText: remark });
}

async function openMarkAbsentDialog(page) {
  await page.getByRole('button', { name: 'Mark Absent' }).click();
  const dialog = markAbsentDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function pickTestDelegate(page, dialog, index = 0) {
  await dialog.getByRole('combobox', { name: 'Delegate' }).fill(TEST_DELEGATE_SEARCH);
  const option = page.locator('.react-select__menu').getByRole('option').nth(index);
  const optionText = (await option.innerText()).trim();
  await option.click();
  return optionText.split(' — ').pop() || optionText;
}

async function dateLabel(checkbox) {
  return (await checkbox.evaluate((el) => el.parentElement?.innerText || '')).trim();
}

/**
 * Fills the Mark Absent dialog without submitting. `datesFromEnd` = how many of the last event dates to tick.
 */
async function fillMarkAbsent(page, { delegateIndex = 0, remark, datesFromEnd = 1 }) {
  const dialog = await openMarkAbsentDialog(page);
  const delegateName = await pickTestDelegate(page, dialog, delegateIndex);
  const boxes = dialog.getByRole('checkbox');
  const total = await boxes.count();
  const dates = [];
  for (let i = total - datesFromEnd; i < total; i++) {
    dates.push(await dateLabel(boxes.nth(i)));
    await boxes.nth(i).check();
  }
  if (remark !== undefined) {
    await dialog.getByRole('textbox', { name: 'Remarks (optional)' }).fill(remark);
  }
  return { dialog, delegateName, dates };
}

async function markAbsent(page, opts) {
  const filled = await fillMarkAbsent(page, opts);
  await filled.dialog.getByRole('button', { name: 'Confirm mark absent' }).click();
  await expect(filled.dialog).toBeHidden();
  await expect(page.getByText(/marked absent/).first()).toBeVisible();
  return filled;
}

async function markPresent(page, row) {
  await row.getByRole('button', { name: 'Mark present' }).click();
  const confirm = markPresentDialog(page);
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Confirm mark present' }).click();
  await expect(confirm).toBeHidden();
}

async function selectLastFilterDate(page) {
  await page.locator('#attendance-date-filter')
    .locator('xpath=ancestor::div[contains(@class,"control")][1]')
    .click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
}

async function removeTestAbsences(page) {
  await gotoAttendance(page);
  const leftovers = rowsWithRemark(page, REMARK_PREFIX);
  while (await leftovers.count()) {
    await markPresent(page, leftovers.first());
    await page.waitForLoadState('networkidle');
  }
}

async function newOrganizerSession(browser) {
  const session = await openSession(browser);
  await gotoAttendance(session.page);
  return session;
}

test.describe('One2One Meet — Attendance', () => {
  test.describe.configure({ timeout: 180 * 1000 });

  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
    await gotoAttendance(page);
  });

  test.describe('Read & UI', () => {
    test('page renders the absence table, date filter and Mark Absent action', async ({ page }) => {
      await expect(page.getByRole('heading', { name: 'Attendance', level: 1 })).toBeVisible();
      await expect(page.getByText(/^\d+ absence records?$/)).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Filter by date' })).toBeAttached();
      await expect(page.getByText('All dates', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Mark Absent' })).toBeVisible();

      for (const header of ['S.N', 'Delegate', 'Absent Date', 'Marked at', 'Remarks']) {
        await expect(page.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
      }
    });

    test('Mark Absent dialog shows delegate picker, date options, remarks and the cancellation warning', async ({ page }) => {
      const dialog = await openMarkAbsentDialog(page);

      await expect(dialog.getByText('Choose who is absent and which dates the absence covers.')).toBeVisible();
      await expect(dialog.getByRole('combobox', { name: 'Delegate' })).toBeAttached();
      await expect(dialog.getByRole('checkbox', { name: 'Whole event' })).not.toBeChecked();
      await expect(dialog.getByRole('textbox', { name: 'Remarks (optional)' })).toBeVisible();
      await expect(dialog.getByText(`0/${REMARKS_MAX}`)).toBeVisible();
      await expect(dialog.getByText(/Cancellation is permanent/)).toBeVisible();
      expect(await dialog.getByRole('checkbox').count()).toBeGreaterThan(1);
    });

    test('delegate search with no match shows no options', async ({ page }) => {
      const dialog = await openMarkAbsentDialog(page);
      await dialog.getByRole('combobox', { name: 'Delegate' }).fill(`zz-no-such-delegate-${Date.now()}`);

      await expect(page.locator('.react-select__menu').getByRole('option')).toHaveCount(0);
    });

    test('Whole event hides the per-date checkboxes and restores them when unticked', async ({ page }) => {
      const dialog = await openMarkAbsentDialog(page);
      const checkboxes = dialog.getByRole('checkbox');
      const dateCount = await checkboxes.count();

      await dialog.getByRole('checkbox', { name: 'Whole event' }).check();
      await expect(checkboxes).toHaveCount(1);

      await dialog.getByRole('checkbox', { name: 'Whole event' }).uncheck();
      await expect(checkboxes).toHaveCount(dateCount);
    });
  });

  test.describe('Negative & boundary', () => {
    test('confirming an empty form asks for a delegate', async ({ page }) => {
      const dialog = await openMarkAbsentDialog(page);
      await dialog.getByRole('button', { name: 'Confirm mark absent' }).click();

      await expect(dialog.getByText('Select a delegate before marking absence.')).toBeVisible();
      await expect(dialog).toBeVisible();
    });

    test('confirming with dates but no delegate asks for a delegate', async ({ page }) => {
      const dialog = await openMarkAbsentDialog(page);
      await dialog.getByRole('checkbox').last().check();
      await dialog.getByRole('button', { name: 'Confirm mark absent' }).click();

      await expect(dialog.getByText('Select a delegate before marking absence.')).toBeVisible();
      await expect(dialog).toBeVisible();
    });

    test('confirming with a delegate but no date asks for a date', async ({ page }) => {
      const dialog = await openMarkAbsentDialog(page);
      await pickTestDelegate(page, dialog);
      await dialog.getByRole('button', { name: 'Confirm mark absent' }).click();

      await expect(dialog.getByText('Select at least one date.')).toBeVisible();
      await expect(dialog).toBeVisible();
    });

    test('unticking the only selected date brings the date validation back', async ({ page }) => {
      const dialog = await openMarkAbsentDialog(page);
      await pickTestDelegate(page, dialog);
      const last = dialog.getByRole('checkbox').last();
      await last.check();
      await last.uncheck();
      await dialog.getByRole('button', { name: 'Confirm mark absent' }).click();

      await expect(dialog.getByText('Select at least one date.')).toBeVisible();
    });

    for (const [length, expected] of [[REMARKS_MAX - 1, REMARKS_MAX - 1], [REMARKS_MAX, REMARKS_MAX], [REMARKS_MAX + 1, REMARKS_MAX]]) {
      test(`remarks of ${length} characters are kept at ${expected}`, async ({ page }) => {
        const dialog = await openMarkAbsentDialog(page);
        const remarks = dialog.getByRole('textbox', { name: 'Remarks (optional)' });

        await remarks.fill('a'.repeat(length));

        await expect(remarks).toHaveValue('a'.repeat(expected));
        await expect(dialog.getByText(`${expected}/${REMARKS_MAX}`)).toBeVisible();
      });
    }

    for (const [label, dismiss] of [
      ['Cancel button', (page, dialog) => dialog.getByRole('button', { name: 'Cancel' }).click()],
      ['Close (X) button', (page, dialog) => dialog.getByRole('button', { name: 'Close' }).click()],
      ['Escape key', (page) => page.keyboard.press('Escape')],
    ]) {
      test(`dismissing a filled form with the ${label} saves nothing`, async ({ page }) => {
        const remark = uniqueRemark('dismiss');
        const { dialog } = await fillMarkAbsent(page, { remark });

        await dismiss(page, dialog);

        await expect(dialog).toBeHidden();
        await page.reload({ waitUntil: 'networkidle' });
        await waitForAbsencesLoaded(page);
        await expect(rowsWithRemark(page, remark)).toHaveCount(0);
      });
    }

    test('reopening the dialog after Cancel starts with an empty form', async ({ page }) => {
      const { dialog } = await fillMarkAbsent(page, { remark: 'leftover text' });
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toBeHidden();

      const reopened = await openMarkAbsentDialog(page);
      await expect(reopened.getByText('Search delegates')).toBeVisible();
      await expect(reopened.getByRole('textbox', { name: 'Remarks (optional)' })).toHaveValue('');
      await expect(reopened.getByRole('checkbox').last()).not.toBeChecked();
    });
  });

  test.describe('CRUD lifecycle & concurrency', () => {
    test.describe.configure({ mode: 'default' });

    test.afterEach(async ({ page }) => {
      await removeTestAbsences(page);
    });

    test('create → read → update → delete, with persistence verified after each step', async ({ page }) => {
      const remark = uniqueRemark('crud');
      const updatedRemark = uniqueRemark('crud-updated');
      const before = await recordCount(page);

      const { delegateName, dates: [absentDate] } = await markAbsent(page, { delegateIndex: 0, remark });

      await page.reload({ waitUntil: 'networkidle' });
      const row = rowsWithRemark(page, remark);
      await expect(row).toHaveCount(1);
      await expect(row.getByRole('cell').nth(COL.delegate)).toHaveText(delegateName);
      await expect(row.getByRole('cell').nth(COL.absentDate)).toHaveText(absentDate);
      await expect(row.getByRole('cell').nth(COL.remarks)).toHaveText(remark);
      expect(await recordCount(page)).toBe(before + 1);

      await selectLastFilterDate(page);
      await expect(row).toBeVisible();
      for (const cell of await page.locator('tbody tr td:nth-child(3)').allInnerTexts()) {
        expect(cell.trim()).toBe(absentDate);
      }

      await markAbsent(page, { delegateIndex: 0, remark: updatedRemark });
      await page.reload({ waitUntil: 'networkidle' });
      await expect(rowsWithRemark(page, remark)).toHaveCount(0);
      const updatedRow = rowsWithRemark(page, updatedRemark);
      await expect(updatedRow).toHaveCount(1);
      await expect(updatedRow.getByRole('cell').nth(COL.delegate)).toHaveText(delegateName);
      expect(await recordCount(page)).toBe(before + 1);

      await updatedRow.getByRole('button', { name: 'Mark present' }).click();
      await expect(markPresentDialog(page).getByText(delegateName, { exact: true })).toBeVisible();
      await expect(markPresentDialog(page).getByText(absentDate, { exact: true })).toBeVisible();
      await markPresentDialog(page).getByRole('button', { name: 'Confirm mark present' }).click();
      await expect(page.getByText(/Absence on .+ removed\./)).toBeVisible();

      await page.reload({ waitUntil: 'networkidle' });
      await expect(rowsWithRemark(page, updatedRemark)).toHaveCount(0);
      expect(await recordCount(page)).toBe(before);
    });

    test('cancelling the Mark present confirmation keeps the absence', async ({ page }) => {
      const remark = uniqueRemark('keep');
      await markAbsent(page, { delegateIndex: 1, remark });
      const before = await recordCount(page);

      await rowsWithRemark(page, remark).getByRole('button', { name: 'Mark present' }).click();
      await markPresentDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(markPresentDialog(page)).toBeHidden();

      await page.reload({ waitUntil: 'networkidle' });
      await expect(rowsWithRemark(page, remark)).toHaveCount(1);
      expect(await recordCount(page)).toBe(before);
    });

    test('marking several dates at once creates one record per date', async ({ page }) => {
      const remark = uniqueRemark('multi');
      const before = await recordCount(page);

      const { dates } = await markAbsent(page, { delegateIndex: 1, remark, datesFromEnd: 2 });

      await page.reload({ waitUntil: 'networkidle' });
      const rows = rowsWithRemark(page, remark);
      await expect(rows).toHaveCount(2);
      const shownDates = await rows.locator('td:nth-child(3)').allInnerTexts();
      expect(shownDates.map((d) => d.trim()).sort()).toEqual([...dates].sort());
      expect(await recordCount(page)).toBe(before + 2);
    });

    test('marking the same delegate and date twice updates the record instead of duplicating it', async ({ page }) => {
      const first = uniqueRemark('dup-1');
      const second = uniqueRemark('dup-2');
      const before = await recordCount(page);

      await markAbsent(page, { delegateIndex: 2, remark: first });
      await markAbsent(page, { delegateIndex: 2, remark: second });

      await page.reload({ waitUntil: 'networkidle' });
      await expect(rowsWithRemark(page, first)).toHaveCount(0);
      await expect(rowsWithRemark(page, second)).toHaveCount(1);
      expect(await recordCount(page)).toBe(before + 1);
    });

    test('double-clicking Confirm creates only one record', async ({ page }) => {
      const remark = uniqueRemark('dblclick');
      const before = await recordCount(page);

      const { dialog } = await fillMarkAbsent(page, { delegateIndex: 0, remark });
      await dialog.getByRole('button', { name: 'Confirm mark absent' }).dblclick();
      await expect(dialog).toBeHidden();

      await page.reload({ waitUntil: 'networkidle' });
      await expect(rowsWithRemark(page, remark)).toHaveCount(1);
      expect(await recordCount(page)).toBe(before + 1);
    });

    test('remarks with HTML and special characters are stored and shown as plain text', async ({ page }) => {
      const remark = `${uniqueRemark('xss')} <script>window.__pwXss=1</script><b>bold</b> & "quotes" 'é' ✓`;

      await markAbsent(page, { delegateIndex: 1, remark });

      await page.reload({ waitUntil: 'networkidle' });
      const row = rowsWithRemark(page, remark.slice(0, 40));
      await expect(row.getByRole('cell').nth(COL.remarks)).toHaveText(remark);
      expect(await page.evaluate(() => /** @type {any} */ (window).__pwXss)).toBeUndefined();
      await expect(row.locator('b')).toHaveCount(0);
    });

    test('a remark at the 500-character limit is saved in full', async ({ page }) => {
      const prefix = uniqueRemark('max');
      const remark = prefix + 'x'.repeat(REMARKS_MAX - prefix.length);

      await markAbsent(page, { delegateIndex: 2, remark });

      await page.reload({ waitUntil: 'networkidle' });
      const row = rowsWithRemark(page, prefix);
      await expect(row).toHaveCount(1);
      await expect(row.getByRole('cell').nth(COL.remarks)).toHaveText(remark);
    });

    test('an absence without remarks shows "-" in the Remarks column', async ({ page }) => {
      const remark = uniqueRemark('blank-check');
      const { delegateName, dates: [date] } = await markAbsent(page, { delegateIndex: 0, remark });
      await markAbsent(page, { delegateIndex: 0, remark: '' });

      await page.reload({ waitUntil: 'networkidle' });
      await expect(rowsWithRemark(page, remark)).toHaveCount(0);
      const row = page.getByRole('row')
        .filter({ hasText: delegateName })
        .filter({ hasText: date });
      await expect(row).toHaveCount(1);
      await expect(row.getByRole('cell').nth(COL.remarks)).toHaveText('-');

      await markPresent(page, row);
      await expect(row).toHaveCount(0);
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

      test('two organizers marking different delegates at the same time both persist', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const remarkA = uniqueRemark('conc-diff-A');
        const remarkB = uniqueRemark('conc-diff-B');
        const before = await recordCount(a);

        const [fa, fb] = await Promise.all([
          fillMarkAbsent(a, { delegateIndex: 0, remark: remarkA }),
          fillMarkAbsent(b, { delegateIndex: 1, remark: remarkB }),
        ]);
        await Promise.all([
          fa.dialog.getByRole('button', { name: 'Confirm mark absent' }).click(),
          fb.dialog.getByRole('button', { name: 'Confirm mark absent' }).click(),
        ]);
        await Promise.all([expect(fa.dialog).toBeHidden(), expect(fb.dialog).toBeHidden()]);

        for (const viewer of [a, b, page]) {
          await gotoAttendance(viewer);
          await expect(rowsWithRemark(viewer, remarkA)).toHaveCount(1);
          await expect(rowsWithRemark(viewer, remarkB)).toHaveCount(1);
          expect(await recordCount(viewer)).toBe(before + 2);
        }
      });

      test('two organizers marking the same delegate and date at the same time leave exactly one record', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const remarkA = uniqueRemark('conc-same-A');
        const remarkB = uniqueRemark('conc-same-B');
        const before = await recordCount(a);

        const [fa, fb] = await Promise.all([
          fillMarkAbsent(a, { delegateIndex: 2, remark: remarkA }),
          fillMarkAbsent(b, { delegateIndex: 2, remark: remarkB }),
        ]);
        expect(fa.delegateName).toBe(fb.delegateName);
        await Promise.all([
          fa.dialog.getByRole('button', { name: 'Confirm mark absent' }).click(),
          fb.dialog.getByRole('button', { name: 'Confirm mark absent' }).click(),
        ]);
        await Promise.all([expect(fa.dialog).toBeHidden(), expect(fb.dialog).toBeHidden()]);

        await gotoAttendance(page);
        const matching = page.getByRole('row')
          .filter({ hasText: fa.delegateName })
          .filter({ hasText: fa.dates[0] });
        await expect(matching).toHaveCount(1);
        await expect(matching.getByRole('cell').nth(COL.remarks)).toHaveText(new RegExp(`^(${remarkA}|${remarkB})$`));
        expect(await recordCount(page)).toBe(before + 1);
      });

      test('two organizers removing the same absence at the same time end in a consistent state', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const remark = uniqueRemark('conc-remove');
        await markAbsent(a, { delegateIndex: 0, remark });

        await Promise.all([gotoAttendance(a), gotoAttendance(b)]);
        await expect(rowsWithRemark(a, remark)).toHaveCount(1);
        const before = await recordCount(a);
        await Promise.all([a, b].map((p) => rowsWithRemark(p, remark).getByRole('button', { name: 'Mark present' }).click()));
        await Promise.all([a, b].map((p) => markPresentDialog(p).getByRole('button', { name: 'Confirm mark present' }).click()));
        await Promise.all([a, b].map((p) => expect(markPresentDialog(p)).toBeHidden()));

        for (const viewer of [a, b, page]) {
          await gotoAttendance(viewer);
          await expect(rowsWithRemark(viewer, remark)).toHaveCount(0);
          expect(await recordCount(viewer)).toBe(before - 1);
        }
      });

      test('removing an absence from a stale page after another organizer already removed it does not break the page', async () => {
        const [a, b] = sessions.map((s) => s.page);
        const remark = uniqueRemark('stale');
        await markAbsent(a, { delegateIndex: 1, remark });
        await gotoAttendance(b);
        await expect(rowsWithRemark(b, remark)).toHaveCount(1);

        await markPresent(a, rowsWithRemark(a, remark));
        await expect(a.getByText(/Absence on .+ removed\./)).toBeVisible();

        await markPresent(b, rowsWithRemark(b, remark));
        await expect(b.getByRole('heading', { name: 'Attendance', level: 1 })).toBeVisible();
        await gotoAttendance(b);
        await expect(rowsWithRemark(b, remark)).toHaveCount(0);
      });

      test('an absence created by one organizer is visible to another with identical data', async () => {
        const [a, b] = sessions.map((s) => s.page);
        const remark = uniqueRemark('cross-read');
        const { delegateName, dates: [date] } = await markAbsent(a, { delegateIndex: 2, remark });

        await gotoAttendance(a);
        await gotoAttendance(b);
        const [cellsA, cellsB] = await Promise.all(
          [a, b].map((p) => rowsWithRemark(p, remark).getByRole('cell').allInnerTexts()),
        );
        expect(cellsB.slice(1)).toEqual(cellsA.slice(1));
        expect(cellsB[COL.delegate].trim()).toBe(delegateName);
        expect(cellsB[COL.absentDate].trim()).toBe(date);
      });
    });
  });
});
