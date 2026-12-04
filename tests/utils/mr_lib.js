// @ts-check
const FRONTEND = 'https://one2one.techarttrekkies.com.np';

const EVENT_SLUG = process.env.ONE2ONE_DELEGATE_EVENT_SLUG || 'techart-trekkies-6b094c8ad2b5b';

const E = process.env;
const DELEGATES = {
  SILVERLINE: { u: E.ONE2ONE_DELEGATE_USERNAME || 'TT-SMPL-grace', p: E.ONE2ONE_DELEGATE_PASSWORD || '', slug: EVENT_SLUG, company: E.ONE2ONE_DELEGATE_COMPANY || 'Silverline Media Pte. Ltd.', name: 'Grace Lee' },
  PRIME: { u: E.ONE2ONE_DELEGATE2_USERNAME || 'TT-PMPL', p: E.ONE2ONE_DELEGATE2_PASSWORD || '', slug: EVENT_SLUG, company: E.ONE2ONE_DELEGATE2_COMPANY || 'Prime Media Pte. Ltd.', name: 'Daniel Lee' },
};

const BOOKING_EVENT_SLUG = E.ONE2ONE_BOOKING_EVENT_SLUG || 'pw-test-event-1796010625311-6b0cf28a6c28a';
const BOOKING_DELEGATES = {
  SENDER: { u: E.ONE2ONE_BOOKING_SENDER_USERNAME || 'W-EFSPL-sanjay', p: E.ONE2ONE_BOOKING_SENDER_PASSWORD || '', slug: BOOKING_EVENT_SLUG, company: E.ONE2ONE_BOOKING_SENDER_COMPANY || 'Everest Freight Solutions Pvt. Ltd.', name: E.ONE2ONE_BOOKING_SENDER_NAME || 'Sanjay Shrestha' },
  RECEIVER: { u: E.ONE2ONE_BOOKING_RECEIVER_USERNAME || 'W-HSLPL-priya', p: E.ONE2ONE_BOOKING_RECEIVER_PASSWORD || '', slug: BOOKING_EVENT_SLUG, company: E.ONE2ONE_BOOKING_RECEIVER_COMPANY || 'Himalayan Software Labs Pvt. Ltd.', name: E.ONE2ONE_BOOKING_RECEIVER_NAME || 'Priya Gurung' },
};

async function acceptEulaIfShown(page) {
  for (let i = 0; i < 3 && page.url().includes('terms-of-service'); i++) {
    await page.getByRole('checkbox').first().check({ force: true }).catch(async () => {
      await page.getByText(/I have read and agree/i).click();
    });
    await page.getByRole('button', { name: /Submit|Accept|Continue|Agree/i }).first().click();
    await page.waitForURL((url) => !url.pathname.includes('terms-of-service'), { timeout: 20000 }).catch(() => {});
  }
}

/**
 * @param {import('@playwright/test').BrowserContext} context
 * @param {{u:string,p:string,slug:string}} cred
 */
async function loginDelegate(context, cred) {
  const page = await context.newPage();
  await page.goto(`${FRONTEND}/delegate/${cred.slug}`, { timeout: 45000, waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username').fill(cred.u);
  await page.getByLabel('Password').fill(cred.p);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL(/\/delegate\/.+\/dashboard|terms-of-service|change-password/, { timeout: 20000 });
  await acceptEulaIfShown(page);
  return { page, base: `${FRONTEND}/delegate/${cred.slug}` };
}

async function openBookableDay(page) {
  await page.getByRole('heading', { name: 'Agenda' }).waitFor({ timeout: 30000 });
  const addMeeting = page.getByRole('button', { name: 'Add Meeting' }).first();
  if (await addMeeting.isVisible().catch(() => false)) return true;
  const days = page.getByRole('button', { name: /^\d{1,2} [A-Z]{3}$/ });
  const n = await days.count();
  for (let i = n - 1; i >= 0; i--) {
    await days.nth(i).click();
    if (await addMeeting.isVisible({ timeout: 3000 }).catch(() => false)) return true;
  }
  return false;
}

module.exports = { FRONTEND, EVENT_SLUG, DELEGATES, BOOKING_EVENT_SLUG, BOOKING_DELEGATES, loginDelegate, acceptEulaIfShown, openBookableDay };
