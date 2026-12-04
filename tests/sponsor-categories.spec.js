// @ts-check
const { test, expect } = require('@playwright/test');
const { login, selectEvent, newOrganizerSession, uniqueSuffix } = require('./utils/organizer');

test.use({ storageState: { cookies: [], origins: [] } });

const LIST_PATH = '/organizer/sponsor-categories';
const NAME_PREFIX = 'PW SCat';
const NAME_MAX = 255;
const HIERARCHIES = ['First', 'Second', 'Third', 'Fourth', 'Fifth'];
const DISPLAYS = ['Small', 'Medium', 'Large'];
const COL = { name: 1, hierarchy: 2, display: 3 };

const MSG = {
  created: 'Sponsor category created successfully',
  updated: 'Sponsor category updated successfully',
  deleted: 'Sponsor category deleted successfully',
  promote: 'Promote status updated successfully',
  exists: 'Sponsor category already exists',
  required: 'Category name is required',
  tooLong: `The category name field must not be greater than ${NAME_MAX} characters.`,
};

function uniqueName(label) {
  return `${NAME_PREFIX} ${label} ${uniqueSuffix()}`;
}

async function gotoList(page, search = '') {
  await page.goto(LIST_PATH, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Sponsor Category', level: 1 })).toBeVisible({ timeout: 45 * 1000 });
  if (search) await searchFor(page, search);
}

async function searchFor(page, text) {
  const responded = page.waitForResponse((r) => r.url().includes('getSponsorCategories'), { timeout: 15000 }).catch(() => null);
  await page.getByPlaceholder('Search category name').fill(text);
  await responded;
  await page.waitForLoadState('networkidle');
}

function rowFor(page, name) {
  return page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
}

async function openAddForm(page) {
  await page.getByRole('button', { name: 'Add Sponsor Category' }).click();
  await expect(page.getByRole('heading', { name: 'Add Sponsor Category', level: 1 })).toBeVisible();
}

async function chooseOption(page, comboboxName, option) {
  await page.getByRole('combobox', { name: comboboxName }).click({ force: true });
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function fillForm(page, { name, hierarchy, display, promote }) {
  if (name !== undefined) await page.getByRole('textbox', { name: 'Category Name' }).fill(name);
  if (hierarchy) await chooseOption(page, 'Select Hierarchy', hierarchy);
  if (display) await chooseOption(page, 'Select Display', display);
  if (promote !== undefined) await page.getByRole('main').getByRole('switch').setChecked(promote);
}

async function submitAdd(page) {
  await page.getByRole('main').getByRole('button', { name: 'Add Sponsor Category' }).click();
}

async function createCategory(page, fields) {
  await gotoList(page);
  await openAddForm(page);
  await fillForm(page, fields);
  await submitAdd(page);
  await expect(page.getByText(MSG.created)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${LIST_PATH}$`));
}

async function deleteRow(page, row) {
  await row.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Sponsor Category' });
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(dialog).toBeHidden();
}

async function removeTestCategories(page) {
  await gotoList(page, NAME_PREFIX);
  const rows = page.getByRole('row').filter({ hasText: NAME_PREFIX });
  for (let guard = 0; guard < 50 && (await rows.count()); guard++) {
    await deleteRow(page, rows.first());
    await gotoList(page, NAME_PREFIX);
  }
}

test.describe('One2One Meet — Sponsor Categories (CRUD, validation, concurrency)', () => {
  test.describe.configure({ timeout: 180 * 1000 });

  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
  });

  test.describe('Read & UI', () => {
    test.beforeEach(async ({ page }) => {
      await gotoList(page);
    });

    test('list shows the total count, search, columns and row actions', async ({ page }) => {
      await expect(page.getByText(/^\d+ total number of sponsor category$/)).toBeVisible();
      await expect(page.getByPlaceholder('Search category name')).toBeVisible();
      for (const header of ['S No.', 'Category Name', 'Hierarchy', 'Display', 'Promote', 'Actions']) {
        await expect(page.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
      }
      const firstRow = page.getByRole('row').nth(1);
      for (const action of ['View', 'Edit', 'Delete']) {
        await expect(firstRow.getByRole('button', { name: action })).toBeVisible();
      }
      await expect(firstRow.getByRole('switch')).toBeVisible();
    });

    test('Add form defaults to hierarchy First, display Small and promote off', async ({ page }) => {
      await openAddForm(page);
      const main = page.getByRole('main');
      await expect(main.getByRole('textbox', { name: 'Category Name' })).toHaveValue('');
      await expect(main.getByText('First', { exact: true })).toBeVisible();
      await expect(main.getByText('Small', { exact: true })).toBeVisible();
      await expect(main.getByRole('switch')).not.toBeChecked();
    });

    test('Hierarchy and Display offer exactly the documented options', async ({ page }) => {
      await openAddForm(page);

      await page.getByRole('combobox', { name: 'Select Hierarchy' }).click({ force: true });
      await expect(page.getByRole('option')).toHaveText(HIERARCHIES);
      await page.keyboard.press('Escape');

      await page.getByRole('combobox', { name: 'Select Display' }).click({ force: true });
      await expect(page.getByRole('option')).toHaveText(DISPLAYS);
    });

    test('search with no match shows no category rows', async ({ page }) => {
      await searchFor(page, `zz-no-such-category-${uniqueSuffix()}`);
      await expect(page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Edit' }) })).toHaveCount(0);
    });

    test('Cancel on the Add form returns to the list without creating anything', async ({ page }) => {
      const name = uniqueName('cancel');
      await openAddForm(page);
      await fillForm(page, { name });

      await page.getByRole('button', { name: 'Cancel' }).click();

      await expect(page).toHaveURL(new RegExp(`${LIST_PATH}$`));
      await searchFor(page, name);
      await expect(rowFor(page, name)).toHaveCount(0);
    });
  });

  test.describe('Negative & boundary', () => {
    test.beforeEach(async ({ page }) => {
      await gotoList(page);
      await openAddForm(page);
    });

    for (const [label, value] of [['empty', ''], ['whitespace-only', '    ']]) {
      test(`an ${label} name is rejected as required`, async ({ page }) => {
        await fillForm(page, { name: value });
        await submitAdd(page);

        await expect(page.getByText(MSG.required)).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`${LIST_PATH}/add$`));
      });
    }

    test(`a name longer than ${NAME_MAX} characters is rejected`, async ({ page }) => {
      const name = `${NAME_PREFIX} long `.padEnd(NAME_MAX + 1, 'L');
      await fillForm(page, { name });
      await submitAdd(page);

      await expect(page.getByText(MSG.tooLong)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${LIST_PATH}/add$`));
    });
  });

  test.describe('CRUD lifecycle & data integrity', () => {
    test.describe.configure({ mode: 'default' });

    test.afterEach(async ({ page }) => {
      await removeTestCategories(page);
    });

    test('create → read (list + detail) → update every field → delete, persisted across reloads', async ({ page }) => {
      const name = uniqueName('crud');
      const renamed = uniqueName('crud-renamed');

      await createCategory(page, { name, hierarchy: 'Third', display: 'Large', promote: true });

      await gotoList(page, name);
      const row = rowFor(page, name);
      await expect(row).toHaveCount(1);
      await expect(row.getByRole('cell').nth(COL.hierarchy)).toHaveText('Third');
      await expect(row.getByRole('cell').nth(COL.display)).toHaveText('Large');
      await expect(row.getByRole('switch')).toBeChecked();

      await row.getByRole('button', { name: 'View' }).click();
      await expect(page.getByRole('heading', { name: 'Sponsor Category Details' })).toBeVisible();
      const details = page.getByRole('main');
      await expect(details.getByText(`Category: ${name}`)).toBeVisible();
      await expect(details.getByText('Third', { exact: true })).toBeVisible();
      await expect(details.getByText('Large', { exact: true })).toBeVisible();
      await expect(details.getByText('Yes', { exact: true })).toBeVisible();

      await gotoList(page, name);
      await rowFor(page, name).getByRole('button', { name: 'Edit' }).click();
      await expect(page.getByRole('heading', { name: 'Edit Sponsor Category' })).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Category Name' })).toHaveValue(name);
      await fillForm(page, { name: renamed, hierarchy: 'Fifth', display: 'Medium', promote: false });
      await page.getByRole('button', { name: 'Update Sponsor Category' }).click();
      await expect(page.getByText(MSG.updated)).toBeVisible();

      await gotoList(page, NAME_PREFIX);
      await expect(rowFor(page, name)).toHaveCount(0);
      const renamedRow = rowFor(page, renamed);
      await expect(renamedRow).toHaveCount(1);
      await expect(renamedRow.getByRole('cell').nth(COL.hierarchy)).toHaveText('Fifth');
      await expect(renamedRow.getByRole('cell').nth(COL.display)).toHaveText('Medium');
      await expect(renamedRow.getByRole('switch')).not.toBeChecked();

      await deleteRow(page, renamedRow);
      await expect(page.getByText(MSG.deleted)).toBeVisible();
      await gotoList(page, renamed);
      await expect(rowFor(page, renamed)).toHaveCount(0);
    });

    test('total count goes up by one on create and back down on delete', async ({ page }) => {
      const name = uniqueName('count');
      await gotoList(page);
      const countText = page.getByText(/^\d+ total number of sponsor category$/);
      const before = parseInt(await countText.innerText(), 10);

      await createCategory(page, { name });
      await gotoList(page);
      await expect(countText).toHaveText(`${before + 1} total number of sponsor category`);

      await searchFor(page, name);
      await deleteRow(page, rowFor(page, name));
      await gotoList(page);
      await expect(countText).toHaveText(`${before} total number of sponsor category`);
    });

    test('promote toggle asks for confirmation, Cancel keeps it off, confirm persists it', async ({ page }) => {
      const name = uniqueName('promote');
      await createCategory(page, { name });
      await gotoList(page, name);
      const toggle = rowFor(page, name).getByRole('switch');

      await toggle.click();
      const enableDialog = page.getByRole('dialog').filter({ hasText: 'Enable Promote' });
      await expect(enableDialog).toContainText(name);
      await enableDialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(toggle).not.toBeChecked();

      await toggle.click();
      await enableDialog.getByRole('button', { name: 'Enable Promote' }).click();
      await expect(page.getByText(MSG.promote)).toBeVisible();

      await gotoList(page, name);
      await expect(toggle).toBeChecked();

      await toggle.click();
      const disableDialog = page.getByRole('dialog').filter({ hasText: 'Disable Promote' });
      await disableDialog.getByRole('button', { name: 'Disable Promote' }).click();
      await expect(page.getByText(MSG.promote)).toBeVisible();
      await expect(toggle).not.toBeChecked();
      await gotoList(page, name);
      await expect(toggle).not.toBeChecked();
    });

    test('cancelling the delete confirmation keeps the category', async ({ page }) => {
      const name = uniqueName('keep');
      await createCategory(page, { name });
      await gotoList(page, name);

      await rowFor(page, name).getByRole('button', { name: 'Delete' }).click();
      const dialog = page.getByRole('dialog', { name: 'Delete Sponsor Category' });
      await expect(dialog).toContainText('This action cannot be undone.');
      await dialog.getByRole('button', { name: 'Cancel' }).click();

      await gotoList(page, name);
      await expect(rowFor(page, name)).toHaveCount(1);
    });

    for (const [label, variant] of [
      ['exact same name', (n) => n],
      ['same name in a different case', (n) => n.toUpperCase()],
      ['same name with trailing spaces', (n) => `${n}   `],
    ]) {
      test(`creating a duplicate (${label}) is rejected and leaves one record`, async ({ page }) => {
        const name = uniqueName('dup');
        await createCategory(page, { name });

        await gotoList(page);
        await openAddForm(page);
        await fillForm(page, { name: variant(name) });
        await submitAdd(page);

        await expect(page.getByText(MSG.exists)).toBeVisible();
        await gotoList(page, name);
        await expect(page.getByRole('row').filter({ hasText: new RegExp(name, 'i') })).toHaveCount(1);
      });
    }

    test('a long name (240 characters) is accepted and stored in full', async ({ page }) => {
      const prefix = uniqueName('long');
      const name = prefix.padEnd(240, 'x');

      await createCategory(page, { name });

      await gotoList(page, prefix);
      await expect(rowFor(page, name)).toHaveCount(1);
    });

    test(`KNOWN BUG: a name of exactly ${NAME_MAX} characters passes validation but the save fails silently`, async ({ page }) => {
      const prefix = uniqueName('max');
      const name = prefix.padEnd(NAME_MAX, 'x');
      await gotoList(page);
      await openAddForm(page);
      await fillForm(page, { name });

      const failed = page.waitForEvent('requestfailed', { predicate: (r) => r.url().includes('addSponsorCategory') });
      await submitAdd(page);
      await failed;

      await expect(page).toHaveURL(new RegExp(`${LIST_PATH}/add$`));
      await expect(page.getByText(MSG.created)).toHaveCount(0);
      await gotoList(page, prefix);
      await expect(page.getByRole('row').filter({ hasText: prefix })).toHaveCount(0);
    });

    test('HTML in a name is stored and shown as plain text', async ({ page }) => {
      const name = `${uniqueName('html')} <b>bold</b> & "quotes"`;

      await createCategory(page, { name });

      await gotoList(page, name.slice(0, 30));
      const row = rowFor(page, name);
      await expect(row).toHaveCount(1);
      await expect(row.locator('b')).toHaveCount(0);
    });

    test('KNOWN BUG: symbol characters such as ✓ are silently removed from the name', async ({ page }) => {
      const base = uniqueName('unicode');
      const name = `${base} café ✓ 日本`;

      await createCategory(page, { name });

      await gotoList(page, base);
      const nameCell = page.getByRole('row').filter({ hasText: base }).getByRole('cell').nth(COL.name);
      await expect(nameCell).toContainText('café');
      await expect(nameCell).toContainText('日本');
      await expect(nameCell).not.toContainText('✓');
    });

    test('editing with an empty name is rejected and the original name is kept', async ({ page }) => {
      const name = uniqueName('edit-empty');
      await createCategory(page, { name });
      await gotoList(page, name);
      await rowFor(page, name).getByRole('button', { name: 'Edit' }).click();

      await fillForm(page, { name: '' });
      await page.getByRole('button', { name: 'Update Sponsor Category' }).click();
      await expect(page.getByText(MSG.required)).toBeVisible();

      await gotoList(page, name);
      await expect(rowFor(page, name)).toHaveCount(1);
    });

    test('KNOWN BUG: renaming to an existing name shows "Network error" instead of a duplicate message, but changes nothing', async ({ page }) => {
      const first = uniqueName('rename-a');
      const second = uniqueName('rename-b');
      await createCategory(page, { name: first });
      await createCategory(page, { name: second });

      await gotoList(page, second);
      await rowFor(page, second).getByRole('button', { name: 'Edit' }).click();
      await fillForm(page, { name: first });
      await page.getByRole('button', { name: 'Update Sponsor Category' }).click();

      await expect(page.getByText('Network error. Please check your connection.')).toBeVisible();
      await gotoList(page, NAME_PREFIX);
      await expect(rowFor(page, first)).toHaveCount(1);
      await expect(rowFor(page, second)).toHaveCount(1);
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

      test('two organizers creating the same name at the same time produce exactly one category', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('race-create');

        await Promise.all([a, b].map(async (p) => {
          await gotoList(p);
          await openAddForm(p);
          await fillForm(p, { name });
        }));
        await Promise.all([submitAdd(a), submitAdd(b)]);
        await Promise.all([a, b].map((p) => expect(p.getByText(new RegExp(`${MSG.created}|${MSG.exists}`))).toBeVisible()));

        await gotoList(page, name);
        await expect(rowFor(page, name)).toHaveCount(1);
      });

      test('two organizers creating different categories at the same time both persist', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const nameA = uniqueName('race-diff-a');
        const nameB = uniqueName('race-diff-b');

        await Promise.all([
          createCategory(a, { name: nameA, hierarchy: 'Second' }),
          createCategory(b, { name: nameB, display: 'Large' }),
        ]);

        await gotoList(page, NAME_PREFIX);
        await expect(rowFor(page, nameA).getByRole('cell').nth(COL.hierarchy)).toHaveText('Second');
        await expect(rowFor(page, nameB).getByRole('cell').nth(COL.display)).toHaveText('Large');
      });

      test('two organizers editing the same category at the same time leave one consistent record', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('race-edit');
        const nameA = uniqueName('race-edit-a');
        const nameB = uniqueName('race-edit-b');
        await createCategory(page, { name });

        await Promise.all([a, b].map(async (p) => {
          await gotoList(p, name);
          await rowFor(p, name).getByRole('button', { name: 'Edit' }).click();
          await expect(p.getByRole('textbox', { name: 'Category Name' })).toHaveValue(name);
        }));
        await fillForm(a, { name: nameA, hierarchy: 'Second' });
        await fillForm(b, { name: nameB, hierarchy: 'Fourth' });
        await Promise.all([a, b].map((p) => p.getByRole('button', { name: 'Update Sponsor Category' }).click()));
        await Promise.all([a, b].map((p) => expect(p.getByText(MSG.updated)).toBeVisible()));

        await gotoList(page, NAME_PREFIX);
        await expect(rowFor(page, name)).toHaveCount(0);
        const survivors = page.getByRole('row').filter({ hasText: /race-edit-(a|b)/ });
        await expect(survivors).toHaveCount(1);
        const survivorName = (await survivors.getByRole('cell').nth(COL.name).innerText()).trim();
        const expectedHierarchy = survivorName === nameA ? 'Second' : 'Fourth';
        await expect(survivors.getByRole('cell').nth(COL.hierarchy)).toHaveText(expectedHierarchy);
      });

      test('two organizers deleting the same category at the same time end with it gone', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('race-delete');
        await createCategory(page, { name });

        await Promise.all([a, b].map(async (p) => {
          await gotoList(p, name);
          await rowFor(p, name).getByRole('button', { name: 'Delete' }).click();
        }));
        await Promise.all([a, b].map((p) => p.getByRole('dialog', { name: 'Delete Sponsor Category' }).getByRole('button', { name: 'Delete' }).click()));

        for (const viewer of [a, b, page]) {
          await gotoList(viewer, name);
          await expect(rowFor(viewer, name)).toHaveCount(0);
          await expect(viewer.getByRole('heading', { name: 'Sponsor Category', level: 1 })).toBeVisible();
        }
      });

      test('saving an edit after another organizer deleted the category does not recreate it', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('stale-edit');
        const staleName = uniqueName('stale-edit-new');
        await createCategory(page, { name });

        await gotoList(b, name);
        await rowFor(b, name).getByRole('button', { name: 'Edit' }).click();
        await expect(b.getByRole('textbox', { name: 'Category Name' })).toHaveValue(name);

        await gotoList(a, name);
        await deleteRow(a, rowFor(a, name));
        await expect(a.getByText(MSG.deleted)).toBeVisible();

        await fillForm(b, { name: staleName });
        await b.getByRole('button', { name: 'Update Sponsor Category' }).click();
        await b.waitForLoadState('networkidle');
        await expect(b.getByText(MSG.updated)).toHaveCount(0);

        await gotoList(page, NAME_PREFIX);
        await expect(rowFor(page, name)).toHaveCount(0);
        await expect(rowFor(page, staleName)).toHaveCount(0);
      });
    });
  });
});
