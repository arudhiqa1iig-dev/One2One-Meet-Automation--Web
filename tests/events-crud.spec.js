// @ts-check
const { test, expect } = require('@playwright/test');
const path = require('path');
const { login, selectEvent, newOrganizerSession, uniqueSuffix } = require('./utils/organizer');
const { pickOption, pickFirstOption } = require('./utils/dropdowns');

test.use({ storageState: { cookies: [], origins: [] } });

const LIST_PATH = '/organizer/events';
const ADD_PATH = '/organizer/events/add';
const NAME_PREFIX = 'PW EvtCrud';
const BANNER = path.join(__dirname, 'fixtures', 'test-banner.png');
const DATE_INPUT = /2025-12-16/;

const MSG = {
  created: 'Event created successfully',
  updated: 'Event updated successfully',
  cancelled: 'Event cancelled successfully',
  needsTables: 'Please set up the event table configuration before changing event status.',
  invalidEmail: 'Invalid email address',
  invalidPhone: 'Invalid phone number',
  positive: 'Value must be greater than 0',
};

function uniqueName(label) {
  return `${NAME_PREFIX} ${label} ${uniqueSuffix()}`;
}

async function searchFor(page, text) {
  const responded = page.waitForResponse(
    (r) => /getMyEvents/.test(r.url()) && (r.request().postData() || '').includes(text),
    { timeout: 20000 },
  ).catch(() => null);
  await page.getByRole('searchbox', { name: 'Search Event Name' }).fill(text);
  await responded;
  await page.waitForLoadState('networkidle');
}

async function gotoList(page, search = '') {
  const listed = page.waitForResponse((r) => /getMyEvents/.test(r.url()), { timeout: 45 * 1000 }).catch(() => null);
  await page.goto(LIST_PATH, { waitUntil: 'networkidle' });
  await listed;
  await expect(page.getByRole('heading', { name: 'All Events', level: 1 })).toBeVisible({ timeout: 45 * 1000 });
  await expect(page.getByText(/^\d+ total number of events$/)).toBeVisible({ timeout: 45 * 1000 });
  if (search) await searchFor(page, search);
}

function rowFor(page, name) {
  return page.getByRole('row').filter({ has: page.getByRole('button', { name, exact: true }) });
}

async function totalCount(page) {
  const label = page.getByText(/^\d+ total number of events$/);
  await expect(label).not.toHaveText(/^0 /, { timeout: 30000 });
  return parseInt(await label.innerText(), 10);
}

/** Names of every event created in this worker, so cleanup can find each one by exact search despite pagination. */
const createdNames = new Set();

/** Picks a 3-day range `monthsAhead` months out, starting on day `startDay`. Returns the input's value. */
async function pickDateRange(page, monthsAhead = 3, startDay = 10) {
  await page.getByPlaceholder(DATE_INPUT).click();
  for (let i = 0; i < monthsAhead; i++) await page.getByRole('button', { name: 'Next Month' }).click();
  const days = page.locator('.react-datepicker__day:not(.react-datepicker__day--outside-month):not(.react-datepicker__day--disabled)');
  await days.nth(startDay - 1).click();
  await days.nth(startDay + 1).click();
  return page.getByPlaceholder(DATE_INPUT).inputValue();
}

