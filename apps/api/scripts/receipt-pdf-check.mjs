/**
 * PDF receipt check (developer tool).
 *
 * Signs in as the demo traveller, pays a demo KHQR, downloads the server-rendered receipt in every
 * language and layout, prints each one to a real PDF with headless Chromium (the same WebKit/Blink
 * print path class used by expo-print), and verifies with `pdftotext` that the PDF contains the
 * required fields, the demonstration watermark, and correctly encoded Khmer and Chinese text.
 *
 * Usage: API on :4000 (demo, seeded), Chromium via Playwright, poppler-utils installed.
 *   node apps/api/scripts/receipt-pdf-check.mjs [outDir]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const API = process.env.API_URL ?? 'http://localhost:4000';
const out = process.argv[2] ?? join(process.cwd(), 'receipt-pdfs');
mkdirSync(out, { recursive: true });

const call = async (method, path, body, token, headers = {}) => {
  const r = await fetch(API + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(j)}`);
  return j;
};

const { passcode } = await call('GET', '/v1/lab/demo-accounts');
const login = await call('POST', '/v1/auth/login', { identifier: 'demo.tourist@example.com', passcode, device: { deviceId: 'pdf-check-device' } });
const token = login.accessToken;
const { cards } = await call('GET', '/v1/cards', null, token);
const card = cards.find((c) => c.isDefault) ?? cards[0];
const { demoKhqr } = await call('GET', '/v1/lab', null, token);
const hotel = demoKhqr.find((d) => d.id === 'dynamic-usd-hotel').payload;
const { quote } = await call('POST', '/v1/quotes', { qrPayload: hotel, cardId: card.id }, token);
const { stepUpToken } = await call('POST', '/v1/auth/step-up', { method: 'passcode', passcode }, token);
const { payment } = await call('POST', '/v1/payments', { quoteId: quote.id, stepUpToken, confirmDuplicate: true }, token, { 'idempotency-key': `pdf-check-${Date.now()}-abcdef` });

const expect = {
  en: ['KH GoPay', 'Payment receipt', 'DEMO Angkor Hotel', 'Demo Bank', payment.reference, '$48.50 USD', '1 USD = 1.5276', 'Service fee', 'Visa', '4242', 'DEMONSTRATION', 'NOT been paid'],
  km: ['បង្កាន់ដៃបង់ប្រាក់', 'អ្នកលក់មិនបានទទួលប្រាក់ទេ', 'ថ្លៃសេវា', payment.reference, '$48.50 USD'],
  zh: ['付款收据', '商家并未收到款项', '服务费', payment.reference, '$48.50 USD'],
};
const browser = await chromium.launch();
const page = await browser.newPage();
let failures = 0;
for (const lang of ['en', 'km', 'zh']) {
  for (const layout of ['a4', 'compact']) {
    const { html, filename } = await call('GET', `/v1/payments/${payment.id}/receipt?lang=${lang}&layout=${layout}`, null, token);
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const file = join(out, filename.replace('.pdf', `-${lang}.pdf`));
    writeFileSync(file, await page.pdf({ preferCSSPageSize: true, printBackground: true }));
    const text = execFileSync('pdftotext', ['-enc', 'UTF-8', file, '-']).toString('utf8').normalize('NFC');
    const compact = text.replace(/\s+/g, ' ');
    // pdftotext inserts spaces inside some Khmer clusters and cannot read rotated text, so compare
    // with whitespace removed; the rotated watermark is checked in the HTML and in the PNG preview.
    const squash = (v) => v.normalize('NFC').replace(/\s+/g, '').toLowerCase();
    const has = (v) => squash(text).includes(squash(v));
    // The compact (phone) layout shows the merchant amount without the currency code.
    const wanted = layout === 'compact' ? expect[lang].map((v) => (v === '$48.50 USD' ? '$48.50' : v)) : expect[lang];
    const missing = wanted.filter((v) => !has(v));
    if (!html.includes('class="wm"') || !html.includes('DEMONSTRATION')) missing.push('watermark in document');
    const replacement = /�/.test(text);
    const ok = missing.length === 0 && !replacement;
    if (!ok) failures++;
    console.log(`${ok ? '  ok  ' : ' FAIL '} ${lang}/${layout} → ${file}${missing.length ? `  missing: ${missing.join(' | ')}` : ''}${replacement ? '  (replacement characters found)' : ''}`);
    if (layout === 'a4') execFileSync('pdftoppm', ['-png', '-r', '80', '-f', '1', '-l', '1', file, file.replace(/\.pdf$/, '')]);
  }
}
await browser.close();
console.log(failures ? `${failures} receipt check(s) failed` : 'All receipt PDFs contain the required text.');
process.exit(failures ? 1 : 0);
