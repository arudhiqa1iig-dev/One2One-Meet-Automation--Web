// @ts-check
const { test, expect } = require('@playwright/test');
const { login, uniqueSuffix } = require('./utils/organizer');

test.use({ storageState: { cookies: [], origins: [] } });

const SOURCE_NAME = process.env.ONE2ONE_DUPLICATE_SOURCE || 'WorkFromHome';
const API = 'https://one2one-backend.techarttrekkies.com.np/api/organizer';
const LIST_PATH = '/organizer/events';
const NAME_PREFIX = 'PW EvtDup';
const RUN_TIMEOUT = 180 * 1000;

const MSG = {
  nameRequired: 'Event name is required',
  nameTooLong: 'Event name must be 255 characters or fewer',
  startRequired: 'Event start date is required',
  endRequired: 'Event end date is required',
  venueRequired: 'Venue is required',
  addressRequired: 'Venue address is required',
  emailRequired: 'Event email is required',
  invalidEmail: 'Invalid email address',
  invalidWebsite: 'Invalid website URL',
  invalidPhone: 'Invalid phone number',
  positive: 'Value must be greater than 0',
  nonNegative: 'Value must be 0 or greater',
  prefixRequired: 'Table name prefix is required',
  prefixUnique: 'Table name prefix must be unique',
  serverInteger: 'The delegate access removal threshold field must be an integer.',
};

function uniqueName(label) {
  return `${NAME_PREFIX} ${label} ${uniqueSuffix()}`;
}

/** Remembers the organizer's bearer token per page so the tests can read the copy back through the app's own API. */
const tokens = new WeakMap();
function trackAuth(page) {
  page.on('request', (r) => {
    const auth = r.headers().authorization;
    if (auth && r.url().startsWith(API)) tokens.set(page, auth);
  });
}

/** Counts duplicateEvent calls, to prove that negative paths never start a duplication. */
const dupCalls = new WeakMap();
function trackDuplicateCalls(page) {
  dupCalls.set(page, 0);
  page.on('request', (r) => {
    if (/\/duplicateEvent$/.test(r.url())) dupCalls.set(page, (dupCalls.get(page) || 0) + 1);
  });
}

async function apiGet(page, path) {
  await expect.poll(() => tokens.get(page) || '', { timeout: 30000 }).not.toBe('');
  const res = await page.request.get(`${API}/${path}`, { headers: { authorization: tokens.get(page), accept: 'application/json' } });
  expect(res.ok(), `GET ${path} → ${res.status()}`).toBeTruthy();
  return (await res.json()).data;
}

async function apiPost(page, path, data) {
  await expect.poll(() => tokens.get(page) || '', { timeout: 30000 }).not.toBe('');
  const res = await page.request.post(`${API}/${path}`, {
    headers: { authorization: tokens.get(page), accept: 'application/json', 'content-type': 'application/json' },
    data,
  });
  expect(res.ok(), `POST ${path} → ${res.status()}`).toBeTruthy();
  return (await res.json()).data;
}

/** Everything the duplication copies: event, timeslots, agendas, sponsor categories, table configuration, sponsors, delegates and counts. */
function getSnapshot(page, eventId) {
  return apiGet(page, `getEventForDuplication/${eventId}`);
}

/** Delegates of an event including each one's login username. */
async function getDelegateLogins(page, eventId) {
  const data = await apiPost(page, 'getDelegates?page=1', { eventId, searchKey: '', perPage: 100, all: false, include_unapproved: true });
  return data.data.data.map((d) => ({
    company: d.companyName.trim(),
    status: d.status,
    username: d.delegateUsers && d.delegateUsers.user ? d.delegateUsers.user.username : null,
  }));
}

async function newSession(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  trackAuth(page);
  trackDuplicateCalls(page);
  await login(page);
  return { context, page };
}

function rowFor(page, name) {
  return page.getByRole('row').filter({ has: page.getByRole('button', { name, exact: true }) });
}

async function gotoList(page, search = '') {
  const listed = page.waitForResponse((r) => /getMyEvents/.test(r.url()), { timeout: 45000 }).catch(() => null);
  await page.goto(LIST_PATH, { waitUntil: 'networkidle' });
  await listed;
  await expect(page.getByRole('heading', { name: 'All Events', level: 1 })).toBeVisible({ timeout: 45000 });
  if (search) {
    const searched = page.waitForResponse(
      (r) => /getMyEvents/.test(r.url()) && (r.request().postData() || '').includes(search),
      { timeout: 20000 },
    ).catch(() => null);
    await page.getByRole('searchbox', { name: 'Search Event Name' }).fill(search);
    await searched;
    await page.waitForLoadState('networkidle');
  }
}

let sourceId = 0;
async function resolveSourceId(page) {
  if (sourceId) return sourceId;
  await gotoList(page, SOURCE_NAME);
  const href = await rowFor(page, SOURCE_NAME).first().locator('a[href$="/duplicate"]').getAttribute('href');
  sourceId = Number(String(href).split('/')[3]);
  expect(sourceId).toBeGreaterThan(0);
  return sourceId;
}

