// @ts-check
const { test, expect } = require('@playwright/test');
const { login, selectEvent, newOrganizerSession, uniqueSuffix } = require('./utils/organizer');
const { openComboboxByPlaceholder } = require('./utils/dropdowns');

test.use({ storageState: { cookies: [], origins: [] } });

const LIST_PATH = '/organizer/delegates';
const ADD_PATH = '/organizer/delegates/add';
const COMPANY_PREFIX = 'PW DlgCrud';
const ACCESS_TYPE = 'Individual Access';
const COUNTRY = 'Nepal';

const MSG = {
  created: 'Delegate created successfully',
  updated: /Delegate updated successfully/,
  deleted: 'Delegate deleted successfully',
  companyRequired: 'Company name is required',
  invalidWebsite: 'Invalid website URL',
  invalidEmail: 'Invalid email address',
};

/** All test delegates use reserved @example.com addresses (RFC 2606) so no real mailbox is ever contacted. */
function testDelegate(label) {
  const id = uniqueSuffix();
  return {
    company: `${COMPANY_PREFIX} ${label} ${id}`,
    first: 'Pw',
    last: `Tester${id.replace(/\D/g, '').slice(-5)}`,
    email: `pw.dlgcrud.${id}@example.com`,
  };
}

async function searchFor(page, text) {
  const responded = page.waitForResponse(
    (r) => r.request().method() === 'POST' && /delegate/i.test(r.url()) && (r.request().postData() || '').includes(text),
    { timeout: 20000 },
  ).catch(() => null);
  await page.getByRole('searchbox', { name: 'Search delegates' }).fill(text);
  await responded;
  await page.waitForLoadState('networkidle');
}

async function gotoList(page, search = '') {
  await page.goto(LIST_PATH, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'All Delegates', level: 1 })).toBeVisible({ timeout: 45 * 1000 });
  await expect(page.getByText(/Showing \d+ to \d+ of \d+ results|No delegates/i).first()).toBeVisible({ timeout: 45 * 1000 });
  if (search) await searchFor(page, search);
}

function rowFor(page, company) {
  return page.getByRole('row').filter({ has: page.getByRole('cell', { name: company, exact: true }) });
}

