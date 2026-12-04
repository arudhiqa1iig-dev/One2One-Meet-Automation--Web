const { test, expect, request } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const USERS = Number(process.env.SPIKE_USERS || 20);
const MODE = process.env.SPIKE_MODE || 'ui';
const SLUG = process.env.ONE2ONE_BOOKING_EVENT_SLUG || 'pw-test-event-1796010625311-6b0cf28a6c28a';
const FRONTEND = 'https://one2one.techarttrekkies.com.np';
const BACKEND = 'https://one2one-backend.techarttrekkies.com.np';

function readAccounts() {
  const accounts = fs.readFileSync(path.join(__dirname, 'accounts.csv'), 'utf8')
    .trim().split(/\r?\n/).slice(1)
    .filter((line) => line.trim())
    .map((line) => {
      const [u, p] = line.split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
      return { u, p };
    });
  if (!accounts.length) throw new Error('accounts.csv has no accounts');
  if (accounts.length < USERS) {
    console.log(`Note: ${USERS} users but only ${accounts.length} accounts — accounts will be reused.`);
  }
  return accounts;
}

function report(results) {
  const ok = results.filter((r) => r.ok);
  const times = ok.map((r) => r.ms).sort((a, b) => a - b);
  const pct = (p) => (times.length ? times[Math.min(times.length - 1, Math.ceil((p / 100) * times.length) - 1)] : 0);

  console.log(`\n=== ${MODE.toUpperCase()} login spike: ${results.length} users ===`);
  console.log(`Succeeded: ${ok.length}   Failed: ${results.length - ok.length}`);
  console.log(`Login time  p50: ${pct(50)} ms   p95: ${pct(95)} ms   max: ${times.at(-1) || 0} ms`);
  for (const r of results.filter((x) => !x.ok)) console.log(`  FAILED ${r.user}: ${r.error}`);

  const dir = path.join(__dirname, 'results');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `spike-${MODE}-${USERS}-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(results, null, 2));
  console.log(`Full results: ${file}`);

  expect(ok.length, 'every login should succeed').toBe(results.length);
}

test('login spike (UI, real browsers)', async ({ browser }) => {
  test.skip(MODE !== 'ui', 'set SPIKE_MODE=ui');
  const accounts = readAccounts();

  const users = [];
  for (let i = 0; i < USERS; i++) {
    const acc = accounts[i % accounts.length];
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${FRONTEND}/delegate/${SLUG}`);
    await page.getByLabel('Username').fill(acc.u);
    await page.getByLabel('Password').fill(acc.p);
    users.push({ acc, context, page });
  }
  console.log(`${USERS} users ready on the login screen. Pressing Login for all of them now...`);

  const results = await Promise.all(users.map(async ({ acc, page }) => {
    const start = Date.now();
    try {
      await page.getByRole('button', { name: 'Login' }).click();
      await page.waitForURL(/dashboard|terms-of-service|change-password/, { timeout: 60000 });
      return { user: acc.u, ok: true, ms: Date.now() - start };
    } catch (e) {
      return { user: acc.u, ok: false, ms: Date.now() - start, error: String(e.message).split('\n')[0] };
    }
  }));

  try {
    report(results);
  } finally {
    for (const u of users) await u.context.close();
  }
});

test('login spike (API, no browser)', async () => {
  test.skip(MODE !== 'api', 'set SPIKE_MODE=api');
  const accounts = readAccounts();

  const clients = await Promise.all(Array.from({ length: USERS }, () => request.newContext({ baseURL: BACKEND })));

  const results = await Promise.all(clients.map(async (api, i) => {
    const acc = accounts[i % accounts.length];
    const start = Date.now();
    try {
      const r = await api.post('/api/auth/login', {
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          'idempotency-key': crypto.randomUUID(),
        },
        data: { username: acc.u, password: acc.p, rememberMe: false, event_slug: SLUG },
        timeout: 60000,
      });
      const ok = r.status() === 200;
      return { user: acc.u, ok, ms: Date.now() - start, status: r.status(), error: ok ? undefined : `HTTP ${r.status()}` };
    } catch (e) {
      return { user: acc.u, ok: false, ms: Date.now() - start, error: String(e.message).split('\n')[0] };
    }
  }));

  try {
    report(results);
  } finally {
    await Promise.all(clients.map((c) => c.dispose()));
  }
});