function wizard(page) {
  return page.getByRole('main');
}

async function openWizard(page, id = sourceId) {
  await page.goto(`/organizer/events/${id}/duplicate`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Duplicate event', level: 1 })).toBeVisible({ timeout: 45000 });
  await expect(page.getByRole('textbox', { name: 'Event name' })).toBeVisible();
}

/** Picks the new range `monthsAhead` months out: day index `first` to day index `last` */
async function pickRange(page, { monthsAhead = 4, first = 9, last = 11 } = {}) {
  await page.getByRole('textbox', { name: 'Event date range' }).click();
  for (let i = 0; i < monthsAhead; i++) await page.getByRole('button', { name: 'Next Month' }).click();
  const days = page.locator('.react-datepicker__day:not(.react-datepicker__day--outside-month):not(.react-datepicker__day--disabled)');
  await days.nth(first).click();
  if (last !== null) await days.nth(last).click();
  await page.keyboard.press('Escape');
  return page.getByRole('textbox', { name: 'Event date range' }).inputValue();
}

async function clickNext(page) {
  await wizard(page).getByRole('button', { name: 'Next', exact: true }).click();
}

async function expectStep(page, heading) {
  await expect(wizard(page).getByRole('heading', { name: heading, level: 2 }).first()).toBeVisible({ timeout: 15000 });
}

async function fillDetails(page, name, range) {
  await page.getByRole('textbox', { name: 'Event name' }).fill(name);
  return pickRange(page, range);
}

/** Fills step 1 and walks the remaining steps with their defaults, stopping on Review. */
async function toReview(page, name, range) {
  await openWizard(page);
  await fillDetails(page, name, range);
  for (const step of ['Agendas', 'Delegates', 'Table formation', 'Review']) {
    await clickNext(page);
    await expectStep(page, step);
  }
}

/** Starts the duplication on the Review step and waits for the run to finish. Returns the new event id. */
async function startDuplication(page, created, name) {
  created.add(name);
  await wizard(page).getByRole('button', { name: 'Start duplication' }).click();
  return waitForRun(page);
}

async function waitForRun(page) {
  await expect(page).toHaveURL(/\/duplicate\/\d+$/, { timeout: 30000 });
  await expect(page.getByRole('heading', { name: 'Event created', level: 1 })).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(page.getByText('The copy finished successfully.')).toBeVisible();
  const href = await page.getByRole('link', { name: 'Open event' }).getAttribute('href');
  return Number(String(href).split('/').pop());
}

function cancelDialog(page) {
  return page.getByRole('dialog', { name: 'Cancel Event' });
}

async function cancelRow(page, row, reason) {
  await row.getByRole('button', { name: 'Cancel Event' }).click();
  await cancelDialog(page).getByRole('textbox', { name: 'Cancellation Reason' }).fill(reason);
  await cancelDialog(page).getByRole('button', { name: 'Confirm Cancellation' }).click();
  await expect(cancelDialog(page)).toBeHidden();
}

/** Events cannot be deleted, so every copy a test made is cancelled afterwards. Same-name copies are all cancelled. */
async function cancelCopies(page, created) {
  for (const name of [...created]) {
    for (let guard = 0; guard < 5; guard++) {
      await gotoList(page, name);
      const open = rowFor(page, name).filter({ has: page.getByRole('button', { name: 'Cancel Event' }) });
      if (!(await open.count())) break;
      await cancelRow(page, open.first(), 'PW duplicate test cleanup');
    }
    created.delete(name);
  }
}

const tableShape = (cfg) => cfg.tableTypes.map((t) => ({
  name: t.name, prefix: t.tableNamePrefix, fixed: t.isFixed, order: t.incrementalOrder, description: t.description,
  categories: t.sponsorCategories.map((c) => c.categoryName),
}));

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dayOffset(fromIso, toIso) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);
}

