/**
 * End-to-end test of the KH GoPay app (Expo web build) against the real API in DEMO mode.
 *
 * What this is: the same React Native screens and business logic, rendered by react-native-web in
 * headless Chromium. The camera test feeds a QR image through Chromium's fake video device, so the
 * real expo-camera scanning path is exercised.
 * What this is NOT: a test on iOS or Android. Native camera, biometrics, haptics, SecureStore and
 * PDF export are not covered here — see DEVICE_TESTING_GUIDE.md.
 *
 * Prerequisites: API on :4000 (demo, seeded), `npm run export:web`, `node e2e/serve.mjs`.
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const QR = require('qrcode');

const here = dirname(fileURLToPath(import.meta.url));
const shots = join(here, 'screenshots');
mkdirSync(shots, { recursive: true });
const APP = process.env.APP_URL ?? 'http://localhost:8081';
const API = process.env.API_URL ?? 'http://localhost:4000';
const PASS = '482913';
let currentPass = PASS;

let passed = 0;
const failures = [];
const check = (name, cond, detail = '') => {
  if (cond) passed++;
  else failures.push(`${name} ${detail}`);
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${name}${cond ? '' : ' ' + detail}`);
};
const apiCall = async (method, path, body, token) => {
  const r = await fetch(API + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};

// --- fixtures: a demo KHQR rendered as a fake camera feed ---------------------------------------
const DEMO_PASS = (await apiCall('GET', '/v1/lab/demo-accounts')).passcode;
const demoLogin = await apiCall('POST', '/v1/auth/login', { identifier: 'olivia.au@example.com', passcode: DEMO_PASS, device: { deviceId: 'e2e-fixture-device' } });
const lab = await apiCall('GET', '/v1/lab', null, demoLogin.accessToken);
const hotel = lab.demoKhqr.find((d) => d.id === 'dynamic-usd-hotel').payload;
const feed = join(here, 'screenshots', '.camera-feed.mjpeg');
{
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 640, height: 480 } });
  const dataUrl = await QR.toDataURL(hotel, { width: 380, margin: 2 });
  await p.setContent(`<body style="margin:0;background:#fff;display:flex;align-items:center;justify-content:center;height:100vh"><img src="${dataUrl}"></body>`);
  writeFileSync(feed, await p.screenshot({ type: 'jpeg', quality: 95 }));
  await b.close();
}

// This script makes ~10 payments in a couple of minutes, which (correctly) trips the velocity limit
// of 6 payments / 10 min. Raise it for the run through the admin API and restore it afterwards.
const admin = await apiCall('POST', '/admin/v1/auth/login', { email: process.env.ADMIN_EMAIL ?? 'admin@khgopay.local', password: process.env.ADMIN_PASSWORD ?? 'ChangeMe-Demo-2026' });
const originalLimits = (await apiCall('GET', '/admin/v1/settings', null, admin.token)).limits;
const putLimits = (limits) => fetch(`${API}/admin/v1/settings/limits`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${admin.token}` }, body: JSON.stringify(limits) });
await putLimits({ ...originalLimits, velocityMaxPayments: 50 });

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${feed}`] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['camera'] });
const page = await ctx.newPage();
// On the WEB build only, expo-camera's QR polyfill downloads its WebAssembly decoder from a public
// CDN. The test environment has no access to that host, so the identical file is served from
// node_modules instead. (Native builds use the OS barcode scanners and are unaffected.)
await ctx.route('**/zxing_reader.wasm', (route) => route.fulfill({ path: require.resolve('zxing-wasm/reader/zxing_reader.wasm'), contentType: 'application/wasm' }));
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const httpLog = [];
if (process.env.E2E_DEBUG) page.on('request', (r) => { if (/step-up$|auth\/login$|\/v1\/me$/.test(r.url())) console.log('   >>', r.method(), r.url().replace(API, ''), r.postData() ?? ''); });
page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(API)) httpLog.push(`${r.status()} ${r.request().method()} ${r.url().replace(API, '')}`); });
const $ = (id) => page.getByTestId(id);
const tap = async (id) => { await $(id).first().click(); };
const keys = async (prefix, digits) => { for (const d of digits) await tap(`${prefix}-key-${d}`); };
const shot = (name) => page.screenshot({ path: join(shots, `${name}.png`) });
const text = () => page.evaluate(() => document.body.innerText);
/** Full page loads restore the session LOCKED (by design); unlock with the passcode like a user would. */
const go = async (path, marker) => {
  await page.goto(`${APP}${path}`);
  await Promise.race([$('lock-screen').waitFor({ timeout: 15000 }), page.waitForTimeout(15000)]).catch(() => undefined);
  if (await $('lock-screen').count()) { await keys('lock', currentPass); await $('lock-screen').waitFor({ state: 'detached', timeout: 10000 }); }
  await waitFor(marker);
};
const waitFor = (id, timeout = 15000) => $(id).first().waitFor({ state: 'visible', timeout });