async function openAddForm(page) {
  await page.goto(ADD_PATH, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Add New Event' })).toBeVisible({ timeout: 45 * 1000 });
}

async function fillEventForm(page, { name, venue = 'PW Venue', address = 'PW Address 1', email = 'pw.evtcrud@example.com', monthsAhead = 3 }) {
  await page.getByLabel('Event Name', { exact: false }).fill(name);
  const dates = await pickDateRange(page, monthsAhead);
  const tz = page.getByLabel('Select Timezone', { exact: true });
  await tz.click();
  await tz.fill('Kathmandu');
  await pickOption(page, 'Asia/Kathmandu (UTC+05:45)');
  await page.getByLabel(/^Venue\s*\*?\s*$/).fill(venue);
  await page.getByLabel('Venue Address', { exact: false }).fill(address);
  const country = page.getByLabel('Select Venue Country', { exact: true });
  await country.click();
  await country.fill('Nepal');
  await pickOption(page, 'Nepal');
  await page.getByLabel('Select Venue City', { exact: true }).click();
  await pickFirstOption(page);
  await page.getByLabel('Event Email', { exact: false }).fill(email);
  await page.getByLabel('Phone number country', { exact: false }).first().selectOption({ label: 'Nepal' });
  await page.getByLabel('Event Contact Number', { exact: false }).fill('+9779801234567');
  await page.locator('input[type="file"]').first().setInputFiles(BANNER);
  return dates;
}

async function dismissCreatedDialog(page) {
  await expect(page.getByRole('heading', { name: MSG.created })).toBeVisible({ timeout: 45 * 1000 });
  await page.getByRole('button', { name: 'Later' }).click();
}

async function createEvent(page, fields) {
  createdNames.add(fields.name);
  await openAddForm(page);
  const dates = await fillEventForm(page, fields);
  await page.getByRole('button', { name: 'Add New Event' }).click();
  await dismissCreatedDialog(page);
  return dates;
}

async function openEdit(page, name) {
  await gotoList(page, name);
  await rowFor(page, name).getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Edit Event' })).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel('Event Name', { exact: false })).toHaveValue(name, { timeout: 30000 });
}

function cancelDialog(page) {
  return page.getByRole('dialog', { name: 'Cancel Event' });
}

async function cancelEvent(page, row, reason = 'PW cleanup') {
  await row.getByRole('button', { name: 'Cancel Event' }).click();
  await cancelDialog(page).getByRole('textbox', { name: 'Cancellation Reason' }).fill(reason);
  await cancelDialog(page).getByRole('button', { name: 'Confirm Cancellation' }).click();
  await expect(cancelDialog(page)).toBeHidden();
}

async function viewStatus(page, name) {
  await gotoList(page, name);
  await rowFor(page, name).getByRole('button', { name: 'View' }).click();
  const header = page.getByRole('main').getByText(/^(ACTIVE|INACTIVE|CANCELLED)$/);
  await expect(header).toBeVisible({ timeout: 30000 });
  return (await header.innerText()).trim();
}

/** Events cannot be deleted, so test events are cleaned up by cancelling each one this worker created that is still open. */
async function cancelOpenTestEvents(page) {
  for (const name of [...createdNames]) {
    await gotoList(page, name);
    const open = rowFor(page, name).filter({ has: page.getByRole('button', { name: 'Cancel Event' }) });
    for (let guard = 0; guard < 5 && (await open.count()); guard++) {
      await cancelEvent(page, open.first());
      await gotoList(page, name);
    }
    createdNames.delete(name);
  }
}

test.describe('One2One Meet — Events (CRUD, validation, concurrency)', () => {
  test.describe.configure({ timeout: 300 * 1000 });

  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
  });

  test.describe('Read & UI', () => {
    test('list shows the count, search, columns and row actions', async ({ page }) => {
      await gotoList(page);
      await expect(page.getByRole('button', { name: 'Add New Event' })).toBeVisible();
      for (const header of ['S No.', 'Event Name', 'City', 'Venue', 'Address', 'Date', 'Status', 'Actions']) {
        await expect(page.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
      }
      const firstRow = page.getByRole('row').nth(1);
      await expect(firstRow.getByRole('button', { name: 'View' })).toBeVisible();
      await expect(firstRow.getByRole('link', { name: 'Edit' })).toBeVisible();
      await expect(firstRow.locator('a[href$="/duplicate"]')).toBeVisible();
    });

    test('search with no match shows no event rows', async ({ page }) => {
      await gotoList(page, `zz-no-such-event-${uniqueSuffix()}`);
      await expect(page.getByRole('row').filter({ has: page.getByRole('button', { name: 'View' }) })).toHaveCount(0);
    });

    test('the date picker disables past days but allows today', async ({ page }) => {
      await openAddForm(page);
      await page.getByPlaceholder(DATE_INPUT).click();

      await expect(page.locator('.react-datepicker__day--today')).not.toHaveClass(/react-datepicker__day--disabled/);
      const pastDays = new Date().getDate() - 1;
      await expect(page.locator('.react-datepicker__day--disabled:not(.react-datepicker__day--outside-month)')).toHaveCount(pastDays);
    });

    test('Cancel on the Add form saves nothing', async ({ page }) => {
      const name = uniqueName('form-cancel');
      await openAddForm(page);
      await page.getByLabel('Event Name', { exact: false }).fill(name);

      await page.getByRole('button', { name: 'Cancel' }).click();

      await gotoList(page, name);
      await expect(rowFor(page, name)).toHaveCount(0);
    });
  });

  test.describe('Negative & boundary', () => {
    test.beforeEach(async ({ page }) => {
      await openAddForm(page);
    });

    test('invalid email, invalid phone and a negative access window are each rejected inline', async ({ page }) => {
      await page.getByLabel('Event Email', { exact: false }).fill('bad@');
      await page.getByLabel('Event Contact Number', { exact: false }).fill('12');
      await page.getByRole('spinbutton').first().fill('-1');
      await page.getByRole('button', { name: 'Add New Event' }).click();

      await expect(page.getByText(MSG.invalidEmail)).toBeVisible();
      await expect(page.getByText(MSG.invalidPhone)).toBeVisible();
      await expect(page.getByText(MSG.positive)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${ADD_PATH}$`));
    });

    test('a whitespace-only event name is treated as missing', async ({ page }) => {
      await page.getByLabel('Event Name', { exact: false }).fill('    ');
      await page.getByRole('button', { name: 'Add New Event' }).click();

      await expect(page.getByText('Event name is required', { exact: true })).toBeVisible();
    });

    test('submitting without a banner is blocked', async ({ page }) => {
      const name = uniqueName('no-banner');
      await fillEventForm(page, { name });
      await page.locator('input[type="file"]').first().setInputFiles([]);
      await page.getByRole('button', { name: 'Add New Event' }).click();

      await expect(page).toHaveURL(new RegExp(`${ADD_PATH}$`));
      await expect(page.getByRole('heading', { name: MSG.created })).toHaveCount(0);
    });
  });

  test.describe('CRUD lifecycle & data integrity', () => {
    test.describe.configure({ mode: 'default' });

    test.afterEach(async ({ page }) => {
      await cancelOpenTestEvents(page);
    });

    test('create → read (list + detail) → update → cancel, persisted across reloads', async ({ page }) => {
      const name = uniqueName('crud');
      const renamed = uniqueName('crud-renamed');
      await gotoList(page);
      const before = await totalCount(page);

      const dates = await createEvent(page, { name, venue: 'PW Venue A', address: 'PW Address A' });

      await gotoList(page);
      expect(await totalCount(page)).toBe(before + 1);
      await searchFor(page, name);
      const row = rowFor(page, name);
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('PW Venue A');
      await expect(row).toContainText('PW Address A');
      await expect(row.getByRole('switch')).not.toBeChecked();

      expect(await viewStatus(page, name)).toBe('INACTIVE');
      const details = page.getByRole('main');
      await expect(details.getByRole('heading', { name, level: 1 })).toBeVisible();
      await expect(details.getByText('pw.evtcrud@example.com')).toBeVisible();
      await expect(details.getByText('Asia/Kathmandu').first()).toBeVisible();

      await openEdit(page, name);
      await expect(page.getByPlaceholder(DATE_INPUT)).toHaveValue(dates);
      await page.getByLabel('Event Name', { exact: false }).fill(renamed);
      await page.getByLabel(/^Venue\s*\*?\s*$/).fill('PW Venue B');
      await page.getByLabel('Event Email', { exact: false }).fill('pw.evtcrud.edited@example.com');
      await page.getByRole('textbox', { name: 'Event Description' }).fill('Edited by Playwright');
      createdNames.add(renamed);
      await page.getByRole('button', { name: 'Update Event' }).click();
      await expect(page.getByText(MSG.updated)).toBeVisible({ timeout: 30000 });

      await gotoList(page, name);
      await expect(rowFor(page, name)).toHaveCount(0);
      await gotoList(page, renamed);
      await expect(rowFor(page, renamed)).toContainText('PW Venue B');
      await viewStatus(page, renamed);
      await expect(page.getByRole('main').getByText('pw.evtcrud.edited@example.com')).toBeVisible();

      await gotoList(page, renamed);
      await cancelEvent(page, rowFor(page, renamed), 'CRUD test finished');
      await expect(page.getByText(MSG.cancelled)).toBeVisible();
      expect(await viewStatus(page, renamed)).toBe('CANCELLED');
      await gotoList(page, renamed);
      await expect(rowFor(page, renamed).getByRole('button', { name: 'Cancel Event' })).toHaveCount(0);
    });

    test('Cancel Event requires a non-blank reason and closing the dialog keeps the event open', async ({ page }) => {
      const name = uniqueName('cancel-reason');
      await createEvent(page, { name });
      await gotoList(page, name);

      await rowFor(page, name).getByRole('button', { name: 'Cancel Event' }).click();
      const dialog = cancelDialog(page);
      await expect(dialog).toContainText('This action cannot be undone.');
      const confirm = dialog.getByRole('button', { name: 'Confirm Cancellation' });
      await expect(confirm).toBeDisabled();
      await dialog.getByRole('textbox', { name: 'Cancellation Reason' }).fill('    ');
      await expect(confirm).toBeDisabled();
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

      expect(await viewStatus(page, name)).toBe('INACTIVE');
    });

    test('activating an event without a table configuration is refused and the status stays off', async ({ page }) => {
      const name = uniqueName('activate');
      await createEvent(page, { name });
      await gotoList(page, name);

      await rowFor(page, name).getByRole('switch').click();

      await expect(page.getByText(MSG.needsTables)).toBeVisible();
      await gotoList(page, name);
      await expect(rowFor(page, name).getByRole('switch')).not.toBeChecked();
    });

    test('Duplicate opens a pre-filled wizard with a blank name, and leaving it part-way creates nothing', async ({ page }) => {
      const source = uniqueName('dup-source');
      const copy = uniqueName('dup-copy');
      await createEvent(page, { name: source, address: 'PW Dup Address' });

      await gotoList(page, source);
      await rowFor(page, source).locator('a[href$="/duplicate"]').click();
      await expect(page.getByRole('heading', { name: 'Duplicate event' })).toBeVisible({ timeout: 30000 });
      await expect(page.getByText(/Nothing is created until you start the duplication/)).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Event name' })).toHaveValue('');
      await expect(page.getByRole('textbox', { name: 'Venue address' })).toHaveValue('PW Dup Address');
      await expect(page.getByRole('textbox', { name: 'Event email' })).toHaveValue('pw.evtcrud@example.com');
      for (const later of ['Agendas', 'Participants', 'Tables', 'Review']) {
        await expect(page.getByRole('button', { name: new RegExp(`Step \\d: ${later}`) })).toBeDisabled();
      }

      await page.getByRole('textbox', { name: 'Event name' }).fill(copy);
      await page.getByRole('textbox', { name: 'Event date range' }).click();
      for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next Month' }).click();
      const days = page.locator('.react-datepicker__day:not(.react-datepicker__day--outside-month):not(.react-datepicker__day--disabled)');
      await days.nth(9).click();
      await days.nth(11).click();
      const main = page.getByRole('main');
      await main.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(main.getByText('Agenda copy choice')).toBeVisible();
      await main.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(main.getByText('No delegates will be copied.').first()).toBeVisible();

      await page.getByRole('button', { name: 'Back to events' }).click();

      await gotoList(page, copy);
      await expect(rowFor(page, copy)).toHaveCount(0);
      await gotoList(page, source);
      await expect(rowFor(page, source)).toHaveCount(1);
    });

    test('HTML in the event name is shown as plain text', async ({ page }) => {
      const name = `${uniqueName('html')} <b>x</b>`;
      await createEvent(page, { name });

      await gotoList(page, name.slice(0, 28));
      const row = rowFor(page, name);
      await expect(row).toHaveCount(1);
      await expect(row.locator('b')).toHaveCount(0);
    });

    test('a 300-character event name is rejected without creating an event', async ({ page }) => {
      const prefix = uniqueName('long');
      await openAddForm(page);
      await fillEventForm(page, { name: prefix.padEnd(300, 'L') });
      await page.getByRole('button', { name: 'Add New Event' }).click();

      await expect(page.getByRole('heading', { name: MSG.created })).toHaveCount(0, { timeout: 10000 });
      await page.waitForLoadState('networkidle');
      await gotoList(page, prefix);
      await expect(page.getByRole('row').filter({ hasText: prefix })).toHaveCount(0);
    });

    test('editing a cancelled event does not reopen it', async ({ page }) => {
      const name = uniqueName('edit-cancelled');
      await createEvent(page, { name });
      await gotoList(page, name);
      await cancelEvent(page, rowFor(page, name));

      await openEdit(page, name);
      await page.getByLabel(/^Venue\s*\*?\s*$/).fill('PW Venue after cancel');
      await page.getByRole('button', { name: 'Update Event' }).click();
      await page.waitForLoadState('networkidle');

      expect(await viewStatus(page, name)).toBe('CANCELLED');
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

      test('two organizers creating different events at the same time both persist', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const nameA = uniqueName('race-diff-a');
        const nameB = uniqueName('race-diff-b');

        await Promise.all([createEvent(a, { name: nameA, venue: 'PW Venue RA' }), createEvent(b, { name: nameB, venue: 'PW Venue RB' })]);

        await gotoList(page, nameA);
        await expect(rowFor(page, nameA)).toContainText('PW Venue RA');
        await gotoList(page, nameB);
        await expect(rowFor(page, nameB)).toContainText('PW Venue RB');
      });

      test('two organizers creating an event with the same name at the same time get two separate events with distinct pages', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('race-same');
        createdNames.add(name);

        await Promise.all([a, b].map(async (p) => {
          await openAddForm(p);
          await fillEventForm(p, { name });
        }));
        await Promise.all([a, b].map((p) => p.getByRole('button', { name: 'Add New Event' }).click()));
        await Promise.all([a, b].map((p) => dismissCreatedDialog(p)));

        await gotoList(page, name);
        const rows = rowFor(page, name);
        await expect(rows).toHaveCount(2);
        const viewLinks = await rows.locator('a[href^="/organizer/events/"]:not([href$="/edit"]):not([href$="/duplicate"])').evaluateAll(
          (links) => links.map((l) => l.getAttribute('href')),
        );
        expect(new Set(viewLinks).size, `view links: ${viewLinks.join(', ')}`).toBe(2);
      });

      test('two organizers editing the same event at the same time leave one consistent record', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('race-edit');
        const nameA = uniqueName('race-edit-a');
        const nameB = uniqueName('race-edit-b');
        await createEvent(page, { name });

        await Promise.all([a, b].map((p) => openEdit(p, name)));
        await a.getByLabel('Event Name', { exact: false }).fill(nameA);
        await a.getByLabel(/^Venue\s*\*?\s*$/).fill('PW Venue EA');
        await b.getByLabel('Event Name', { exact: false }).fill(nameB);
        await b.getByLabel(/^Venue\s*\*?\s*$/).fill('PW Venue EB');
        await Promise.all([a, b].map((p) => p.getByRole('button', { name: 'Update Event' }).click()));
        await Promise.all([a, b].map((p) => expect(p.getByText(MSG.updated)).toBeVisible({ timeout: 30000 })));

        createdNames.add(nameA);
        createdNames.add(nameB);
        await gotoList(page, name);
        await expect(rowFor(page, name)).toHaveCount(0);
        await gotoList(page, nameA);
        const countA = await rowFor(page, nameA).count();
        if (countA) await expect(rowFor(page, nameA)).toContainText('PW Venue EA');
        await gotoList(page, nameB);
        const countB = await rowFor(page, nameB).count();
        if (countB) await expect(rowFor(page, nameB)).toContainText('PW Venue EB');
        expect(countA + countB, 'exactly one of the two edits should win').toBe(1);
      });

      test('two organizers cancelling the same event at the same time end with it cancelled once', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('race-cancel');
        await createEvent(page, { name });

        await Promise.all([a, b].map(async (p) => {
          await gotoList(p, name);
          await rowFor(p, name).getByRole('button', { name: 'Cancel Event' }).click();
          await cancelDialog(p).getByRole('textbox', { name: 'Cancellation Reason' }).fill('PW race cancel');
        }));
        await Promise.all([a, b].map((p) => cancelDialog(p).getByRole('button', { name: 'Confirm Cancellation' }).click()));
        await Promise.all([a, b].map((p) => expect(cancelDialog(p)).toBeHidden({ timeout: 30000 })));

        expect(await viewStatus(page, name)).toBe('CANCELLED');
        await gotoList(page, name);
        await expect(rowFor(page, name)).toHaveCount(1);
      });

      test('KNOWN BUG: saving a stale edit after another organizer cancelled the event silently un-cancels it', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('stale-edit');
        await createEvent(page, { name });

        await openEdit(b, name);
        await gotoList(a, name);
        await cancelEvent(a, rowFor(a, name));
        await expect(a.getByText(MSG.cancelled)).toBeVisible();

        await b.getByLabel(/^Venue\s*\*?\s*$/).fill('PW Venue stale');
        await b.getByRole('button', { name: 'Update Event' }).click();
        await expect(b.getByText(MSG.updated)).toBeVisible({ timeout: 30000 });

        expect(await viewStatus(page, name)).toBe('INACTIVE');
      });
    });
  });
});
