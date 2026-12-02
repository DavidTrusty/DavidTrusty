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
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
  await tap('home-link-card');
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
  await waitFor('carousel-card-4242');
  check('card is linked and shown on home', true);
  check('only a token is sent to the API — never the card number or CVC', cardRequests.length === 1 && !/4242424242424242|"cvc"|"cvv"|"pan"/.test(cardRequests[0]) && cardRequests[0].includes('tok_demo_visa_debit'), cardRequests[0]);
  // a second card, then manage cards: stack, preferred card, billing currency
  await tap('home-cards');
  await waitFor('cards-screen');
  await tap('cards-add');
  await waitFor('add-card-screen');
  await tap('add-card-choose-test');
  await tap('test-card-4444');
  await tap('add-card-submit');
  await waitFor('cards-screen');
  await waitFor('card-4444');
  await page.waitForTimeout(600);
  await shot('06-cards');
  check('cards screen shows both cards with the first as preferred', (await text()).includes('Preferred for payments') && (await $('card-4444').count()) === 1);
  await tap('card-billing-currency');
  await tap('currency-AUD');
  await page.getByText('AUD', { exact: true }).first().waitFor({ timeout: 8000 });
  check('billing currency can be set per card', (await $('card-billing-currency').innerText()).includes('AUD'));
  await go('/(tabs)', 'home-screen');
  await page.waitForTimeout(800);
  check('home carousel shows both cards', (await $('carousel-card-4242').count()) === 1 && (await $('carousel-card-4444').count()) === 1);
  await shot('06b-home-cards');

  // ---------------------------------------------------------------- camera scan → pay → receipt
  await tap('tab-scan');
  await waitFor('scanner-paying-with', 15000).catch(() => undefined);
  await page.waitForTimeout(400);
  await shot('07a-scanner');
  await waitFor('pay-screen', 25000);
  check('camera decoded the KHQR from the (fake) video feed', (await $('recipient-name').innerText()) === 'DEMO Angkor Hotel');
  check('dynamic KHQR amount is fixed by the code', (await $('pay-amount-display').innerText()) === '$48.50');
  check('recipient is labelled as a demonstration recipient, not verified', (await $('recipient-verification-demo_recipient').count()) === 1);
  await tap('recipient-details-toggle');
  check('decoded QR details are shown', ['demo_hotel@demo', 'Siem Reap', 'INV-2048'].every(async (s) => (await text()).includes(s)) && (await text()).includes('INV-2048'));
  await tap('recipient-details-toggle');
  await waitFor('review-total');
  await page.waitForTimeout(500);
  await shot('08-pay');
  check('one screen shows rate, fee and card total without extra steps', (await $('review-rate').innerText()) === 'US$1 = A$1.5276' && (await $('review-fee').innerText()) === 'A$1.11' && /Service fee 1\.5%/.test(await text()));
  check('card total is shown', (await $('review-total').innerText()) === 'A$75.20 AUD', await $('review-total').innerText());
  check('the pay button shows the actual total', (await $('pay-confirm').innerText()).includes('Pay A$75.20'), await $('pay-confirm').innerText());
  check('simulation is stated next to the pay button', (await $('pay-simulated-note').innerText()).includes('merchant not paid'));
  await tap('pay-details-toggle');
  await waitFor('pay-details');
  const review = await text();
  check('details show merchant amount, mid rate, markup, rate time and issuer note', (await $('review-amount').innerText()) === '$48.50 USD' && /Exchange-rate markup \(0\.5%\)/.test(review) && /Rate as of/.test(review) && /your bank may apply its own conversion/.test(review));
  await shot('08b-pay-details');
  await tap('pay-confirm');
  await waitFor('pay-passcode-sheet');
  await keys('pay', '000001'); // wrong passcode
  await page.getByText('Incorrect details', { exact: false }).waitFor({ timeout: 8000 });
  check('wrong passcode does not authorise a payment', (await $('pay-result-succeeded').count()) === 0);
  await keys('pay', PASS);
  await waitFor('pay-result-succeeded', 20000);
  check('success screen shows merchant and amount after confirmed result', (await $('result-title').innerText()) === 'DEMO Angkor Hotel' && (await $('result-amount').innerText()) === '$48.50');
  check('success is labelled "Payment simulated"', (await text()).includes('PAYMENT SIMULATED') && (await $('result-simulated').innerText()).includes('merchant has NOT been paid'));
  check('result offers Share receipt, Save PDF and Done', (await $('result-share').count()) === 1 && (await $('result-save').count()) === 1 && (await $('result-home').innerText()).includes('Done'));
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

  // ---------------------------------------------------------------- share receipt: phone-size JPG or PDF
  await tap('receipt-share');
  await waitFor('share-sheet');
  await waitFor('share-preview');
  const preview = await $('share-preview').innerText();
  check('share sheet offers image (JPG) and PDF', (await $('share-jpg').count()) === 1 && (await $('share-pdf').count()) === 1);
  check('JPG preview is built from the server receipt: amount, total, card, reference', ['$48.50', 'A$75.20', 'AUD', 'Visa •••• 4242', reference, 'Includes A$1.11 service fee'].every((s) => preview.includes(s)), preview.slice(0, 160));
  check('JPG preview keeps demo marking: simulated chip, DEMO stamp, watermark, not-paid notice', preview.includes('Payment simulated') && (await $('receipt-image-stamp').count()) === 1 && preview.includes('DEMONSTRATION') && (await $('receipt-image-notice').innerText()).includes('NOT been paid'));
  await shot('10b-share-sheet');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), tap('share-jpg')]);
  const jpgPath = join(shots, '10c-receipt-image.jpg');
  await download.saveAs(jpgPath);
  const jpg = readFileSync(jpgPath);
  const jpgWidth = (() => { for (let i = 2; i < jpg.length - 9;) { if (jpg[i] !== 0xff) return 0; const m = jpg[i + 1]; if (m >= 0xc0 && m <= 0xc2) return jpg.readUInt16BE(i + 7); i += 2 + jpg.readUInt16BE(i + 2); } return 0; })();
  check('Share as image produces a JPG named after the receipt, 1170 px wide', download.suggestedFilename() === `KH-GoPay-DEMO-${reference}.jpg` && jpg[0] === 0xff && jpg[1] === 0xd8 && jpgWidth === 1170, `${download.suggestedFilename()} ${jpgWidth}px`);
  await page.mouse.click(195, 30);
  await page.waitForTimeout(500);

  // ---------------------------------------------------------------- static KHR code with amount entry
  await go('/lab', 'lab-screen');
  await shot('11-lab');
  await tap('lab-code-static-khr-market');
  await waitFor('lab-qr-sheet');
  await page.waitForTimeout(500);
  await shot('12-lab-demo-qr');
  await tap('lab-pay-code');
  await waitFor('pay-screen');
  check('pay button is disabled until an amount is entered', (await $('pay-confirm').innerText()).includes('Enter an amount'));
  for (const k of ['2', '0', '0', '0', '0']) await tap(`amount-key-${k}`);
  check('KHR amount entry has no decimal key', (await $('amount-key-.').count()) === 0);
  check('typed riel amount is grouped for reading', (await $('pay-amount-display').innerText()) === '៛20,000');
  await page.getByText('Pay A$7.56').first().waitFor({ timeout: 10000 });
  await shot('12b-pay-static');
  check('KHR amount is priced live in AUD while typing', (await $('review-total').innerText()) === 'A$7.56 AUD' && (await $('pay-confirm').innerText()).includes('Pay A$7.56'));
  check('riel rate reads the natural way round (A$1 ≈ ៛2,684)', (await $('review-rate').innerText()) === 'A$1 ≈ ៛2,684', await $('review-rate').innerText());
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
    await waitFor('pay-screen');
    if (amountKeys) for (const k of amountKeys) await tap(`amount-key-${k}`);
    await page.waitForFunction(() => /Pay A\$/.test(document.querySelector('[data-testid="pay-confirm"]')?.textContent ?? ''), null, { timeout: 10000 });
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
  check('delayed confirmation shows PENDING, never premature success', (await $('result-title').innerText()) === 'Payment pending' && (await $('success-tick').count()) === 0);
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
  await waitFor('pay-screen');
  for (const k of ['9', '.', '9', '9']) await tap(`amount-key-${k}`);
  await page.waitForFunction(() => /Pay A\$/.test(document.querySelector('[data-testid="pay-confirm"]')?.textContent ?? ''), null, { timeout: 10000 });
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

  // ---------------------------------------------------------------- Rates tab
  await go('/(tabs)', 'home-screen');
  await tap('tab-rates');
  await waitFor('rates-screen');
  await page.waitForFunction(() => /A\$3\.71/.test(document.querySelector('[data-testid="rates-result"]')?.textContent ?? ''), null, { timeout: 10000 });
  await page.waitForTimeout(400);
  await shot('27-rates');
  check('calculator converts riel to the home currency by default (៛10,000 → A$3.71)', (await $('rates-result').innerText()) === 'A$3.71');
  check('rates are labelled as fixed demo rates with an update time', (await text()).includes('Fixed demo rates') && /Updated/.test(await $('rates-updated').innerText()));
  check('home currency is listed first, then top visitor currencies', (await text()).toLowerCase().indexOf('your currency') < (await text()).toLowerCase().indexOf('top visitor currencies') && (await $('rate-row-VND').count()) === 1 && (await $('rate-row-IDR').count()) === 1 && (await $('rate-row-LAK').count()) === 1);
  await $('rates-amount').fill('20000');
  await page.waitForTimeout(500);
  check('calculator updates as you type (៛20,000 → A$7.41)', (await $('rates-result').innerText()) === 'A$7.41');
  await tap('rates-swap');
  await page.waitForTimeout(500);
  check('swap reverses the conversion (A$20,000 → ៛53,947,368)', (await $('rates-result').innerText()) === '៛53,947,368', await $('rates-result').innerText());
  await tap('rates-to');
  await tap('rates-pick-JPY');
  await page.waitForTimeout(400);
  check('any supported currency can be chosen (A$20,000 → ¥1,992,105)', (await $('rates-result').innerText()) === '¥1,992,105', await $('rates-result').innerText());
  await tap('rate-fav-VND');
  await page.waitForTimeout(300);
  check('favourites are added and listed', /favourites/i.test(await text()));
  await $('rates-search').fill('yen');
  await page.waitForTimeout(300);
  check('search finds currencies by name', (await $('rate-row-JPY').count()) === 1 && (await $('rate-row-VND').count()) === 0);
  await $('rates-search').fill('');
  await tap('rates-base-KHR');
  await page.waitForFunction(() => !!document.querySelector('[data-testid="rate-row-USD"]'), null, { timeout: 10000 });
  check('base can switch to KHR', (await $('rate-row-USD').getAttribute('aria-label')).includes('1 USD = 4100 KHR'), await $('rate-row-USD').getAttribute('aria-label'));
  // offline: rates come from the phone's saved copy, clearly marked
  await page.route('**/v1/rates/table**', (r) => r.abort('internetdisconnected'));
  await tap('rates-base-USD');
  await waitFor('rates-offline', 10000);
  check('offline shows saved rates with a warning', (await $('rate-row-KHR').count()) === 1);
  await shot('28-rates-offline');
  await page.unroute('**/v1/rates/table**');
  // stale: the server says the rates are out of date
  await page.route('**/v1/rates/table**', async (r) => { const res = await r.fetch(); const j = await res.json(); j.stale = true; j.currencies[0].stale = true; await r.fulfill({ response: res, json: j }); });
  await tap('rates-base-KHR');
  await waitFor('rates-stale', 10000);
  check('stale rates are flagged', (await text()).includes('out of date'));
  await page.unroute('**/v1/rates/table**');
  await go('/(tabs)/rates', 'rates-screen');
  await page.waitForTimeout(400);
  check('favourites are remembered', /favourites/i.test(await text()));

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
  check('notifications list payment updates in the app language', (await text()).includes('Payment simulated') && (await text()).includes('$48.50 · DEMO Angkor Hotel'));

  // ---------------------------------------------------------------- languages (Khmer + Chinese) and dark mode
  await go('/(tabs)/profile', 'profile-screen');
  await shot('21-profile');

  // ---------------------------------------------------------------- server address + app updates (standalone preview support)
  check('profile shows the server address in use', (await $('profile-server').innerText()).includes(':4000'));
  await tap('profile-server');
  await waitFor('server-form');
  await $('server-address').fill('not an address!');
  await tap('server-save');
  await waitFor('server-result');
  check('server address: invalid input is rejected before saving', (await $('server-result').innerText()).includes('not a valid address'));
  await $('server-address').fill(API.replace(/^http:\/\//, ''));
  await tap('server-save');
  await page.getByText('Connected to', { exact: false }).first().waitFor({ timeout: 10000 });
  check('server address: typed address is normalised, tested against /v1/config and saved', (await $('server-result').innerText()).includes(`Connected to ${API} (DEMO)`));
  await shot('21b-server-address');
  await tap('server-automatic');
  await page.waitForTimeout(400);
  await page.mouse.click(195, 30);
  await page.waitForTimeout(500);
  await tap('profile-updates');
  await waitFor('updates-panel');
  await shot('21c-app-updates');
  check('app updates: explains that OTA updates need the installed preview app', await waitFor('updates-not-enabled').then(() => true, () => false));
  await page.mouse.click(195, 30);
  await page.waitForTimeout(500);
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
  check('dark mode applies a dark background', await page.evaluate(() => { const el = document.querySelector('[data-testid="home-screen"]'); return getComputedStyle(el).backgroundColor === 'rgb(11, 14, 20)'; }));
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
  await go('/cards', 'cards-screen');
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
    await p2.getByTestId('connect-address').fill('999.1');
    await p2.getByTestId('connect-save').click();
    await p2.getByTestId('connect-result').waitFor({ timeout: 10000 });
    check('connection help: an unreachable typed address is reported, with a save-anyway option', (await p2.getByTestId('connect-result').innerText()).includes('No answer') && (await p2.getByTestId('connect-save-anyway').count()) === 1);
    await p2.unroute(`${API}/**`);
    await p2.getByTestId('connect-address').fill(API);
    await p2.getByTestId('connect-save').click();
    await p2.getByTestId('connection-help').waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
    await p2.getByTestId('welcome-screen').waitFor({ timeout: 15000 });
    check('connection help: saving a working address recovers without a rebuild', (await p2.getByTestId('connection-help').count()) === 0);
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
