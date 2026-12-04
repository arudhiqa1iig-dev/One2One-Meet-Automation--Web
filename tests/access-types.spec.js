// @ts-check
const { test, expect } = require('@playwright/test');
const { login, selectEvent, newOrganizerSession, uniqueSuffix } = require('./utils/organizer');

test.use({ storageState: { cookies: [], origins: [] } });

const LIST_PATH = '/organizer/access-types';
const NAME_PREFIX = 'PW AType';
const COL = { name: 1, description: 2, type: 3, max: 4 };

const MSG = {
  created: 'Access type created successfully',
  updated: 'Access type updated successfully',
  deleted: 'Access type deleted successfully',
  nameRequired: 'The name field is required.',
  nameTaken: 'The name has already been taken.',
  atLeastOne: 'Must be at least 1',
  integer: 'Invalid input: expected int, received number',
  networkError: 'Network error. Please check your connection.',
};

function uniqueName(label) {
  return `${NAME_PREFIX} ${label} ${uniqueSuffix()}`;
}

async function gotoList(page) {
  const listed = page.waitForResponse((r) => r.url().includes('getAccessTypes'), { timeout: 45 * 1000 });
  await page.goto(LIST_PATH, { waitUntil: 'networkidle' });
  await listed;
  await expect(page.getByRole('heading', { name: 'Access Types', level: 1 })).toBeVisible({ timeout: 45 * 1000 });
  await expect(page.locator('tbody tr').first()).toBeVisible();
}

function rowFor(page, name) {
  return page.locator('tbody tr').filter({ has: page.getByRole('cell', { name, exact: true }) });
}

async function search(page, text) {
  const responded = page.waitForResponse(
    (r) => r.url().includes('getAccessTypes') && (r.request().postData() || '').includes(`"search_key":"${text}"`),
  );
  await page.getByRole('searchbox', { name: 'Search access types' }).fill(text);
  await responded;
  await page.waitForLoadState('networkidle');
}

async function totalCount(page) {
  return parseInt(await page.getByText(/^\d+ total access types$/).innerText(), 10);
}

async function openAddForm(page) {
  await page.getByRole('button', { name: 'Add Access Type' }).click();
  await expect(page.getByRole('heading', { name: 'Add Access Type', level: 1 })).toBeVisible();
}

/** Works for both the Add page (scope = page) and the Edit modal (scope = dialog). */
async function fillForm(scope, { name, description, type, max }) {
  if (name !== undefined) await scope.getByRole('textbox', { name: 'Enter access type name' }).fill(name);
  if (description !== undefined) await scope.getByRole('textbox', { name: 'Enter description' }).fill(description);
  if (type) await scope.getByRole('radio', { name: type }).check();
  if (max !== undefined) await scope.getByRole('spinbutton', { name: 'Enter max participants' }).fill(String(max));
}

function createButton(page) {
  return page.getByRole('button', { name: 'Create Access Type' });
}