test.describe(`One2One Meet — Events: duplicate "${SOURCE_NAME}" (positive, negative, edge, concurrency)`, () => {
  test.describe.configure({ mode: 'default', timeout: 300 * 1000 });

  const created = new Set();

  test.beforeEach(async ({ page }) => {
    trackAuth(page);
    trackDuplicateCalls(page);
    await login(page);
    await resolveSourceId(page);
  });

  test.afterEach(async ({ page }) => {
    await cancelCopies(page, created);
  });

  test.describe('Positive', () => {
    test('full copy with the default choices matches the source, starts as a draft, and survives a reload', async ({ page }) => {
      const source = await getSnapshot(page, sourceId);
      const sourceLogins = await getDelegateLogins(page, sourceId);
      const name = uniqueName('full');

      await openWizard(page);
      await expect(page.getByText(`Copying “${SOURCE_NAME}”. Nothing is created until you start the duplication.`)).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Venue', exact: true })).toHaveValue(source.event.venue);
      await expect(page.getByRole('textbox', { name: 'Venue address' })).toHaveValue(source.event.venueAddress);
      await expect(page.getByRole('textbox', { name: 'Event email' })).toHaveValue(source.event.eventEmail);
      const range = await fillDetails(page, name);
      const [newStart, newEnd] = range.split(' - ');

      await clickNext(page);
      await expectStep(page, 'Agendas');
      await expect(page.getByRole('radio', { name: 'Copy agendas' })).toBeChecked();
      await expect(wizard(page).getByText(`source day 1 (${source.event.eventDate}) becomes ${newStart}`).first()).toBeVisible();
      await clickNext(page);
      await expect(page.getByRole('region', { name: 'Delegates' }).getByText(`${source.counts.delegates} of ${source.counts.delegates}`)).toBeVisible();
      await clickNext(page);
      await expectStep(page, 'Table formation');
      await clickNext(page);
      await expectStep(page, 'Review');
      await expect(wizard(page).getByText('Copied as-is')).toBeVisible();
      await expect(wizard(page).getByText(`${source.counts.delegates} of ${source.counts.delegates} delegates`)).toBeVisible();

      const newId = await startDuplication(page, created, name);
      expect(newId).not.toBe(sourceId);

      const copy = await getSnapshot(page, newId);
      expect(copy.event.eventName).toBe(name);
      expect(copy.event.eventDate).toBe(newStart);
      expect(copy.event.eventEndDate).toBe(newEnd);
      expect(copy.event.status).toBe('DRAFT');
      expect(copy.event.slug).not.toBe(source.event.slug);
      for (const key of ['timezone', 'venue', 'venueAddress', 'venueCity', 'venueCountry', 'eventEmail', 'eventContactNumber', 'eventWebsite', 'eventDescription']) {
        expect(copy.event[key], key).toEqual(source.event[key]);
      }
      expect(copy.event.settings).toEqual(source.event.settings);
      if (source.event.banner) {
        expect(copy.event.banner).toBeTruthy();
        expect(copy.event.banner.url).not.toBe(source.event.banner.url);
      }

      expect(copy.timeslots.map((t) => t.duration)).toEqual(source.timeslots.map((t) => t.duration));
      expect(copy.sponsorCategories.map((c) => c.categoryName)).toEqual(source.sponsorCategories.map((c) => c.categoryName));
      const sourceCatIds = source.sponsorCategories.map((c) => c.id);
      for (const c of copy.sponsorCategories) expect(sourceCatIds).not.toContain(c.id);

      const shift = dayOffset(source.event.eventDate, newStart);
      const span = dayOffset(newStart, newEnd);
      const expectedAgendas = source.agendas
        .filter((d) => dayOffset(source.event.eventDate, d.date) <= span)
        .map((d) => ({ date: addDays(d.date, shift), titles: d.agendas.map((a) => a.title), times: d.agendas.map((a) => [a.startTime.slice(11), a.endTime.slice(11)]) }));
      expect(copy.agendas.map((d) => ({ date: d.date, titles: d.agendas.map((a) => a.title), times: d.agendas.map((a) => [a.startTime.slice(11), a.endTime.slice(11)]) })))
        .toEqual(expectedAgendas);

      expect(copy.tableConfiguration.formationTypes.map((f) => f.type)).toEqual(source.tableConfiguration.formationTypes.map((f) => f.type));
      expect(tableShape(copy.tableConfiguration)).toEqual(tableShape(source.tableConfiguration));
      const copyCatIds = copy.sponsorCategories.map((c) => c.id);
      for (const t of copy.tableConfiguration.tableTypes) {
        for (const c of t.sponsorCategories) expect(copyCatIds, `table "${t.name}" must point at the copy's own category`).toContain(c.id);
      }

      expect(copy.delegates.map((d) => d.companyName).sort()).toEqual(source.delegates.map((d) => d.companyName).sort());
      expect(copy.delegates.every((d) => d.status === false)).toBe(true);
      expect(copy.counts).toEqual(source.counts);

      const copyLogins = await getDelegateLogins(page, newId);
      const usernames = copyLogins.map((d) => d.username);
      expect(usernames.every(Boolean)).toBe(true);
      expect(new Set(usernames).size).toBe(usernames.length);
      for (const u of usernames) expect(sourceLogins.map((d) => d.username)).not.toContain(u);

      await gotoList(page, name);
      await expect(rowFor(page, name)).toHaveCount(1);
      await expect(rowFor(page, name).getByRole('switch')).not.toBeChecked();
      await page.goto(`/organizer/events/${newId}`, { waitUntil: 'networkidle' });
      await page.reload({ waitUntil: 'networkidle' });
      const details = page.getByRole('main');
      await expect(details.getByRole('heading', { name, level: 1 })).toBeVisible({ timeout: 30000 });
      await expect(details.getByText('INACTIVE', { exact: true })).toBeVisible();
      await expect(details.getByText(source.event.venue, { exact: true })).toBeVisible();

      const after = await getSnapshot(page, sourceId);
      expect(after.event.status).toBe(source.event.status);
      expect(after.counts).toEqual(source.counts);
      expect((await getDelegateLogins(page, sourceId)).map((d) => [d.username, d.status]).sort())
        .toEqual(sourceLogins.map((d) => [d.username, d.status]).sort());
    });

    test('customised copy honours blank agendas, a removed delegate, edited details and an edited table formation', async ({ page }) => {
      const source = await getSnapshot(page, sourceId);
      const removed = source.delegates[source.delegates.length - 1].companyName.trim();
      const removedType = source.tableConfiguration.tableTypes.length > 2 ? source.tableConfiguration.tableTypes[source.tableConfiguration.tableTypes.length - 1].name : null;
      const name = uniqueName('custom');

      await openWizard(page);
      await fillDetails(page, name, { monthsAhead: 5 });
      await page.getByRole('textbox', { name: 'Venue', exact: true }).fill('PW Dup Venue');
      await page.getByRole('textbox', { name: 'Event website' }).fill('https://pw-dup.example.com');
      await page.getByRole('spinbutton', { name: /access window/ }).fill('5');
      await page.getByRole('spinbutton', { name: /Meetings per pair/ }).fill('3');
      await clickNext(page);

      await expectStep(page, 'Agendas');
      await page.getByRole('radio', { name: 'Start blank' }).check();
      await clickNext(page);

      const delegates = page.getByRole('region', { name: 'Delegates' });
      await delegates.getByRole('searchbox', { name: 'Search delegates' }).fill(removed);
      await delegates.getByRole('listitem').filter({ hasText: removed }).getByRole('button', { name: 'Remove' }).click();
      await expect(delegates.getByText('1 delegate will not be copied.')).toBeVisible();
      await delegates.getByRole('searchbox', { name: 'Search delegates' }).fill('');
      await expect(delegates.getByText(`${source.counts.delegates - 1} of ${source.counts.delegates}`)).toBeVisible();
      await clickNext(page);

      await expectStep(page, 'Table formation');
      if (removedType) {
        const tf = page.getByRole('region', { name: 'Table formation' });
        const index = source.tableConfiguration.tableTypes.length;
        await tf.locator('div')
          .filter({ has: page.getByRole('heading', { name: new RegExp(`^Table type ${index}\\b`) }) })
          .filter({ has: page.getByRole('button', { name: 'Remove' }) })
          .last()
          .getByRole('button', { name: 'Remove' })
          .click();
        await expect(tf.getByRole('heading', { name: new RegExp(`^Table type ${index}\\b`) })).toHaveCount(0);
      }
      await clickNext(page);

      await expectStep(page, 'Review');
      const review = wizard(page);
      await expect(review.getByText('Fresh start — no agendas copied')).toBeVisible();
      await expect(review.getByText(`${source.counts.delegates - 1} of ${source.counts.delegates} delegates`)).toBeVisible();
      await expect(review.getByText('1 removed')).toBeVisible();
      await expect(review.getByRole('definition').filter({ hasText: 'PW Dup Venue' })).toBeVisible();
      await expect(review.getByText('5 days after the event')).toBeVisible();
      if (removedType) await expect(review.getByText('The edited formation replaces the source formation.')).toBeVisible();

      const newId = await startDuplication(page, created, name);
      const copy = await getSnapshot(page, newId);
      expect(copy.event.venue).toBe('PW Dup Venue');
      expect(copy.event.eventWebsite).toBe('https://pw-dup.example.com');
      expect(copy.event.settings).toEqual({ maxBookingsPerPairPerWindow: 3, delegateAccessRemovalThreshold: 5 });
      expect(copy.agendas).toEqual([]);
      expect(copy.delegates.map((d) => d.companyName.trim())).not.toContain(removed);
      expect(copy.delegates).toHaveLength(source.delegates.length - 1);
      if (removedType) {
        expect(copy.tableConfiguration.tableTypes.map((t) => t.name)).not.toContain(removedType);
        expect(copy.tableConfiguration.tableTypes).toHaveLength(source.tableConfiguration.tableTypes.length - 1);
      }
      expect(copy.timeslots.map((t) => t.duration)).toEqual(source.timeslots.map((t) => t.duration));

      const after = await getSnapshot(page, sourceId);
      expect(after.event.venue).toBe(source.event.venue);
      expect(after.counts).toEqual(source.counts);
      expect(tableShape(after.tableConfiguration)).toEqual(tableShape(source.tableConfiguration));
    });

    test('a one-day copy is accepted and keeps only the agenda of day 1', async ({ page }) => {
      const source = await getSnapshot(page, sourceId);
      const name = uniqueName('oneday');
      await openWizard(page);
      await fillDetails(page, name, { monthsAhead: 6, first: 4, last: 4 });
      await expect(page.getByText(`1 day in the copy (source: ${source.event.dayCount})`)).toBeVisible();
      await clickNext(page);
      await expectStep(page, 'Agendas');
      await expect(wizard(page).getByText('Source days after day 1 are not copied.').first()).toBeVisible();
      for (const step of ['Delegates', 'Table formation', 'Review']) {
        await clickNext(page);
        await expectStep(page, step);
      }
      await expect(wizard(page).getByText(/ · 1 day$/)).toBeVisible();

      const newId = await startDuplication(page, created, name);
      const copy = await getSnapshot(page, newId);
      expect(copy.event.eventDate).toBe(copy.event.eventEndDate);
      const day1 = source.agendas.filter((d) => d.date === source.event.eventDate);
      expect(copy.agendas).toHaveLength(day1.length);
      expect(copy.agendas.flatMap((d) => d.agendas.map((a) => a.title))).toEqual(day1.flatMap((d) => d.agendas.map((a) => a.title)));
      for (const d of copy.agendas) expect(d.date).toBe(copy.event.eventDate);
    });
  });

  test.describe('Negative and boundary', () => {
    test.afterEach(async ({ page }) => {
      expect(dupCalls.get(page), 'a negative path must never start a duplication').toBe(0);
    });

    test('Next with nothing filled shows the required errors and keeps later steps locked', async ({ page }) => {
      await openWizard(page);
      for (const later of ['Agendas', 'Participants', 'Tables', 'Review']) {
        await expect(page.getByRole('button', { name: new RegExp(`Step \\d: ${later}`) })).toBeDisabled();
      }
      await expect(page.getByRole('textbox', { name: 'Event name' })).toHaveValue('');
      await expect(wizard(page).getByRole('button', { name: 'Back', exact: true })).toBeDisabled();
      await clickNext(page);
      await expect(page.getByText(MSG.nameRequired)).toBeVisible();
      await expect(page.getByText(MSG.startRequired)).toBeVisible();
      await expect(page.getByText(MSG.endRequired)).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Event name' })).toHaveAttribute('aria-invalid', 'true');
      await expectStep(page, 'Event details');
      await expect(page.getByRole('button', { name: 'Step 2: Agendas' })).toBeDisabled();
    });

    test('event name: whitespace and 256 characters are rejected, 255 characters is accepted', async ({ page }) => {
      await openWizard(page);
      await pickRange(page);

      await page.getByRole('textbox', { name: 'Event name' }).fill('     ');
      await clickNext(page);
      await expect(page.getByText(MSG.nameRequired)).toBeVisible();

      const base = `${NAME_PREFIX} len `;
      await page.getByRole('textbox', { name: 'Event name' }).fill(base + 'x'.repeat(256 - base.length));
      await clickNext(page);
      await expect(page.getByText(MSG.nameTooLong)).toBeVisible();
      await expectStep(page, 'Event details');

      await page.getByRole('textbox', { name: 'Event name' }).fill(base + 'x'.repeat(255 - base.length));
      await clickNext(page);
      await expectStep(page, 'Agendas');
    });

    test('blank venue fields, malformed email / website / phone and negative numbers are each rejected', async ({ page }) => {
      await openWizard(page);
      await fillDetails(page, uniqueName('invalid'));
      await page.getByRole('textbox', { name: 'Venue', exact: true }).fill('');
      await page.getByRole('textbox', { name: 'Venue address' }).fill('');
      await page.getByRole('textbox', { name: 'Event email' }).fill('not-an-email');
      await page.getByRole('textbox', { name: 'Event website' }).fill('notaurl');
      await page.getByRole('textbox', { name: 'Event contact number' }).fill('12');
      await page.getByRole('spinbutton', { name: /access window/ }).fill('-1');
      await page.getByRole('spinbutton', { name: /Meetings per pair/ }).fill('-3');
      await clickNext(page);
      for (const m of [MSG.venueRequired, MSG.addressRequired, MSG.invalidEmail, MSG.invalidWebsite, MSG.invalidPhone, MSG.positive, MSG.nonNegative]) {
        await expect(page.getByText(m, { exact: true })).toBeVisible();
      }
      await expectStep(page, 'Event details');

      await page.getByRole('textbox', { name: 'Event email' }).fill('');
      await clickNext(page);
      await expect(page.getByText(MSG.emailRequired)).toBeVisible();
      await page.getByRole('textbox', { name: 'Event email' }).fill('a@b');
      await clickNext(page);
      await expect(page.getByText(MSG.invalidEmail)).toBeVisible();
      await expectStep(page, 'Event details');
    });

    test('a start date without an end date is rejected; a name equal to the source is allowed with a login hint', async ({ page }) => {
      await openWizard(page);
      await page.getByRole('textbox', { name: 'Event name' }).fill(uniqueName('start-only'));
      expect(await pickRange(page, { last: null })).toMatch(/^\d{4}-\d{2}-\d{2} - $/);
      await clickNext(page);
      await expect(page.getByText(MSG.endRequired)).toBeVisible();
      await expect(page.getByText(MSG.startRequired)).toHaveCount(0);
      await expectStep(page, 'Event details');

      await openWizard(page);
      await expect(page.getByText(`Keeping this different from “${SOURCE_NAME}” avoids suffixed logins.`)).toBeVisible();
      await fillDetails(page, SOURCE_NAME);
      await clickNext(page);
      await expectStep(page, 'Agendas');
    });

    test('days before today cannot be picked and the calendar cannot go back before the current month', async ({ page }) => {
      await openWizard(page);
      await page.getByRole('textbox', { name: 'Event date range' }).click();
      await expect(page.getByRole('button', { name: 'Previous Month' })).toHaveCount(0);
      const today = new Date().getDate();
      const disabled = page.locator('.react-datepicker__day--disabled:not(.react-datepicker__day--outside-month)');
      await expect(disabled).toHaveCount(today - 1);
      if (today > 1) {
        await disabled.first().click({ force: true });
        await expect(page.getByRole('textbox', { name: 'Event date range' })).toHaveValue('');
      }
    });

    test('KNOWN BUG: a 1.5-day access window passes the wizard and is only rejected by the server after Start', async ({ page }) => {
      const name = uniqueName('decimal');
      await openWizard(page);
      await fillDetails(page, name);
      await page.getByRole('spinbutton', { name: /access window/ }).fill('1.5');
      for (const step of ['Agendas', 'Delegates', 'Table formation', 'Review']) {
        await clickNext(page);
        await expectStep(page, step);
      }
      await expect(wizard(page).getByText('1.5 days after the event')).toBeVisible();

      const statuses = [];
      page.on('response', (r) => { if (/\/duplicateEvent$/.test(r.url())) statuses.push(r.status()); });
      await wizard(page).getByRole('button', { name: 'Start duplication' }).click();

      await expectStep(page, 'Event details');
      await expect(page.getByText(MSG.serverInteger)).toBeVisible();
      await expect(page).not.toHaveURL(/\/duplicate\/\d+$/);
      await expect.poll(() => statuses.length, { timeout: 15000 }).toBe(2);
      expect(statuses, 'one click is sent twice (see the lost-response test)').toEqual([422, 422]);
      dupCalls.set(page, 0);
      await gotoList(page, name);
      await expect(rowFor(page, name)).toHaveCount(0);
    });

    test('table formation step rejects a blank prefix and a prefix that repeats another table type', async ({ page }) => {
      const source = await getSnapshot(page, sourceId);
      test.skip(source.tableConfiguration.tableTypes.length < 2, 'source needs at least two table types');
      await openWizard(page);
      await fillDetails(page, uniqueName('tables'));
      for (const step of ['Agendas', 'Delegates', 'Table formation']) {
        await clickNext(page);
        await expectStep(page, step);
      }
      const prefixes = page.getByRole('region', { name: 'Table formation' }).getByRole('textbox', { name: 'Table name prefix', exact: true });
      const firstPrefix = await prefixes.nth(0).inputValue();

      await prefixes.nth(1).fill('');
      await clickNext(page);
      await expect(page.getByText(MSG.prefixRequired)).toBeVisible();
      await expectStep(page, 'Table formation');

      await prefixes.nth(1).fill(firstPrefix);
      await clickNext(page);
      await expect(page.getByText(MSG.prefixUnique).first()).toBeVisible();
      await expectStep(page, 'Table formation');
      await expect(page.getByRole('button', { name: 'Step 5: Review' })).toBeDisabled();
    });

    test('participants step: search with no match, remove and undo', async ({ page }) => {
      const source = await getSnapshot(page, sourceId);
      test.skip(source.delegates.length === 0, 'source has no delegates');
      const total = source.delegates.length;
      const target = source.delegates[0].companyName.trim();

      await openWizard(page);
      await fillDetails(page, uniqueName('participants'));
      await clickNext(page);
      await clickNext(page);
      const delegates = page.getByRole('region', { name: 'Delegates' });
      await expect(delegates.getByText(`${total} of ${total}`)).toBeVisible();

      await delegates.getByRole('searchbox', { name: 'Search delegates' }).fill('zz-no-such-company-zz');
      await expect(delegates.getByText('No delegates match your search.')).toBeVisible();

      await delegates.getByRole('searchbox', { name: 'Search delegates' }).fill(target);
      await delegates.getByRole('listitem').filter({ hasText: target }).getByRole('button', { name: 'Remove' }).click();
      await expect(delegates.getByText(`${total - 1} of ${total}`)).toBeVisible();
      await expect(delegates.getByText('1 delegate will not be copied.')).toBeVisible();

      await delegates.getByRole('button', { name: 'Undo' }).click();
      await expect(delegates.getByText(`${total} of ${total}`)).toBeVisible();
      await expect(delegates.getByText('1 delegate will not be copied.')).toHaveCount(0);
      await delegates.getByRole('searchbox', { name: 'Search delegates' }).fill('');
      await expect(delegates.getByRole('button', { name: 'Remove' })).toHaveCount(total);
    });

    test('leaving from Review, or reloading mid-wizard, creates nothing', async ({ page }) => {
      const name = uniqueName('abandon');
      await toReview(page, name);
      await page.getByRole('button', { name: 'Back to events' }).click();
      await expect(page).toHaveURL(/\/organizer\/events$/);
      await gotoList(page, name);
      await expect(rowFor(page, name)).toHaveCount(0);

      await openWizard(page);
      await fillDetails(page, name);
      await clickNext(page);
      await clickNext(page);
      await expectStep(page, 'Delegates');
      await page.reload({ waitUntil: 'networkidle' });
      await expectStep(page, 'Event details');
      await expect(page.getByRole('textbox', { name: 'Event name' })).toHaveValue('');
      await gotoList(page, name);
      await expect(rowFor(page, name)).toHaveCount(0);
    });

    test('a missing source event and a missing or foreign duplication run show a clear error', async ({ page }) => {
      await page.goto('/organizer/events/99999999/duplicate', { waitUntil: 'networkidle' });
      await expect(page.getByText('Failed to load the event')).toBeVisible({ timeout: 30000 });
      await expect(page.getByText('Go to Events')).toBeVisible();

      for (const runId of [99999999, 1]) {
        await page.goto(`/organizer/events/${sourceId}/duplicate/${runId}`, { waitUntil: 'networkidle' });
        await expect(page.getByText('Duplication not found.')).toBeVisible({ timeout: 30000 });
        await expect(page.getByRole('button', { name: 'Back to Events' })).toBeVisible();
      }
    });

    test('going back to step 1 and changing the dates updates the agenda mapping and the review', async ({ page }) => {
      const source = await getSnapshot(page, sourceId);
      await openWizard(page);
      const first = (await fillDetails(page, uniqueName('redate'))).split(' - ')[0];
      await clickNext(page);
      await expect(wizard(page).getByText(`becomes ${first}`).first()).toBeVisible();

      await page.getByRole('button', { name: 'Step 1: Event details' }).click();
      await expectStep(page, 'Event details');
      const [second, secondEnd] = (await pickRange(page, { monthsAhead: 5, first: 2, last: 3 })).split(' - ');
      expect(second).not.toBe(first);
      await clickNext(page);
      await expect(wizard(page).getByText(`source day 1 (${source.event.eventDate}) becomes ${second}`).first()).toBeVisible();
      for (const step of ['Delegates', 'Table formation', 'Review']) {
        await clickNext(page);
        await expectStep(page, step);
      }
      await expect(wizard(page).getByText(`${second} to ${secondEnd} · 2 days`)).toBeVisible();
    });
  });

  test.describe('Concurrency', () => {
    test('double-clicking Start duplication sends one request and creates one event', async ({ page }) => {
      const name = uniqueName('dblclick');
      await toReview(page, name);
      created.add(name);
      await wizard(page).getByRole('button', { name: 'Start duplication' }).dblclick();
      await waitForRun(page);
      expect(dupCalls.get(page)).toBe(1);
      await gotoList(page, name);
      await expect(rowFor(page, name)).toHaveCount(1);
    });

    test('KNOWN BUG: when the first Start response is lost, the app silently resends with a new idempotency key and two copies are created', async ({ page }) => {
      const name = uniqueName('lostresp');
      const keys = [];
      let dropFirst = true;
      await page.route(/\/duplicateEvent$/, async (route) => {
        keys.push(route.request().headers()['idempotency-key']);
        const res = await route.fetch();
        if (dropFirst) {
          dropFirst = false;
          await route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"Service Unavailable"}' });
        } else {
          await route.fulfill({ response: res });
        }
      });

      await toReview(page, name);
      created.add(name);
      await wizard(page).getByRole('button', { name: 'Start duplication' }).click();
      await waitForRun(page);
      await page.unroute(/\/duplicateEvent$/);

      expect(keys).toHaveLength(2);
      expect(keys[0]).not.toBe(keys[1]);
      await gotoList(page, name);
      await expect(rowFor(page, name)).toHaveCount(2);
    });

    test('two organizers duplicating with the same name at the same moment get two complete copies with unique logins', async ({ page, browser }) => {
      const source = await getSnapshot(page, sourceId);
      const a = await newSession(browser);
      const b = await newSession(browser);
      const name = uniqueName('race-same');
      try {
        await Promise.all([toReview(a.page, name), toReview(b.page, name)]);
        created.add(name);
        await Promise.all([
          a.page.getByRole('main').getByRole('button', { name: 'Start duplication' }).click(),
          b.page.getByRole('main').getByRole('button', { name: 'Start duplication' }).click(),
        ]);
        const [idA, idB] = await Promise.all([waitForRun(a.page), waitForRun(b.page)]);
        expect(idA).not.toBe(idB);

        const [copyA, copyB] = await Promise.all([getSnapshot(page, idA), getSnapshot(page, idB)]);
        for (const copy of [copyA, copyB]) {
          expect(copy.event.eventName).toBe(name);
          expect(copy.counts).toEqual(source.counts);
          expect(tableShape(copy.tableConfiguration)).toEqual(tableShape(source.tableConfiguration));
        }
        expect(copyA.event.slug).not.toBe(copyB.event.slug);

        const logins = [...await getDelegateLogins(page, idA), ...await getDelegateLogins(page, idB)].map((d) => d.username);
        expect(logins).toHaveLength(source.counts.delegates * 2);
        expect(new Set(logins).size, `usernames must not collide: ${logins.join(', ')}`).toBe(logins.length);

        await gotoList(page, name);
        await expect(rowFor(page, name)).toHaveCount(2);
      } finally {
        await a.context.close();
        await b.context.close();
      }
    });

    test('two organizers duplicating with different names at the same moment both finish and the source is untouched', async ({ page, browser }) => {
      const source = await getSnapshot(page, sourceId);
      const sourceLogins = await getDelegateLogins(page, sourceId);
      const a = await newSession(browser);
      const b = await newSession(browser);
      const nameA = uniqueName('race-a');
      const nameB = uniqueName('race-b');
      try {
        await Promise.all([toReview(a.page, nameA), toReview(b.page, nameB, { monthsAhead: 5 })]);
        const [idA, idB] = await Promise.all([startDuplication(a.page, created, nameA), startDuplication(b.page, created, nameB)]);

        const [copyA, copyB] = await Promise.all([getSnapshot(page, idA), getSnapshot(page, idB)]);
        expect(copyA.event.eventName).toBe(nameA);
        expect(copyB.event.eventName).toBe(nameB);
        for (const copy of [copyA, copyB]) {
          expect(copy.counts).toEqual(source.counts);
          expect(copy.delegates.map((d) => d.companyName).sort()).toEqual(source.delegates.map((d) => d.companyName).sort());
          expect(copy.agendas.flatMap((d) => d.agendas.map((x) => x.title))).toEqual(source.agendas.flatMap((d) => d.agendas.map((x) => x.title)));
        }
        const delegateIdsA = copyA.delegates.map((d) => d.id);
        for (const d of copyB.delegates) expect(delegateIdsA).not.toContain(d.id);

        const after = await getSnapshot(page, sourceId);
        expect(after.counts).toEqual(source.counts);
        expect(after.event.status).toBe(source.event.status);
        expect((await getDelegateLogins(page, sourceId)).map((d) => [d.username, d.status]).sort())
          .toEqual(sourceLogins.map((d) => [d.username, d.status]).sort());
      } finally {
        await a.context.close();
        await b.context.close();
      }
    });

    test('cancelling the source while its duplication is running: the copy still completes and the cancel persists', async ({ page, browser }) => {
      const baseName = uniqueName('race-src');
      await toReview(page, baseName);
      const baseId = await startDuplication(page, created, baseName);
      const base = await getSnapshot(page, baseId);

      const a = await newSession(browser);
      const b = await newSession(browser);
      const childName = uniqueName('race-child');
      try {
        await openWizard(a.page, baseId);
        await fillDetails(a.page, childName, { monthsAhead: 7 });
        for (const step of ['Agendas', 'Delegates', 'Table formation', 'Review']) {
          await clickNext(a.page);
          await expectStep(a.page, step);
        }
        await gotoList(b.page, baseName);
        const baseRow = rowFor(b.page, baseName);
        await baseRow.getByRole('button', { name: 'Cancel Event' }).click();
        await cancelDialog(b.page).getByRole('textbox', { name: 'Cancellation Reason' }).fill('PW cancel during duplication');

        created.add(childName);
        await Promise.all([
          a.page.getByRole('main').getByRole('button', { name: 'Start duplication' }).click(),
          cancelDialog(b.page).getByRole('button', { name: 'Confirm Cancellation' }).click(),
        ]);
        await expect(cancelDialog(b.page)).toBeHidden();
        const childId = await waitForRun(a.page);

        const child = await getSnapshot(page, childId);
        expect(child.event.eventName).toBe(childName);
        expect(child.event.status).toBe('DRAFT');
        expect(child.counts).toEqual(base.counts);
        expect(child.delegates.every((d) => d.status === false)).toBe(true);

        expect((await getSnapshot(page, baseId)).event.status).toBe('CANCELLED');
        await gotoList(page, baseName);
        await expect(rowFor(page, baseName).getByRole('button', { name: 'Cancel Event' })).toHaveCount(0);
      } finally {
        await a.context.close();
        await b.context.close();
      }
    });
  });
});