async function openAddForm(page) {
  await page.goto(ADD_PATH, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Add New Delegate' })).toBeVisible({ timeout: 45 * 1000 });
}

async function fillRequired(page, d) {
  await page.getByLabel('Company Name', { exact: false }).fill(d.company);
  await openComboboxByPlaceholder(page, 'Select access type');
  await page.locator('.react-select__menu').getByText(ACCESS_TYPE, { exact: true }).click();
  const country = page.getByLabel('Select Country', { exact: true });
  await country.click();
  await country.fill(COUNTRY);
  await page.locator('.react-select__menu').getByText(COUNTRY, { exact: true }).click();
  await page.getByPlaceholder('Enter first name').fill(d.first);
  await page.getByPlaceholder('Enter last name').fill(d.last);
  await page.getByPlaceholder('Enter contact email').fill(d.email);
}

function createButton(page) {
  return page.getByRole('button', { name: 'Create Delegate' });
}

async function createDelegate(page, d) {
  await openAddForm(page);
  await fillRequired(page, d);
  await createButton(page).click();
  await expect(page.getByText(MSG.created)).toBeVisible({ timeout: 30000 });
  await page.waitForURL(`**${LIST_PATH}`);
}

async function openEdit(page, company) {
  await gotoList(page, company);
  await rowFor(page, company).getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Edit Delegate' })).toBeVisible({ timeout: 30000 });
}

async function deleteRow(page, row) {
  await row.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Delete Delegate' });
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(dialog).toBeHidden();
}

async function removeTestDelegates(page) {
  await gotoList(page, COMPANY_PREFIX);
  const rows = page.getByRole('row').filter({ hasText: COMPANY_PREFIX });
  for (let guard = 0; guard < 40 && (await rows.count()); guard++) {
    await deleteRow(page, rows.first());
    await gotoList(page, COMPANY_PREFIX);
  }
}

async function totalCount(page) {
  return parseInt(await page.getByText(/^\d+ total number of Delegates$/).innerText(), 10);
}

test.describe('One2One Meet — Delegates (CRUD, validation, concurrency)', () => {
  test.describe.configure({ timeout: 240 * 1000 });

  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
  });

  test.describe('Read & UI', () => {
    test('list shows the count, search, bulk actions, columns and row actions', async ({ page }) => {
      await gotoList(page);
      await expect(page.getByText(/^\d+ total number of Delegates$/)).toBeVisible();
      for (const button of ['Bulk Import', 'Add New']) {
        await expect(page.getByRole('button', { name: button })).toBeVisible();
      }
      await expect(page.getByRole('button', { name: /^Approve All \(\d+\)$/ })).toBeVisible();
      for (const header of ['S No.', 'Company', 'Type', 'Username', 'Participants', 'Countries', 'Status', 'Actions']) {
        await expect(page.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
      }
      const firstRow = page.getByRole('row').nth(1);
      for (const action of ['View', 'Edit', 'Delete']) {
        await expect(firstRow.getByRole('button', { name: action })).toBeVisible();
      }
    });

    test('search with no match shows no delegate rows', async ({ page }) => {
      await gotoList(page, `zz-no-such-delegate-${uniqueSuffix()}`);
      await expect(page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Edit' }) })).toHaveCount(0);
    });

    test('Add form starts with Create disabled and the new delegate set to Inactive', async ({ page }) => {
      await openAddForm(page);
      await expect(createButton(page)).toBeDisabled();
      await expect(page.getByRole('main').getByText('Inactive', { exact: true })).toBeVisible();
      await expect(page.getByRole('checkbox', { name: 'Primary Participant' })).toBeChecked();
    });

    test('Cancel on the Add form saves nothing', async ({ page }) => {
      const d = testDelegate('cancel');
      await openAddForm(page);
      await fillRequired(page, d);

      await page.getByRole('button', { name: 'Cancel' }).click();

      await gotoList(page, d.company);
      await expect(rowFor(page, d.company)).toHaveCount(0);
    });
  });

  test.describe('Negative & boundary', () => {
    test.beforeEach(async ({ page }) => {
      await openAddForm(page);
    });

    for (const [placeholder, message] of [
      ['Enter first name', 'Participant 1: First name is required'],
      ['Enter last name', 'Participant 1: Last name is required'],
      ['Enter contact email', 'Participant 1: Contact email is required'],
    ]) {
      test(`submitting without "${placeholder.replace('Enter ', '')}" shows "${message}" and saves nothing`, async ({ page }) => {
        const d = testDelegate('required');
        await fillRequired(page, d);
        await page.getByPlaceholder(placeholder).fill('');

        await createButton(page).click();

        await expect(page.getByText(message)).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`${ADD_PATH}$`));
        await gotoList(page, d.company);
        await expect(rowFor(page, d.company)).toHaveCount(0);
      });
    }

    test('a whitespace-only company name is rejected', async ({ page }) => {
      await fillRequired(page, { ...testDelegate('ws'), company: '    ' });
      await expect(page.getByText(MSG.companyRequired)).toBeVisible();
      await expect(createButton(page)).toBeDisabled();
    });

    test('an invalid company website is rejected', async ({ page }) => {
      await fillRequired(page, testDelegate('web'));
      await page.getByRole('textbox', { name: 'Company Website' }).fill('notaurl');
      await expect(page.getByText(MSG.invalidWebsite)).toBeVisible();
      await expect(createButton(page)).toBeDisabled();
    });

    test('an invalid company email is rejected', async ({ page }) => {
      await fillRequired(page, testDelegate('cemail'));
      await page.getByRole('textbox', { name: 'Company Email' }).fill('bad@');
      await expect(page.getByText(MSG.invalidEmail)).toBeVisible();
      await expect(createButton(page)).toBeDisabled();
    });

    test('an invalid participant email is blocked by the browser and nothing is sent', async ({ page }) => {
      const d = { ...testDelegate('pemail'), email: 'not-an-email' };
      await fillRequired(page, d);
      let posted = false;
      page.on('request', (r) => { if (r.method() === 'POST' && /addDelegate|createDelegate|storeDelegate/i.test(r.url())) posted = true; });

      await createButton(page).click();

      const validity = await page.getByPlaceholder('Enter contact email').evaluate((el) => /** @type {HTMLInputElement} */ (el).validity.valid);
      expect(validity).toBe(false);
      await expect(page).toHaveURL(new RegExp(`${ADD_PATH}$`));
      await page.waitForTimeout(1500);
      expect(posted).toBe(false);
    });

    test('KNOWN BUG: a 300-character company name returns a 500 and shows the raw SQL error to the user', async ({ page }) => {
      await fillRequired(page, { ...testDelegate('long'), company: `${COMPANY_PREFIX} long `.padEnd(300, 'L') });
      await createButton(page).click();

      await expect(page.getByText(/SQLSTATE\[22001\].*value too long/)).toBeVisible({ timeout: 30000 });
      await expect(page).toHaveURL(new RegExp(`${ADD_PATH}$`));
    });
  });

  test.describe('CRUD lifecycle & data integrity', () => {
    test.describe.configure({ mode: 'default' });

    test.afterEach(async ({ page }) => {
      await removeTestDelegates(page);
    });

    test('create → read (list + detail) → update → delete, persisted across reloads, with the count kept in step', async ({ page }) => {
      const d = testDelegate('crud');
      const renamed = `${COMPANY_PREFIX} crud-renamed ${uniqueSuffix()}`;
      await gotoList(page);
      const before = await totalCount(page);

      await createDelegate(page, d);

      await gotoList(page);
      expect(await totalCount(page)).toBe(before + 1);
      await searchFor(page, d.company);
      const row = rowFor(page, d.company);
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('INDIVIDUAL (1)');
      await expect(row).toContainText(`${d.first} ${d.last}`);
      await expect(row).toContainText(COUNTRY);

      await row.getByRole('button', { name: 'View' }).click();
      await expect(page.getByRole('heading', { name: 'Delegate Details' })).toBeVisible();
      const details = page.getByRole('main');
      await expect(details.getByText(`Company: ${d.company}`)).toBeVisible();
      await expect(details.getByText(/Individual Access/)).toBeVisible();
      await expect(details.getByText(`${d.first} ${d.last}`)).toBeVisible();

      await openEdit(page, d.company);
      await expect(page.getByLabel('Company Name', { exact: false })).toHaveValue(d.company);
      await expect(page.getByPlaceholder('Enter contact email')).toHaveValue(d.email);
      await page.getByLabel('Company Name', { exact: false }).fill(renamed);
      await page.getByRole('textbox', { name: 'Company Address' }).fill('PW Street 1');
      await page.getByRole('textbox', { name: 'Company Website' }).fill('https://example.com');
      await page.getByPlaceholder('Enter first name').fill('Edited');
      await page.getByPlaceholder('Enter designation').fill('QA Lead');
      await page.getByRole('button', { name: 'Update Delegate' }).click();
      await expect(page.getByText(MSG.updated)).toBeVisible({ timeout: 30000 });

      await gotoList(page, COMPANY_PREFIX);
      await expect(rowFor(page, d.company)).toHaveCount(0);
      const renamedRow = rowFor(page, renamed);
      await expect(renamedRow).toHaveCount(1);
      await expect(renamedRow).toContainText(`Edited ${d.last}`);
      await renamedRow.getByRole('button', { name: 'View' }).click();
      await expect(page.getByRole('main').getByText('PW Street 1')).toBeVisible();
      await expect(page.getByRole('main').getByText('https://example.com')).toBeVisible();

      await gotoList(page, renamed);
      await deleteRow(page, rowFor(page, renamed));
      await expect(page.getByText(MSG.deleted)).toBeVisible();
      await gotoList(page);
      expect(await totalCount(page)).toBe(before);
      await searchFor(page, renamed);
      await expect(rowFor(page, renamed)).toHaveCount(0);
    });

    test('each new delegate gets its own username, even with a duplicate company name', async ({ page }) => {
      const d = testDelegate('dup-company');
      await createDelegate(page, d);
      await createDelegate(page, { ...testDelegate('dup-company-2'), company: d.company });

      await gotoList(page, d.company);
      const rows = rowFor(page, d.company);
      await expect(rows).toHaveCount(2);
      const usernames = await rows.locator('td:nth-child(7)').allInnerTexts();
      expect(new Set(usernames.map((u) => u.trim())).size).toBe(2);
    });

    test('KNOWN ISSUE: two delegates can be created with the same participant contact email', async ({ page }) => {
      const first = testDelegate('dup-email-a');
      const second = { ...testDelegate('dup-email-b'), email: first.email };

      await createDelegate(page, first);
      await createDelegate(page, second);

      await gotoList(page, COMPANY_PREFIX);
      await expect(rowFor(page, first.company)).toHaveCount(1);
      await expect(rowFor(page, second.company)).toHaveCount(1);
    });

    test('HTML in the company name is shown as plain text', async ({ page }) => {
      const d = { ...testDelegate('html'), company: `${COMPANY_PREFIX} html ${uniqueSuffix()} <b>x</b> & "q"` };
      await createDelegate(page, d);

      await gotoList(page, d.company.slice(0, 30));
      const row = rowFor(page, d.company);
      await expect(row).toHaveCount(1);
      await expect(row.locator('b')).toHaveCount(0);
    });

    test('editing with an empty company name is blocked and the original is kept', async ({ page }) => {
      const d = testDelegate('edit-empty');
      await createDelegate(page, d);
      await openEdit(page, d.company);

      await page.getByLabel('Company Name', { exact: false }).fill('');
      await expect(page.getByText(MSG.companyRequired)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Update Delegate' })).toBeDisabled();

      await gotoList(page, d.company);
      await expect(rowFor(page, d.company)).toHaveCount(1);
    });

    test('Cancel on the Edit form discards changes', async ({ page }) => {
      const d = testDelegate('edit-cancel');
      await createDelegate(page, d);
      await openEdit(page, d.company);

      await page.getByLabel('Company Name', { exact: false }).fill(`${d.company} never saved`);
      await page.getByRole('button', { name: 'Cancel' }).click();

      await gotoList(page, COMPANY_PREFIX);
      await expect(rowFor(page, d.company)).toHaveCount(1);
      await expect(rowFor(page, `${d.company} never saved`)).toHaveCount(0);
    });

    test('cancelling the delete confirmation keeps the delegate', async ({ page }) => {
      const d = testDelegate('keep');
      await createDelegate(page, d);
      await gotoList(page, d.company);

      await rowFor(page, d.company).getByRole('button', { name: 'Delete' }).click();
      const dialog = page.getByRole('dialog').filter({ hasText: 'Delete Delegate' });
      await expect(dialog).toContainText('This action cannot be undone.');
      await dialog.getByRole('button', { name: 'Cancel' }).click();

      await gotoList(page, d.company);
      await expect(rowFor(page, d.company)).toHaveCount(1);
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

      test('two organizers creating delegates with the same company at the same time get distinct usernames', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const company = `${COMPANY_PREFIX} race-create ${uniqueSuffix()}`;
        const da = { ...testDelegate('race-a'), company };
        const db = { ...testDelegate('race-b'), company };

        await Promise.all([[a, da], [b, db]].map(async ([p, d]) => {
          await openAddForm(p);
          await fillRequired(p, d);
        }));
        await Promise.all([createButton(a).click(), createButton(b).click()]);
        await Promise.all([a, b].map((p) => expect(p.getByText(MSG.created)).toBeVisible({ timeout: 30000 })));

        await gotoList(page, company);
        const rows = rowFor(page, company);
        await expect(rows).toHaveCount(2);
        const usernames = (await rows.locator('td:nth-child(7)').allInnerTexts()).map((u) => u.trim());
        expect(new Set(usernames).size, `usernames: ${usernames.join(', ')}`).toBe(2);
      });

      test('two organizers creating different delegates at the same time both persist', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const da = testDelegate('race-diff-a');
        const db = testDelegate('race-diff-b');

        await Promise.all([createDelegate(a, da), createDelegate(b, db)]);

        await gotoList(page, COMPANY_PREFIX);
        await expect(rowFor(page, da.company)).toHaveCount(1);
        await expect(rowFor(page, db.company)).toHaveCount(1);
      });

      test('two organizers editing the same delegate at the same time leave one consistent record', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const d = testDelegate('race-edit');
        const nameA = `${COMPANY_PREFIX} race-edit-a ${uniqueSuffix()}`;
        const nameB = `${COMPANY_PREFIX} race-edit-b ${uniqueSuffix()}`;
        await createDelegate(page, d);

        await Promise.all([a, b].map((p) => openEdit(p, d.company)));
        await a.getByLabel('Company Name', { exact: false }).fill(nameA);
        await a.getByPlaceholder('Enter designation').fill('Designation A');
        await b.getByLabel('Company Name', { exact: false }).fill(nameB);
        await b.getByPlaceholder('Enter designation').fill('Designation B');
        await Promise.all([a, b].map((p) => p.getByRole('button', { name: 'Update Delegate' }).click()));
        await Promise.all([a, b].map((p) => expect(p.getByText(MSG.updated)).toBeVisible({ timeout: 30000 })));

        await gotoList(page, COMPANY_PREFIX);
        await expect(rowFor(page, d.company)).toHaveCount(0);
        const survivors = page.getByRole('row').filter({ hasText: /race-edit-(a|b)/ });
        await expect(survivors).toHaveCount(1);
      });

      test('two organizers deleting the same delegate at the same time end with it gone', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const d = testDelegate('race-delete');
        await createDelegate(page, d);

        await Promise.all([a, b].map(async (p) => {
          await gotoList(p, d.company);
          await rowFor(p, d.company).getByRole('button', { name: 'Delete' }).click();
        }));
        await Promise.all([a, b].map((p) => p.getByRole('dialog').filter({ hasText: 'Delete Delegate' }).getByRole('button', { name: 'Delete' }).click()));

        for (const viewer of [a, b, page]) {
          await gotoList(viewer, d.company);
          await expect(rowFor(viewer, d.company)).toHaveCount(0);
        }
      });

      test('saving an edit after another organizer deleted the delegate does not recreate it', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const d = testDelegate('stale-edit');
        const staleName = `${COMPANY_PREFIX} stale-edit-new ${uniqueSuffix()}`;
        await createDelegate(page, d);

        await openEdit(b, d.company);
        await gotoList(a, d.company);
        await deleteRow(a, rowFor(a, d.company));
        await expect(a.getByText(MSG.deleted)).toBeVisible();

        await b.getByLabel('Company Name', { exact: false }).fill(staleName);
        await b.getByRole('button', { name: 'Update Delegate' }).click();
        await b.waitForLoadState('networkidle');

        await gotoList(page, COMPANY_PREFIX);
        await expect(rowFor(page, d.company)).toHaveCount(0);
        await expect(rowFor(page, staleName)).toHaveCount(0);
      });
    });
  });
});