async function createAccessType(page, fields) {
  await gotoList(page);
  await openAddForm(page);
  await fillForm(page, { description: 'PW description', ...fields });
  await createButton(page).click();
  await expect(page.getByText(MSG.created)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${LIST_PATH}$`));
}

async function openEdit(page, name) {
  await rowFor(page, name).getByRole('button', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Access Type' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function deleteRow(page, row) {
  await row.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Access Type' });
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(dialog).toBeHidden();
}

async function removeTestAccessTypes(page) {
  await gotoList(page);
  const rows = page.locator('tbody tr').filter({ hasText: new RegExp(NAME_PREFIX, 'i') });
  for (let guard = 0; guard < 50 && (await rows.count()); guard++) {
    await deleteRow(page, rows.first());
    await gotoList(page);
  }
}

test.describe('One2One Meet — Access Types (CRUD, validation, concurrency)', () => {
  test.describe.configure({ timeout: 180 * 1000 });

  test.beforeEach(async ({ page }) => {
    await login(page);
    await selectEvent(page);
    await gotoList(page);
  });

  test.describe('Read & UI', () => {
    test('list shows the count, search, columns and the two built-in access types', async ({ page }) => {
      await expect(page.getByText(/^\d+ total access types$/)).toBeVisible();
      await expect(page.getByRole('searchbox', { name: 'Search access types' })).toBeVisible();
      for (const header of ['S No.', 'Name', 'Description', 'Type', 'Max Participants', 'Actions']) {
        await expect(page.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
      }
      await expect(rowFor(page, 'Shared Access').getByRole('cell').nth(COL.type)).toHaveText('SHARED');
      await expect(rowFor(page, 'Individual Access').getByRole('cell').nth(COL.type)).toHaveText('INDIVIDUAL');
      await expect(rowFor(page, 'Individual Access').getByRole('cell').nth(COL.max)).toHaveText('1');
    });

    test('Add form defaults to Individual with max participants locked at 1 and Create disabled', async ({ page }) => {
      await openAddForm(page);

      await expect(page.getByRole('radio', { name: 'Individual' })).toBeChecked();
      const max = page.getByRole('spinbutton', { name: 'Enter max participants' });
      await expect(max).toHaveValue('1');
      await expect(max).toBeDisabled();
      await expect(createButton(page)).toBeDisabled();
    });

    test('choosing Shared unlocks max participants and switching back to Individual locks it again', async ({ page }) => {
      await openAddForm(page);
      const max = page.getByRole('spinbutton', { name: 'Enter max participants' });

      await page.getByRole('radio', { name: 'Shared' }).check();
      await expect(max).toBeEnabled();

      await page.getByRole('radio', { name: 'Individual' }).check();
      await expect(max).toBeDisabled();
      await expect(max).toHaveValue('1');
    });

    test('searching by type filters the list to that type', async ({ page }) => {
      await search(page, 'Shared');

      await expect(rowFor(page, 'Shared Access')).toBeVisible();
      for (const type of await page.locator('tbody tr td:nth-child(4)').allInnerTexts()) {
        expect(type.trim()).toBe('SHARED');
      }
    });

    test('KNOWN BUG: searching by name finds nothing, even for the built-in "Shared Access"', async ({ page }) => {
      await search(page, 'Access');

      await expect(page.getByRole('cell', { name: 'No access types found' })).toBeVisible();
    });

    test('Cancel on the Add form returns to the list without creating anything', async ({ page }) => {
      const name = uniqueName('cancel');
      await openAddForm(page);
      await fillForm(page, { name, description: 'd' });

      await page.getByRole('button', { name: 'Cancel' }).click();

      await expect(page).toHaveURL(new RegExp(`${LIST_PATH}$`));
      await gotoList(page);
      await expect(rowFor(page, name)).toHaveCount(0);
    });
  });

  test.describe('Negative & boundary', () => {
    test.beforeEach(async ({ page }) => {
      await openAddForm(page);
    });

    test('Create stays disabled with only a name or only a description', async ({ page }) => {
      await fillForm(page, { name: uniqueName('half') });
      await expect(createButton(page)).toBeDisabled();

      await fillForm(page, { name: '', description: 'only description' });
      await expect(createButton(page)).toBeDisabled();
    });

    test('a whitespace-only name is rejected by the server as required', async ({ page }) => {
      await fillForm(page, { name: '   ', description: '   ' });
      await createButton(page).click();

      await expect(page.getByText(MSG.nameRequired)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${LIST_PATH}/add$`));
    });

    for (const [value, message] of [[0, MSG.atLeastOne], [-3, MSG.atLeastOne], ['2.5', MSG.integer]]) {
      test(`Shared max participants of ${value} is rejected inline and Create is disabled`, async ({ page }) => {
        await fillForm(page, { name: uniqueName('max'), description: 'd', type: 'Shared', max: value });

        await expect(page.getByText(message)).toBeVisible();
        await expect(createButton(page)).toBeDisabled();
      });
    }

    test('KNOWN BUG: a 300-character name shows "Network error" instead of a length message', async ({ page }) => {
      await fillForm(page, { name: `${NAME_PREFIX} long `.padEnd(300, 'L'), description: 'd' });
      await createButton(page).click();

      await expect(page.getByText(MSG.networkError)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${LIST_PATH}/add$`));
    });
  });

  test.describe('CRUD lifecycle & data integrity', () => {
    test.describe.configure({ mode: 'default' });

    test.afterEach(async ({ page }) => {
      await removeTestAccessTypes(page);
    });

    test('create → read → update → delete, persisted across reloads, with the count kept in step', async ({ page }) => {
      const name = uniqueName('crud');
      const renamed = uniqueName('crud-renamed');
      const before = await totalCount(page);

      await createAccessType(page, { name, description: 'first description', type: 'Shared', max: 4 });

      await gotoList(page);
      const row = rowFor(page, name);
      await expect(row.getByRole('cell').nth(COL.description)).toHaveText('first description');
      await expect(row.getByRole('cell').nth(COL.type)).toHaveText('SHARED');
      await expect(row.getByRole('cell').nth(COL.max)).toHaveText('4');
      expect(await totalCount(page)).toBe(before + 1);

      const dialog = await openEdit(page, name);
      await expect(dialog.getByRole('textbox', { name: 'Enter access type name' })).toHaveValue(name);
      await expect(dialog.getByRole('radio', { name: 'Shared' })).toBeChecked();
      await expect(dialog.getByRole('spinbutton', { name: 'Enter max participants' })).toHaveValue('4');
      await fillForm(dialog, { name: renamed, description: 'second description', max: 9 });
      await dialog.getByRole('button', { name: 'Update Access Type' }).click();
      await expect(page.getByText(MSG.updated)).toBeVisible();

      await gotoList(page);
      await expect(rowFor(page, name)).toHaveCount(0);
      const renamedRow = rowFor(page, renamed);
      await expect(renamedRow.getByRole('cell').nth(COL.description)).toHaveText('second description');
      await expect(renamedRow.getByRole('cell').nth(COL.max)).toHaveText('9');
      expect(await totalCount(page)).toBe(before + 1);

      await deleteRow(page, renamedRow);
      await expect(page.getByText(MSG.deleted)).toBeVisible();
      await gotoList(page);
      await expect(rowFor(page, renamed)).toHaveCount(0);
      expect(await totalCount(page)).toBe(before);
    });

    test('an Individual access type is always saved with max participants 1', async ({ page }) => {
      const name = uniqueName('individual');
      await createAccessType(page, { name, type: 'Individual' });

      await gotoList(page);
      await expect(rowFor(page, name).getByRole('cell').nth(COL.type)).toHaveText('INDIVIDUAL');
      await expect(rowFor(page, name).getByRole('cell').nth(COL.max)).toHaveText('1');
    });

    for (const max of [1, 1000]) {
      test(`Shared with max participants ${max} is accepted`, async ({ page }) => {
        const name = uniqueName(`shared-${max}`);
        await createAccessType(page, { name, type: 'Shared', max });

        await gotoList(page);
        await expect(rowFor(page, name).getByRole('cell').nth(COL.max)).toHaveText(String(max));
      });
    }

    test('a long (2000-character) description is saved', async ({ page }) => {
      const name = uniqueName('long-desc');
      const description = 'D'.repeat(2000);
      await createAccessType(page, { name, description });

      await gotoList(page);
      await expect(rowFor(page, name).getByRole('cell').nth(COL.description)).toHaveText(description);
    });

    test('creating a duplicate name is rejected and leaves one record', async ({ page }) => {
      const name = uniqueName('dup');
      await createAccessType(page, { name });

      await openAddForm(page);
      await fillForm(page, { name, description: 'd' });
      await createButton(page).click();

      await expect(page.getByText(MSG.nameTaken)).toBeVisible();
      await gotoList(page);
      await expect(rowFor(page, name)).toHaveCount(1);
    });

    test('KNOWN BUG: a duplicate name differing only in case is accepted, creating two near-identical access types', async ({ page }) => {
      const name = uniqueName('dup-case');
      await createAccessType(page, { name });
      await createAccessType(page, { name: name.toUpperCase() });

      await gotoList(page);
      await expect(page.locator('tbody tr').filter({ hasText: new RegExp(name, 'i') })).toHaveCount(2);
    });

    test('HTML in name and description is shown as plain text', async ({ page }) => {
      const name = `${uniqueName('html')} <b>x</b>`;
      await createAccessType(page, { name, description: '<i>desc</i> & "q"' });

      await gotoList(page);
      const row = rowFor(page, name);
      await expect(row.getByRole('cell').nth(COL.description)).toHaveText('<i>desc</i> & "q"');
      await expect(row.locator('b, i')).toHaveCount(0);
    });

    test('Cancel in the Edit modal discards changes', async ({ page }) => {
      const name = uniqueName('edit-cancel');
      await createAccessType(page, { name, description: 'original' });
      await gotoList(page);

      const dialog = await openEdit(page, name);
      await fillForm(dialog, { name: uniqueName('never-saved'), description: 'changed' });
      await dialog.getByRole('button', { name: 'Cancel' }).click();

      await gotoList(page);
      await expect(rowFor(page, name).getByRole('cell').nth(COL.description)).toHaveText('original');
    });

    test('renaming to an existing name is rejected and both records stay unchanged', async ({ page }) => {
      const first = uniqueName('rename-a');
      const second = uniqueName('rename-b');
      await createAccessType(page, { name: first });
      await createAccessType(page, { name: second });
      await gotoList(page);

      const dialog = await openEdit(page, second);
      await fillForm(dialog, { name: first });
      await dialog.getByRole('button', { name: 'Update Access Type' }).click();

      await expect(page.getByText(MSG.nameTaken)).toBeVisible();
      await gotoList(page);
      await expect(rowFor(page, first)).toHaveCount(1);
      await expect(rowFor(page, second)).toHaveCount(1);
    });

    test('KNOWN BUG: changing Individual to Shared saves the new max participants but keeps the type INDIVIDUAL', async ({ page }) => {
      const name = uniqueName('type-change');
      await createAccessType(page, { name, type: 'Individual' });
      await gotoList(page);

      const dialog = await openEdit(page, name);
      await fillForm(dialog, { type: 'Shared', max: 5 });
      await dialog.getByRole('button', { name: 'Update Access Type' }).click();
      await expect(page.getByText(MSG.updated)).toBeVisible();

      await gotoList(page);
      const row = rowFor(page, name);
      await expect(row.getByRole('cell').nth(COL.type)).toHaveText('INDIVIDUAL');
      await expect(row.getByRole('cell').nth(COL.max)).toHaveText('5');
    });

    test('cancelling the delete confirmation keeps the access type', async ({ page }) => {
      const name = uniqueName('keep');
      await createAccessType(page, { name });
      await gotoList(page);

      await rowFor(page, name).getByRole('button', { name: 'Delete' }).click();
      const dialog = page.getByRole('dialog', { name: 'Delete Access Type' });
      await expect(dialog).toContainText('This action cannot be undone.');
      await dialog.getByRole('button', { name: 'Cancel' }).click();

      await gotoList(page);
      await expect(rowFor(page, name)).toHaveCount(1);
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

      test('RACE BUG (intermittent): two organizers creating the same name at the same time must produce exactly one access type', async ({ page }) => {
        test.info().annotations.push({
          type: 'issue',
          description: 'Duplicate-name check is not atomic: simultaneous creates intermittently save two access types with the same name.',
        });
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('race-create');

        await Promise.all([a, b].map(async (p) => {
          await gotoList(p);
          await openAddForm(p);
          await fillForm(p, { name, description: 'race' });
        }));
        await Promise.all([createButton(a).click(), createButton(b).click()]);
        await Promise.all([a, b].map((p) => expect(p.getByText(new RegExp(`${MSG.created}|${MSG.nameTaken}`))).toBeVisible()));

        await gotoList(page);
        await expect(rowFor(page, name)).toHaveCount(1);
      });

      test('two organizers creating different access types at the same time both persist', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const nameA = uniqueName('race-diff-a');
        const nameB = uniqueName('race-diff-b');

        await Promise.all([
          createAccessType(a, { name: nameA, type: 'Shared', max: 3 }),
          createAccessType(b, { name: nameB }),
        ]);

        await gotoList(page);
        await expect(rowFor(page, nameA).getByRole('cell').nth(COL.max)).toHaveText('3');
        await expect(rowFor(page, nameB).getByRole('cell').nth(COL.type)).toHaveText('INDIVIDUAL');
      });

      test('two organizers editing the same access type at the same time leave one consistent record', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('race-edit');
        const nameA = uniqueName('race-edit-a');
        const nameB = uniqueName('race-edit-b');
        await createAccessType(page, { name, type: 'Shared', max: 2 });

        const [dialogA, dialogB] = await Promise.all([a, b].map(async (p) => {
          await gotoList(p);
          return openEdit(p, name);
        }));
        await fillForm(dialogA, { name: nameA, max: 6 });
        await fillForm(dialogB, { name: nameB, max: 8 });
        await Promise.all([dialogA, dialogB].map((d) => d.getByRole('button', { name: 'Update Access Type' }).click()));
        await Promise.all([a, b].map((p) => expect(p.getByText(MSG.updated)).toBeVisible()));

        await gotoList(page);
        await expect(rowFor(page, name)).toHaveCount(0);
        const survivors = page.locator('tbody tr').filter({ hasText: /race-edit-(a|b)/ });
        await expect(survivors).toHaveCount(1);
        const survivorName = (await survivors.getByRole('cell').nth(COL.name).innerText()).trim();
        await expect(survivors.getByRole('cell').nth(COL.max)).toHaveText(survivorName === nameA ? '6' : '8');
      });

      test('two organizers deleting the same access type at the same time end with it gone', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('race-delete');
        await createAccessType(page, { name });

        await Promise.all([a, b].map(async (p) => {
          await gotoList(p);
          await rowFor(p, name).getByRole('button', { name: 'Delete' }).click();
        }));
        await Promise.all([a, b].map((p) => p.getByRole('dialog', { name: 'Delete Access Type' }).getByRole('button', { name: 'Delete' }).click()));

        for (const viewer of [a, b, page]) {
          await gotoList(viewer);
          await expect(rowFor(viewer, name)).toHaveCount(0);
        }
      });

      test('saving an edit after another organizer deleted the access type does not recreate it', async ({ page }) => {
        const [a, b] = sessions.map((s) => s.page);
        const name = uniqueName('stale-edit');
        const staleName = uniqueName('stale-edit-new');
        await createAccessType(page, { name });

        await gotoList(b);
        const dialogB = await openEdit(b, name);

        await gotoList(a);
        await deleteRow(a, rowFor(a, name));
        await expect(a.getByText(MSG.deleted)).toBeVisible();

        await fillForm(dialogB, { name: staleName });
        await dialogB.getByRole('button', { name: 'Update Access Type' }).click();
        await b.waitForLoadState('networkidle');

        await gotoList(page);
        await expect(rowFor(page, name)).toHaveCount(0);
        await expect(rowFor(page, staleName)).toHaveCount(0);
      });
    });
  });
});
