/**
 * End-to-end check of the admin dashboard against a RUNNING API and a RUNNING admin server.
 *
 *   ADMIN_URL       (default http://localhost:3000)
 *   ADMIN_EMAIL     (default admin@khgopay.local)
 *   ADMIN_PASSWORD  (default ChangeMe-Demo-2026 — the seeded demo credential)
 *
 * Playwright is expected to be installed globally (it is not a dependency of this package).
 * The script is read-only: it never refunds, saves settings or changes any record.
 */
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(here, 'screenshots');
const BASE = (process.env.ADMIN_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const EMAIL = process.env.ADMIN_EMAIL ?? 'admin@khgopay.local';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'ChangeMe-Demo-2026';

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    return createRequire(path.join(globalRoot, 'noop.js'))('playwright');
  }
}

let passed = 0;
const failures = [];
function check(name, ok, extra = '') {
  if (ok) { passed++; console.log(`  ok   ${name}`); }
  else { failures.push(name); console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ''}`); }
}

const pw = await loadPlaywright();
const chromium = pw.chromium ?? pw.default?.chromium;
mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
const page = await context.newPage();
const consoleErrors = [];
page.on('pageerror', (e) => consoleErrors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
const shot = (name, p = page) => p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });

/** Wait until the page has finished loading data: no skeletons, and report whether an error state is shown. */
async function settled(p = page) {
  await p.waitForLoadState('networkidle');
  await p.waitForFunction(() => !document.querySelector('[data-testid="loading"]'), null, { timeout: 15000 });
  return { errors: await p.locator('[data-testid="error-state"]').count(), forbidden: await p.locator('[data-testid="forbidden-state"]').count() };
}

try {
  console.log(`Admin dashboard e2e against ${BASE}`);

  // --- unauthenticated access ------------------------------------------------
  await page.goto(`${BASE}/`);
  check('unauthenticated visit to / redirects to /login', new URL(page.url()).pathname === '/login', page.url());
  const anon = await page.request.get(`${BASE}/api/proxy/overview`);
  check('proxy answers 401 without a session', anon.status() === 401, String(anon.status()));
  check('login page shows the environment banner', (await page.locator('[data-testid="env-banner"]').count()) === 1);
  await shot('login');

  // --- login -----------------------------------------------------------------
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PASSWORD);
  await Promise.all([page.waitForURL((u) => u.pathname === '/'), page.click('button[type="submit"]')]);
  check('login lands on the overview', new URL(page.url()).pathname === '/');

  const cookies = await context.cookies();
  const session = cookies.find((c) => c.name === 'khgopay_admin_session');
  check('session cookie is httpOnly', !!session && session.httpOnly === true);
  check('session cookie is SameSite=Strict', !!session && session.sameSite === 'Strict');
  const jsVisible = await page.evaluate(() => ({ cookie: document.cookie, ls: JSON.stringify(Object.entries(localStorage)), ss: JSON.stringify(Object.entries(sessionStorage)) }));
  check('admin token is not readable from page JavaScript', !!session && !jsVisible.cookie.includes(session.value) && !jsVisible.ls.includes('kgadm') && !jsVisible.ss.includes('kgadm') && !jsVisible.cookie.includes('kgadm'));

  // --- banner ----------------------------------------------------------------
  const banner = page.locator('[data-testid="env-banner"]');
  const bannerText = (await banner.innerText()).trim();
  check('DEMO banner text', /DEMO MODE — simulated data, no real money/.test(bannerText), bannerText);
  const bannerBg = await banner.evaluate((el) => getComputedStyle(el).backgroundColor);
  check('DEMO banner is amber', bannerBg === 'rgb(245, 166, 35)', bannerBg);

  // --- overview --------------------------------------------------------------
  let st = await settled();
  check('overview: no error state', st.errors === 0);
  const kpi = async (id) => (await page.locator(`[data-testid="${id}"] [data-testid="kpi-value"]`).innerText()).trim();
  const users = await kpi('kpi-users');
  const active = await kpi('kpi-active');
  const volume = await kpi('kpi-volume');
  const revenue = await kpi('kpi-revenue');
  check('overview: registered users KPI is a number', /^\d[\d,]*$/.test(users), users);
  check('overview: active users KPI is a number', /^\d[\d,]*$/.test(active), active);
  check('overview: volume KPI is a money amount', /\d+\.\d{2}/.test(volume) && !/NaN|undefined/.test(volume), volume);
  check('overview: revenue KPI is a money amount', /\d+\.\d{2}/.test(revenue) && !/NaN|undefined/.test(revenue), revenue);
  check('overview: open alerts and tickets KPIs are numbers', /^\d+$/.test(await kpi('kpi-alerts')) && /^\d+$/.test(await kpi('kpi-tickets')));
  for (const s of ['succeeded', 'pending', 'failed', 'declined', 'reversed', 'refunded']) {
    const t = await page.locator(`[data-testid="count-${s}"] .stat-value`).innerText();
    check(`overview: ${s} count renders`, /^\d[\d,]*$/.test(t.trim()), t);
  }
  check('overview: 14-day charts render 14 day slots each', (await page.locator('[data-testid="chart-volume"] svg rect').count()) === 14 && (await page.locator('[data-testid="chart-count"] svg rect').count()) === 14);
  check('overview: chart has at least one bar', (await page.locator('[data-testid="chart-volume"] svg path.chart-bar').count()) >= 1);
  check('overview: KYC breakdown present', (await page.locator('[data-testid="kyc-breakdown"] .meter-row').count()) >= 1);
  check('overview: per-currency ledger revenue present', (await page.locator('[data-testid="revenue-ledger"] tbody tr').count()) >= 1);
  const pageText = await page.locator('main').innerText();
  check('overview: no NaN/undefined rendered', !/NaN|undefined|\[object Object\]/.test(pageText));
  await shot('overview');

  // --- transactions ----------------------------------------------------------
  await page.click('nav >> text=Transactions');
  await page.waitForURL('**/transactions');
  st = await settled();
  check('transactions: no error state', st.errors === 0);
  const rowCount = await page.locator('[data-testid="transactions-table"] tbody tr').count();
  check('transactions: table has rows', rowCount > 0, String(rowCount));
  check('transactions: simulated payments are tagged', (await page.locator('[data-testid="transactions-table"] [data-testid="simulated-tag"]').count()) > 0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('transactions: page does not overflow horizontally', overflow <= 0, String(overflow));
  await shot('transactions');

  await page.selectOption('select[aria-label="Filter by status"]', 'succeeded');
  await page.waitForFunction(() => { const r = [...document.querySelectorAll('[data-testid="transactions-table"] tbody tr')]; return r.length > 0 && r.every((x) => x.getAttribute('data-status') === 'succeeded'); });
  check('transactions: status filter shows only succeeded', true);
  await page.fill('input[aria-label="Search transactions"]', 'zzzz-no-such-payment');
  await page.waitForSelector('[data-testid="empty-state"]');
  check('transactions: search with no match shows the empty state', true);
  await page.fill('input[aria-label="Search transactions"]', '');
  await page.waitForSelector('[data-testid="transactions-table"] tbody tr[data-status="succeeded"]');

  // --- payment detail --------------------------------------------------------
  await page.locator('[data-testid="transactions-table"] tbody tr[data-status="succeeded"]').first().click();
  await page.waitForURL(/\/transactions\/[0-9a-f-]{36}$/);
  st = await settled();
  check('payment detail: no error state', st.errors === 0);
  const ledgerRows = await page.locator('[data-testid="ledger-row"]').count();
  check('payment detail: ledger entries present', ledgerRows >= 2, String(ledgerRows));
  check('payment detail: ledger labelled append-only', /Append-only — cannot be edited/.test(await page.locator('[data-testid="ledger-append-only"]').innerText()));
  check('payment detail: ledger groups balance', (await page.locator('[data-testid="ledger"]').innerText()).includes('balanced') && !(await page.locator('[data-testid="ledger"]').innerText()).includes('NOT balanced'));
  const events = await page.locator('[data-testid="timeline-event"]').count();
  check('payment detail: state timeline present', events >= 2, String(events));
  check('payment detail: timeline ends in succeeded', /succeeded/.test(await page.locator('[data-testid="timeline-event"]').last().innerText()));
  check('payment detail: SIMULATED tag visible', await page.locator('header [data-testid="simulated-tag"]').isVisible());
  check('payment detail: FX/fee breakdown and provider references present', (await page.locator('[data-testid="fx-breakdown"] .kv-row').count()) >= 6 && (await page.locator('[data-testid="provider-refs"] .kv-row').count()) === 5);
  const editable = await page.locator('main input, main select, main textarea, main [contenteditable="true"]').count();
  check('payment detail: no input to edit amount, status or ledger', editable === 0, `${editable} editable controls`);
  const actionLabels = (await page.locator('[data-testid="payment-actions"] button').allInnerTexts()).map((t) => t.trim());
  check('payment detail: the only actions are Status inquiry and Refund', JSON.stringify(actionLabels) === JSON.stringify(['Status inquiry', 'Refund']), JSON.stringify(actionLabels));
  const mainButtons = (await page.locator('main button').allInnerTexts()).map((t) => t.trim());
  check('payment detail: no other buttons on the page', mainButtons.length === 2, JSON.stringify(mainButtons));
  await shot('payment-detail');

  // Refund requires a typed reason and explicit confirmation (opened, then cancelled — nothing is refunded).
  await page.click('[data-testid="action-refund"]');
  const confirm = page.locator('[data-testid="confirm-action"]');
  await confirm.waitFor();
  check('refund: confirm is disabled without a reason', await confirm.isDisabled());
  await page.fill('dialog textarea', 'abc');
  check('refund: confirm is disabled for a too-short reason', await confirm.isDisabled());
  await page.fill('dialog textarea', 'Customer was charged twice');
  check('refund: confirm is enabled once a reason is typed', await confirm.isEnabled());
  await shot('refund-dialog');
  await page.click('dialog >> text=Cancel');
  check('refund: cancelling closes the dialog', (await page.locator('dialog[open]').count()) === 0);

  // --- the proxy only reaches allow-listed admin endpoints ----------------------
  const paymentId = new URL(page.url()).pathname.split('/').pop();
  const tries = [
    ['POST', '/api/proxy/auth/login', {}],
    ['PATCH', `/api/proxy/payments/${paymentId}`, { status: 'refunded' }],
    ['PUT', `/api/proxy/payments/${paymentId}`, { transactionAmountMinor: 1 }],
    ['POST', `/api/proxy/payments/${paymentId}/status`, { status: 'succeeded' }],
    ['GET', '/api/proxy/ledger', undefined],
  ];
  for (const [method, url, data] of tries) {
    const r = await page.request.fetch(`${BASE}${url}`, { method, data, headers: data ? { 'content-type': 'application/json' } : undefined });
    check(`proxy refuses ${method} ${url.replace(paymentId, ':id')}`, r.status() === 404 || r.status() === 405, String(r.status()));
  }
  const foreign = await page.request.fetch(`${BASE}/api/proxy/reconciliation/run`, { method: 'POST', headers: { origin: 'https://evil.example' } });
  check('proxy refuses cross-origin state-changing requests', foreign.status() === 403, String(foreign.status()));

  // --- every other page ------------------------------------------------------
  const pages = [
    ['Users', '/users', 'Users', async () => (await page.locator('[data-testid="users-table"] tbody tr').count()) > 0],
    ['Identity verification', '/kyc', 'Identity verification', async () => /no images|No passport or selfie images/i.test(await page.locator('main').innerText())],
    ['Alerts', '/alerts', 'Alerts', null],
    ['Support', '/support', 'Support', null],
    ['System', '/system', 'System', async () => /DISABLED/.test(await page.locator('[data-testid="production-indicator"]').innerText()) && (await page.locator('[data-testid="providers"] tbody tr').count()) >= 1 && /API_BASE_URL/.test(await page.locator('main').innerText()) && (await page.locator('[data-testid="run-reconciliation"]').count()) === 1],
    ['Exchange rates', '/rates', 'Exchange rates', async () => (await page.locator('[data-testid="rates-table"] tbody tr').count()) >= 2 && /Indicative/.test(await page.locator('main').innerText())],
    ['Fees & limits', '/settings', 'Fees & limits', async () => (await page.locator('[data-testid="human-serviceFeeBps"]').innerText()).includes('%') && (await page.locator('[data-testid="human-perTransactionMaxUsdMinor"]').innerText()).includes('.00') && (await page.locator('[data-testid="save-fees"]').isDisabled())],
    ['Audit log', '/audit', 'Audit log', async () => (await page.locator('[data-testid="audit-table"] tbody tr').count()) > 0],
  ];
  const shots = { '/system': 'system', '/settings': 'settings', '/users': 'users', '/rates': 'rates', '/audit': 'audit', '/kyc': 'kyc', '/alerts': 'alerts', '/support': 'support' };
  for (const [label, href, heading, extra] of pages) {
    await page.click(`nav a[href="${href}"]`);
    await page.waitForURL(`**${href}`);
    st = await settled();
    const h1 = (await page.locator('main h1').first().innerText()).trim();
    check(`${label}: renders without an error state`, st.errors === 0 && st.forbidden === 0 && h1 === heading, `errors=${st.errors} forbidden=${st.forbidden} h1=${h1}`);
    check(`${label}: banner persists`, /DEMO MODE/.test(await banner.innerText()));
    if (extra) check(`${label}: page-specific content`, await extra());
    const text = await page.locator('main').innerText();
    check(`${label}: no NaN/undefined rendered`, !/NaN|undefined|\[object Object\]/.test(text));
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`${label}: no horizontal page overflow`, ov <= 0, String(ov));
    await shot(shots[href]);
  }

  // Settings validation is client-side and does not save anything.
  await page.goto(`${BASE}/settings`);
  await settled();
  await page.fill('#fees-serviceFeeBps', '5000');
  check('settings: out-of-range value shows a validation error and blocks save', (await page.locator('[data-testid="settings-fees"] .field-error').count()) === 1 && (await page.locator('[data-testid="save-fees"]').isDisabled()));
  await page.fill('#fees-serviceFeeBps', '275');
  check('settings: helper shows bps as a percentage', (await page.locator('[data-testid="human-serviceFeeBps"]').innerText()).includes('2.75%'));

  // --- dark mode + narrow viewport (visual review) -----------------------------
  const dark = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark', storageState: await context.storageState() });
  const dp = await dark.newPage();
  await dp.goto(`${BASE}/`);
  await settled(dp);
  await shot('overview-dark', dp);
  await dark.close();
  const narrow = await browser.newContext({ viewport: { width: 420, height: 860 }, deviceScaleFactor: 2, storageState: await context.storageState() });
  const np = await narrow.newPage();
  await np.goto(`${BASE}/transactions`);
  await settled(np);
  const nov = await np.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('narrow viewport: tables scroll inside the card, the page does not overflow', nov <= 0, String(nov));
  await shot('transactions-narrow', np);
  await narrow.close();

  // --- logout ----------------------------------------------------------------
  await Promise.all([page.waitForURL('**/login'), page.click('text=Sign out')]);
  check('sign out returns to /login', new URL(page.url()).pathname === '/login');
  check('session cookie cleared after sign out', !(await context.cookies()).some((c) => c.name === 'khgopay_admin_session' && c.value));
  await page.goto(`${BASE}/transactions`);
  check('after sign out, protected pages redirect to /login', new URL(page.url()).pathname === '/login', page.url());
  if (session) {
    // The old token must be revoked server-side, not merely forgotten by the browser.
    await context.addCookies([{ name: session.name, value: session.value, url: BASE, httpOnly: true, sameSite: 'Strict' }]);
    const stale = await page.request.get(`${BASE}/api/proxy/me`);
    check('revoked token is rejected (401) after sign out', stale.status() === 401, String(stale.status()));
    await page.goto(`${BASE}/`);
    check('stale session cookie is cleared and sent to /login', new URL(page.url()).pathname === '/login' && !(await context.cookies()).some((c) => c.name === session.name && c.value), page.url());
  }

  const realErrors = consoleErrors.filter((e) => !/401|404|403|405/.test(e));
  check('no unexpected browser console errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
} catch (e) {
  failures.push(`exception: ${e?.message ?? e}`);
  console.error(e);
  await page.screenshot({ path: path.join(SHOTS, 'failure.tmp.png') }).catch(() => undefined);
} finally {
  await browser.close();
}

console.log(`\n${passed} checks passed, ${failures.length} failed.`);
if (failures.length) { for (const f of failures) console.log(` - ${f}`); process.exit(1); }
