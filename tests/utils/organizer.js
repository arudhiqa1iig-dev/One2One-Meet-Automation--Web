// @ts-check
const USERNAME = process.env.ONE2ONE_ORGANIZER_USERNAME || 'ES-0198';
const PASSWORD = process.env.ONE2ONE_ORGANIZER_PASSWORD || '';
const EVENT_NAME = process.env.ONE2ONE_ORGANIZER_EVENT || 'Techart Trekkies';
const ORG_NAME = process.env.ONE2ONE_ORGANIZER_ORG_NAME || 'Echo Summits';

const KNOWN_NON_EVENT_BUTTONS = new Set(['', 'Profile', 'Settings', 'Seed Demo Data']);

async function login(page) {
  await page.goto('/auth/login');
  await page.getByLabel('Username').fill(USERNAME);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL('**/organizer/dashboard', { timeout: 20000 });
}

async function selectEvent(page, eventName = EVENT_NAME) {
  const banner = page.getByRole('banner');
  await banner.waitFor({ state: 'visible' });
  await page.waitForLoadState('networkidle');

  let pill = banner.locator('button').filter({ has: page.locator('span.truncate') }).first();
  if (!(await pill.isVisible())) {
    pill = null;
    const seen = [];
    for (const text of (await banner.locator('button').allInnerTexts()).map((t) => t.trim())) {
      seen.push(text);
      if (KNOWN_NON_EVENT_BUTTONS.has(text)) continue;
      const btn = banner.getByRole('button', { name: text, exact: true }).first();
      if (await btn.isVisible()) { pill = btn; break; }
    }
    if (!pill) throw new Error(`Could not find event-switcher pill among header buttons: ${JSON.stringify(seen)}`);
  }

  await pill.waitFor({ state: 'visible' });
  await page.waitForFunction((el) => !el.disabled, await pill.elementHandle(), { timeout: 45000 });
  if ((await pill.innerText()).trim() === eventName) return;
  await pill.click();
  await page.waitForTimeout(400);
  await page.getByRole('listbox', { name: 'Select event' })
    .getByRole('button', { name: eventName, exact: true }).click();
  await page.waitForTimeout(800);
}

function agendaDayLabel(date) {
  const d = date.getDate();
  const suffix = d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th';
  return `${d}${suffix} ${date.toLocaleString('en-US', { month: 'short' })}, ${date.getFullYear()}`;
}

function daysFromNow(daysAhead) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d;
}

/**
 * Opens an independent, logged-in organizer session (its own BrowserContext) for concurrency tests.
 * @param {import('@playwright/test').Browser} browser
 */
async function newOrganizerSession(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await login(page);
  await selectEvent(page);
  return { context, page };
}

function uniqueSuffix() {
  return `${Date.now()}-${Math.floor(Math.random() * 1e4)}`;
}

module.exports = {
  USERNAME, PASSWORD, EVENT_NAME, ORG_NAME,
  login, selectEvent, agendaDayLabel, daysFromNow,
  newOrganizerSession, uniqueSuffix,
};