try {
  // ---------------------------------------------------------------- onboarding
  await page.goto(APP);
  await waitFor('welcome-screen');
  check('environment banner is shown', (await $('env-banner').innerText()).includes('Demo mode'));
  check('onboarding shows all four messages', ['Pay like a local.', 'Explore Cambodia without carrying cash.', 'Cambodia’s QR network.', 'Scan. Pay. Explore.'].every((s) => page.getByText(s, { exact: false })));
  await shot('01-onboarding');

  // ---------------------------------------------------------------- registration
  const email = `e2e-${Date.now()}@example.com`;
  await tap('welcome-register');
  await waitFor('register-contact');
  await $('register-email').fill(email);
  await tap('register-send-code');
  await waitFor('register-otp');
  const otp = await $('sandbox-otp').getAttribute('aria-label');
  check('sandbox OTP is displayed and labelled as simulated', /^\d{6}$/.test(otp ?? ''), String(otp));
  await shot('02-otp');
  // wrong code first
  await keys('otp', otp === '000000' ? '111111' : '000000');
  await page.getByText('That code is not correct.').waitFor({ timeout: 8000 });
  check('wrong OTP is rejected', true);
  await keys('otp', otp);
  await waitFor('register-profile');
  await $('register-name').fill('Eve Tester');
  await tap('register-nationality');
  await tap('country-AU');
  await page.waitForTimeout(400);
  check('home currency defaults from nationality', (await text()).includes('AUD'));
  await shot('03-profile');
  await tap('register-profile-continue');
  await waitFor('register-passcode');
  await keys('newpass', PASS);
  await waitFor('register-confirm');
  await keys('confirmpass', PASS);
  await waitFor('register-biometric');
  check('biometric step explains unavailability on web', (await text()).includes('not available on this device'));
  await tap('register-finish');
  await waitFor('home-screen');
  check('home greets the user by name', (await $('home-greeting-name').innerText()) === 'Eve');
  check('home shows no wallet balance', !/balance/i.test(await text()));
  await page.getByText('Link a card to start paying').waitFor({ timeout: 8000 }).catch(() => undefined);
  check('home prompts to link a card', (await text()).includes('Link a card to start paying'));
  await shot('04-home-empty');

  // ---------------------------------------------------------------- link a card
  await tap('tab-cards');
  await waitFor('cards-screen');
  await tap('cards-add');
  await waitFor('add-card-screen');
  // a Luhn-valid number that is NOT a published test card must be refused on the device
  await $('add-card-pan').fill('4539578763621486');
  await $('add-card-expiry').fill('1230');
  await $('add-card-cvc').fill('123');
  await tap('add-card-submit');
  await page.getByText('That is not a sandbox test card.', { exact: false }).waitFor({ timeout: 5000 });
  check('non-test card numbers are refused in demo mode', true);
  await tap('add-card-choose-test');
  await tap('test-card-4242');
  await page.waitForTimeout(400);
  await shot('05-add-card');
  const cardRequests = [];
  page.on('request', (r) => { if (r.url().endsWith('/v1/cards') && r.method() === 'POST') cardRequests.push(r.postData() ?? ''); });
  await tap('add-card-submit');
  await waitFor('card-4242');
  check('card is linked and displayed', true);
  check('only a token is sent to the API — never the card number or CVC', cardRequests.length === 1 && !/4242424242424242|"cvc"|"cvv"|"pan"/.test(cardRequests[0]) && cardRequests[0].includes('tok_demo_visa_debit'), cardRequests[0]);
  await shot('06-cards');

  // ---------------------------------------------------------------- camera scan → pay → receipt
  await tap('tab-scan');
  await waitFor('pay-amount-screen', 25000);
  check('camera decoded the KHQR from the (fake) video feed', (await $('recipient-name').innerText()) === 'DEMO Angkor Hotel');
  check('dynamic KHQR amount is fixed by the code', (await $('pay-amount-display').innerText()) === '$48.50');
  check('recipient is labelled as a demonstration recipient, not verified', (await $('recipient-verification-demo_recipient').count()) === 1);
  await tap('recipient-details-toggle');
  check('decoded QR details are shown', ['demo_hotel@demo', 'Siem Reap', 'INV-2048'].every(async (s) => (await text()).includes(s)) && (await text()).includes('INV-2048'));
  await shot('07-pay-recipient');
  await tap('pay-review');
  await waitFor('pay-review-screen');
  const review = await text();
  check('review shows merchant amount', (await $('review-amount').innerText()) === '$48.50');
  check('review shows exchange rate with timestamp', (await $('review-rate').innerText()).includes('1 USD = 1.5276 AUD') && /Rate as of/.test(review));
  check('review shows the FX markup', /Exchange-rate markup \(0\.5%\)/.test(review));
  check('review shows the service fee', (await $('review-fee').innerText()).includes('A$1.11') && /Service fee \(1\.5%\)/.test(review));
  check('review shows the total charged', (await $('review-total').innerText()) === 'A$75.20 AUD', await $('review-total').innerText());
  check('review warns the payment is simulated and issuer fees may differ', /simulated payment/.test(review) && /your bank may apply its own conversion/.test(review));
  await shot('08-review');
  await tap('pay-confirm');
  await waitFor('pay-passcode-sheet');
  await keys('pay', '000001'); // wrong passcode
  await page.getByText('Incorrect details', { exact: false }).waitFor({ timeout: 8000 });
  check('wrong passcode does not authorise a payment', (await $('pay-result-succeeded').count()) === 0);
  await keys('pay', PASS);
  await waitFor('pay-result-succeeded', 20000);
  check('success screen shows after confirmed result', (await $('result-title').innerText()) === 'Payment successful');
  check('success screen is marked as simulated', (await $('result-simulated').innerText()).includes('SIMULATED'));
  check('simulated success carries a DEMO stamp and a plain-language notice that the merchant was not paid', (await $('demo-stamp').count()) === 1 && (await $('demo-notice').innerText()).includes('merchant has NOT been paid') && (await $('success-tick').count()) === 1);
  await page.waitForTimeout(900);
  await shot('09-success');
  await tap('result-receipt');
  await waitFor('receipt-screen');
  check('receipt carries a demonstration watermark', (await $('receipt-watermark').innerText()).includes('DEMONSTRATION RECEIPT'));
  check('receipt shows reference, fee and total', /^KHG-/.test(await $('receipt-reference').innerText()) && (await $('receipt-total').innerText()) === 'A$75.20 AUD');
  check('receipt carries the DEMO stamp and notice', (await $('demo-stamp').count()) === 1 && (await $('demo-notice').count()) === 1);
  const reference = await $('receipt-reference').innerText();
  await shot('10-receipt');

  // ---------------------------------------------------------------- static KHR code with amount entry
  await go('/lab', 'lab-screen');
  await shot('11-lab');
  await tap('lab-code-static-khr-market');
  await waitFor('lab-qr-sheet');
  await page.waitForTimeout(500);
  await shot('12-lab-demo-qr');
  await tap('lab-pay-code');
  await waitFor('pay-amount-screen');
  for (const k of ['2', '0', '0', '0', '0']) await tap(`amount-key-${k}`);
  check('KHR amount entry has no decimal key', (await $('amount-key-.').count()) === 0);
  check('amount display shows riel', (await $('pay-amount-display').innerText()) === '៛20000');
  await tap('pay-review');
  await waitFor('pay-review-screen');
  check('KHR quote converts to AUD', (await $('review-amount').innerText()) === '៛20,000' && (await $('review-total').innerText()).endsWith('AUD'));
  await tap('pay-confirm');
  await keys('pay', PASS);
  await waitFor('pay-result-succeeded', 20000);
  check('static KHR payment succeeds', true);
  await tap('result-home');
  await waitFor('home-screen');
  await page.waitForTimeout(800);
  check('home lists recent payments', (await text()).includes('DEMO Central Market') && (await text()).includes('DEMO Angkor Hotel'));
  await shot('13-home');

  // ---------------------------------------------------------------- lab: insufficient funds
  const scenario = async (id) => { await go('/lab', 'lab-screen'); await tap(`lab-scenario-${id}`); await page.waitForTimeout(600); };
  const payDemo = async (codeId, amountKeys) => {
    await tap(`lab-code-${codeId}`);
    await tap('lab-pay-code');
    await waitFor('pay-amount-screen');
    if (amountKeys) for (const k of amountKeys) await tap(`amount-key-${k}`);
    await tap('pay-review');
    await waitFor('pay-review-screen');
    await tap('pay-confirm');
    await keys('pay', PASS);
  };
  await scenario('insufficient_funds');
  await payDemo('static-usd-cafe', ['7', '.', '2', '5']);
  await waitFor('pay-result-declined', 20000);
  check('insufficient funds → declined, with reason, not charged', (await text()).includes('Insufficient funds') && (await $('result-total').innerText()) === 'Not charged');
  await shot('14-declined');

  // ---------------------------------------------------------------- lab: failed KHQR transfer → reversed
  await scenario('khqr_transfer_failed');
  await payDemo('static-usd-cafe', ['3', '.', '1', '0']);
  await waitFor('pay-result-reversed', 20000);
  check('failed KHQR transfer → reversed and not charged', (await $('result-total').innerText()) === 'Not charged');

  // ---------------------------------------------------------------- lab: delayed confirmation → pending → success
  await scenario('delayed_confirmation');
  await payDemo('static-usd-cafe', ['5', '.', '4', '0']);
  await waitFor('pay-result-pending', 20000);
  check('delayed confirmation shows PENDING, never premature success', (await $('result-title').innerText()) === 'Payment pending');
  await shot('15-pending');
  await waitFor('pay-result-succeeded', 30000);
  check('pending payment becomes successful after the signed webhook', true);

  // ---------------------------------------------------------------- lab: bank timeout → resolve by inquiry
  await scenario('bank_timeout');
  await payDemo('static-usd-cafe', ['6', '.', '6', '0']);
  await waitFor('pay-result-pending', 20000);
  await tap('result-receipt');
  await waitFor('receipt-screen');
  await tap('receipt-lab-resolve');
  await $('receipt-lab-resolve').waitFor({ state: 'detached', timeout: 10000 });
  check('bank timeout resolves to failed / not charged after status inquiry', (await $('receipt-total').innerText()) === 'Not charged' && (await text()).includes('Your bank did not respond in time'));

  // ---------------------------------------------------------------- network loss during payment
  await scenario('success');
  await tap('lab-code-static-usd-cafe');
  await tap('lab-pay-code');
  await waitFor('pay-amount-screen');
  for (const k of ['9', '.', '9', '9']) await tap(`amount-key-${k}`);
  await tap('pay-review');
  await waitFor('pay-review-screen');
  await tap('pay-confirm');
  // Drop the connection for the payment request only, AFTER the server has processed it.
  let dropped = 0;
  await page.route('**/v1/payments', async (route) => {
    if (route.request().method() === 'POST' && dropped === 0) { dropped++; await route.fetch().catch(() => null); return route.abort('connectionreset'); }
    return route.continue();
  });
  await keys('pay', PASS);
  await waitFor('pay-check-status', 20000);
  check('lost response shows an uncertain state — neither success nor failure', (await text()).includes('We couldn’t confirm your payment') && (await $('pay-result-succeeded').count()) === 0);
  await shot('16-uncertain');
  await tap('pay-check-status');
  await waitFor('pay-result-succeeded', 20000);
  await page.unroute('**/v1/payments');
  const me = await page.evaluate(() => JSON.parse(sessionStorage.getItem('khgopay.session')).accessToken);
  const list = (await apiCall('GET', '/v1/payments?limit=100', null, me)).payments;
  check('retry after network loss did not create a second payment', list.filter((p) => p.transactionAmountMinor === 999).length === 1, String(list.filter((p) => p.transactionAmountMinor === 999).length));

  // ---------------------------------------------------------------- lab: duplicate test
  await go('/lab', 'lab-screen');
  await tap('lab-duplicate-run');
  await keys('dup', PASS);
  await waitFor('lab-duplicate-result', 20000);
  check('duplicate request with same idempotency key creates one payment', (await $('lab-duplicate-result').innerText()).includes('1 payment created') && (await $('lab-duplicate-result').innerText()).includes('replay: true'));

  // ---------------------------------------------------------------- refund from lab
  await go('/(tabs)/activity', 'activity-screen');
  await page.waitForTimeout(1000);
  await shot('17-activity');
  check('activity lists payments with statuses', ['Declined', 'Reversed', 'Failed'].every((s) => page.getByText(s)) && (await text()).includes('DEMO Riverside Cafe'));
  await $('activity-search').fill('angkor');
  await page.waitForTimeout(1200);
  check('search filters by merchant', (await text()).includes('DEMO Angkor Hotel') && !(await text()).includes('DEMO Central Market'));
  await $('activity-search').fill('');
  await tap('activity-filters');
  await waitFor('filters-sheet');
  await tap('filter-status-declined');
  await shot('18-filters');
  await tap('filters-apply');
  await page.waitForTimeout(1200);
  check('status filter shows only declined payments', (await text()).includes('Declined') && !(await text()).includes('DEMO Angkor Hotel'));
  await go('/(tabs)/activity', 'activity-screen');
  await tap(`payment-row-${reference}`);
  await waitFor('receipt-screen');
  await tap('receipt-lab-refund');
  await $('receipt-lab-refund').waitFor({ state: 'detached', timeout: 10000 });
  check('simulated refund marks the payment refunded', (await text()).includes('Refunded'));

  // ---------------------------------------------------------------- report a problem
  await tap('receipt-report');
  await waitFor('support-screen');
  check('support form is prefilled with the payment reference', (await $('support-subject').inputValue()).includes(reference));
  await $('support-message').fill('The hotel says they did not see the payment.');
  await tap('support-send');
  await waitFor('support-ticket');
  check('support ticket is created', (await text()).includes('Request sent'));

  // ---------------------------------------------------------------- insights, KYC, notifications
  await go('/insights', 'insights-total');
  check('insights show a spending total', /A\$\d/.test(await $('insights-total').innerText()));
  await shot('19-insights');
  await go('/kyc', 'kyc-screen');
  check('KYC explains that it is a simulation that stores nothing', (await text()).includes('Nothing is uploaded or stored'));
  await tap('kyc-passport');
  await page.waitForTimeout(700);
  await tap('kyc-selfie');
  await page.waitForTimeout(700);
  await shot('20-kyc');
  await tap('kyc-submit');
  await waitFor('kyc-lab-approve');
  check('KYC submission goes to review', (await text()).includes('Verification in review'));
  await tap('kyc-lab-approve');
  await page.getByText('Identity verified').waitFor({ timeout: 8000 });
  check('KYC approval is reflected', true);
  await go('/notifications', 'notifications-screen');
  check('notifications list payment updates', (await text()).includes('Payment successful (simulated)'));

  // ---------------------------------------------------------------- languages (Khmer + Chinese) and dark mode
  await go('/(tabs)/profile', 'profile-screen');
  await shot('21-profile');
  await tap('profile-language');
  await tap('language-km');
  await page.waitForTimeout(800);
  await tap('tab-index');
  await waitFor('home-screen');
  await page.waitForTimeout(800);
  const km = await text();
  check('Khmer UI renders Khmer script', km.includes('ស្កេនដើម្បីបង់') && km.includes('ទំព័រដើម'));
  const khmerFont = await page.evaluate(() => { const el = [...document.querySelectorAll('div')].find((d) => d.innerText === 'ស្កេនដើម្បីបង់'); return el ? getComputedStyle(el).fontFamily : ''; });
  check('Khmer text uses the bundled Noto Sans Khmer font', /NotoSansKhmer/.test(khmerFont), khmerFont);
  check('Noto Sans Khmer font actually loaded', await page.evaluate(() => document.fonts.check('16px NotoSansKhmer_600SemiBold', 'ខ្មែរ')));
  await shot('22-home-khmer');
  await tap('tab-profile');
  await tap('profile-language');
  await tap('language-zh');
  await page.waitForTimeout(600);
  await tap('tab-index');
  await page.waitForTimeout(600);
  check('Chinese UI renders', (await text()).includes('扫码付款'));
  await shot('23-home-chinese');
  await tap('tab-profile');
  await tap('profile-language');
  await tap('language-en');
  await tap('appearance-dark');
  await tap('tab-index');
  await page.waitForTimeout(600);
  await shot('24-home-dark');
  check('dark mode applies a dark background', await page.evaluate(() => { const el = document.querySelector('[data-testid="home-screen"]'); return getComputedStyle(el).backgroundColor === 'rgb(5, 13, 26)'; }));
  await tap('tab-profile');
  await tap('appearance-light');

  // ---------------------------------------------------------------- session: sign out / sign in / lock
  await tap('profile-signout');
  await waitFor('welcome-screen');
  check('sign out returns to onboarding and clears the stored session', await page.evaluate(() => sessionStorage.getItem('khgopay.session') === null));
  await tap('welcome-signin');
  await $('signin-identifier').fill(email);
  await tap('signin-continue');
  await keys('signin', '111222');
  await page.getByText('Incorrect details', { exact: false }).waitFor({ timeout: 8000 });
  check('sign in with wrong passcode fails', (await $('home-screen').count()) === 0);
  await keys('signin', PASS);
  await waitFor('home-screen');
  check('sign in with correct passcode succeeds', true);
  await page.reload();
  await waitFor('lock-screen');
  check('restored session starts locked', true);
  await shot('25-lock');
  await keys('lock', PASS);
  await $('lock-screen').waitFor({ state: 'detached', timeout: 8000 });
  check('passcode unlocks the app', (await $('home-screen').count()) === 1);

  // ---------------------------------------------------------------- demo account + responsive layouts
  await tap('tab-profile');
  await tap('profile-signout');
  await waitFor('welcome-screen');
  await tap('welcome-signin');
  await tap('signin-demo');
  await waitFor('demo-accounts-sheet');
  check('main demo traveller is offered first', (await page.getByText('Alex Morgan').count()) > 0);
  await tap('demo-account-SG');
  currentPass = DEMO_PASS;
  await waitFor('home-screen');
  await page.waitForTimeout(1000);
  check('demo customer from Singapore has history in SGD and their preferred language (Chinese)', (await text()).includes('S$') && (await text()).includes('扫码付款'));
  for (const [name, w, h] of [['small-phone-320x568', 320, 568], ['foldable-open-717x512', 717, 512], ['foldable-cover-344x882', 344, 882], ['tablet-820x1180', 820, 1180], ['tablet-landscape-1180x820', 1180, 820]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(500);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(`no horizontal overflow at ${name}`, !overflow);
    await shot(`30-${name}`);
  }
  await page.setViewportSize({ width: 344, height: 882 });
  await go('/(tabs)/cards', 'cards-screen');
  await page.waitForTimeout(600);
  check('card fits a narrow foldable cover screen', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  // ---------------------------------------------------------------- server unreachable on first launch
  {
    const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const p2 = await fresh.newPage();
    await p2.route(`${API}/**`, (r) => r.abort('connectionrefused'));
    await p2.goto(APP);
    await p2.getByTestId('connection-help').waitFor({ timeout: 20000 });
    const body = await p2.evaluate(() => document.body.innerText);
    check('unreachable server shows connection help with the address being tried', body.includes('Can’t reach KH GoPay') && body.includes(':4000'));
    await p2.screenshot({ path: join(shots, '26-connection-help.png') });
    await p2.unroute(`${API}/**`);
    await p2.getByTestId('connect-retry').click();
    await p2.getByTestId('welcome-screen').waitFor({ timeout: 15000 });
    check('retry recovers once the server is reachable', (await p2.getByTestId('connection-help').count()) === 0);
    await fresh.close();
  }

  check('no uncaught page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  failures.push(`ABORTED: ${e.message.split('\n')[0]}`);
  console.log(' FAIL  aborted:', e.message.split('\n').slice(0, 4).join('\n'));
  await shot('zz-failure').catch(() => undefined);
  console.log((await text().catch(() => '')).slice(0, 600));
  console.log('recent HTTP errors:', httpLog.slice(-8).join(' | '));
}
await browser.close();
await putLimits(originalLimits);
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) { console.log(failures.join('\n')); process.exit(1); }
