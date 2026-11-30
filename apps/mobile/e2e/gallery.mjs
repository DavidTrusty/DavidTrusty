/**
 * Screenshot gallery of the main screens in several languages, themes and sizes (web build).
 * Output: e2e/screenshots/gallery/<variant>/<nn-screen>.png
 * Prerequisites as for mobile.e2e.mjs (API on :4000 in demo mode, web build served on :8081).
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const APP = process.env.APP_URL ?? 'http://localhost:8081';
const API = process.env.API_URL ?? 'http://localhost:4000';
const VARIANTS = [
  { name: 'en-light-iphone', lang: 'en', appearance: 'light', w: 390, h: 844, pay: true },
  { name: 'km-light-iphone', lang: 'km', appearance: 'light', w: 390, h: 844, pay: true },
  { name: 'zh-dark-iphone', lang: 'zh', appearance: 'dark', w: 390, h: 844, pay: true },
  { name: 'en-light-small-320', lang: 'en', appearance: 'light', w: 320, h: 640, pay: true },
  { name: 'en-dark-tablet', lang: 'en', appearance: 'dark', w: 820, h: 1180, pay: false },
];

const call = async (method, path, body, token) => (await fetch(API + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
const admin = await call('POST', '/admin/v1/auth/login', { email: process.env.ADMIN_EMAIL ?? 'admin@khgopay.local', password: process.env.ADMIN_PASSWORD ?? 'ChangeMe-Demo-2026' });
const original = (await call('GET', '/admin/v1/settings', null, admin.token)).limits;
const putLimits = (l) => fetch(`${API}/admin/v1/settings/limits`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${admin.token}` }, body: JSON.stringify(l) });
await putLimits({ ...original, velocityMaxPayments: 50 });
const { passcode } = await call('GET', '/v1/lab/demo-accounts');

const browser = await chromium.launch();
for (const v of VARIANTS) {
  const dir = join(here, 'screenshots', 'gallery', v.name);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: 2 });
  await ctx.addInitScript(({ lang, appearance }) => sessionStorage.setItem('khgopay.settings', JSON.stringify({ language: lang, appearance, apiUrlOverride: '' })), { lang: v.lang, appearance: v.appearance });
  const page = await ctx.newPage();
  const $ = (id) => page.getByTestId(id).first();
  const shot = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: join(dir, `${n}.png`) }); };
  const keys = async (prefix, digits) => { for (const d of digits) await $(`${prefix}-key-${d}`).click(); };
  /** Full page loads restore the session locked (by design). */
  const unlock = async () => { if (await $('lock-screen').waitFor({ timeout: 6000 }).then(() => true, () => false)) { await keys('lock', passcode); await $('lock-screen').waitFor({ state: 'detached' }); } };
  try {
    await page.goto(APP);
    await $('welcome-screen').waitFor({ timeout: 20000 });
    await shot('01-welcome');
    await $('welcome-signin').click();
    await $('signin-screen').waitFor();
    await shot('02-sign-in');
    await $('signin-demo').click();
    await $('demo-accounts-sheet').waitFor();
    await shot('03-demo-accounts');
    await page.getByText('Alex Morgan').first().click();
    await $('home-screen').waitFor({ timeout: 20000 });
    // The demo traveller's server-side language would otherwise override the variant.
    await page.evaluate((s) => sessionStorage.setItem('khgopay.settings', s), JSON.stringify({ language: v.lang, appearance: v.appearance, apiUrlOverride: '' }));
    await page.goto(APP);
    await unlock();
    await $('home-screen').waitFor({ timeout: 20000 });
    await shot('04-home');
    await $('home-cards').click();
    await $('cards-screen').waitFor();
    await shot('05-cards');
    await page.goto(`${APP}/(tabs)/rates`);
    await unlock();
    await $('rates-screen').waitFor();
    await shot('06-rates');
    await $('tab-activity').click();
    await $('activity-screen').waitFor();
    await shot('07-activity');
    await $('tab-profile').click();
    await $('profile-screen').waitFor();
    await shot('08-profile');
    if (v.pay) {
      await $('profile-lab').click();
      await $('lab-screen').waitFor();
      await $('lab-code-dynamic-usd-hotel').click();
      await $('lab-pay-code').click();
      await $('pay-screen').waitFor();
      await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid="pay-confirm"]')?.textContent ?? '') && !!document.querySelector('[data-testid="review-total"]'), null, { timeout: 15000 });
      await shot('09-pay');
      await $('pay-confirm').click();
      await $('pay-passcode-sheet').waitFor();
      await shot('10-passcode');
      await keys('pay', passcode);
      // Paying the same merchant the same amount twice within two minutes correctly triggers the
      // duplicate-payment warning; photograph it and confirm.
      const dup = await Promise.race([$('pay-duplicate-sheet').waitFor({ timeout: 20000 }).then(() => true), $('pay-result-succeeded').waitFor({ timeout: 20000 }).then(() => false)]);
      if (dup) {
        await shot('10b-duplicate-warning');
        await $('pay-duplicate-confirm').click();
        await $('pay-passcode-sheet').waitFor();
        await keys('pay', passcode);
      }
      await $('pay-result-succeeded').waitFor({ timeout: 20000 });
      await page.waitForTimeout(900);
      await shot('11-success');
      await $('result-receipt').click();
      await $('receipt-screen').waitFor();
      await shot('12-receipt');
      await page.goto(`${APP}/notifications`);
      await unlock();
      await $('notifications-screen').waitFor();
      await shot('13-notifications');
      await page.goto(`${APP}/support`);
      await unlock();
      await $('support-screen').waitFor();
      await shot('14-support');
      await page.goto(`${APP}/insights`);
      await unlock();
      await $('insights-screen').waitFor();
      await shot('15-insights');
    }
    console.log('ok', v.name);
  } catch (e) {
    console.log('FAIL', v.name, e.message.split('\n')[0]);
    await page.screenshot({ path: join(dir, 'zz-failure.png') }).catch(() => undefined);
  }
  await ctx.close();
}
await browser.close();
await putLimits(original);
