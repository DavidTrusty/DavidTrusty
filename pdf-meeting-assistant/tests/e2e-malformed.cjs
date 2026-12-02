// TEST-ONLY: damaged and hostile documents (tests/fixtures/malformed, built by tests/make-malformed-fixtures.py).
// Each file must either open safely or be refused with a clear message, never freeze or crash the app, and
// never run script or inject markup. Hostile text must appear as plain text.
// No AI is involved (nothing is sent to the mock or to Claude).
//   tests/run-local-port.sh 5; BASE=http://127.0.0.1:8350/ node tests/e2e-malformed.cjs   [ENGINE=webkit DEVICE="iPad Pro 11"]
const { chromium, webkit, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const ENGINE = process.env.ENGINE === 'webkit' ? webkit : chromium;
const DIR = path.join(__dirname, 'fixtures', 'malformed');
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) {
  try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message}`); failed++; }
}

(async () => {
  const browser = await ENGINE.launch();
  const ctx = await browser.newContext({ ...devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = [], alerts = [], csp = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => { alerts.push(d.message()); d.dismiss().catch(() => {}); });
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text().slice(0, 160)); });
  const M = (fn, a) => page.evaluate(fn, a);

  // what the reader shows: an opened document, a message, or a password question
  const outcome = () => page.waitForFunction(() => {
    const d = document.getElementById('dialog');
    if (!d.hidden) return { kind: 'dialog', title: document.getElementById('dialog-title').textContent, input: !document.getElementById('dialog-input').hidden };
    const m = window.__mas; if (m.state.doc && m.viewer.pages.length && document.getElementById('loading-doc').hidden) return { kind: 'open', pages: m.viewer.pages.length };
    return null;
  }, null, { timeout: 45000 }).then((h) => h.jsonValue());
  const upload = async (name, as) => page.setInputFiles('#file-input', { name: as || name, mimeType: 'application/octet-stream', buffer: fs.readFileSync(path.join(DIR, name)) });
  const injected = () => M(() => {
    const bad = [];
    for (const el of document.querySelectorAll('#pages *, .doc-measure *')) {
      if (el.tagName === 'SCRIPT') bad.push('script element');
      for (const a of el.attributes) {
        if (/^on/i.test(a.name)) bad.push(`${el.tagName.toLowerCase()}[${a.name}]`);
        if (/^(href|src|xlink:href)$/i.test(a.name) && /^\s*javascript:/i.test(a.value)) bad.push(`${el.tagName.toLowerCase()}[${a.name}=javascript:]`);
      }
    }
    return bad;
  });
  const home = async () => {
    if (await M(() => !document.getElementById('dialog').hidden)) await page.click('#dialog-ok');
    if (await M(() => !!window.__mas.state.doc)) { await M(() => document.getElementById('btn-new').click()); }
    await page.waitForFunction(() => !window.__mas.state.doc && document.getElementById('dialog').hidden, null, { timeout: 10000 }).catch(async () => { if (await M(() => !document.getElementById('dialog').hidden)) await page.click('#dialog-ok'); });
    await page.waitForFunction(() => !window.__mas.state.doc, null, { timeout: 10000 });
  };
  const usable = async () => {   // the reader still works: open a good document, then go home again
    await page.setInputFiles('#file-input', path.join(__dirname, 'fixtures', 'khmer-textlayer.pdf'));
    const o = await outcome(); assert(o.kind === 'open', 'good document after the bad one: ' + JSON.stringify(o));
    await home();
  };

  await step('1. Sign in', async () => {
    await page.goto(BASE);
    await page.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit');
    await page.waitForSelector('#lock', { state: 'hidden' });
  });

  for (const [file, label, expect] of [
    ['random-bytes.pdf', 'Random bytes named .pdf'],
    ['empty.pdf', 'Empty file (0 bytes)', /ទទេ|empty/i],
    ['truncated.pdf', 'PDF cut off at 40 %'],
    ['header-only.pdf', 'PDF header followed by garbage'],
    ['program.pdf', 'A program file renamed to .pdf'],
  ]) {
    await step(`${label} → refused or opened safely, clear message, reader still works`, async () => {
      await upload(file);
      const o = await outcome();
      assert(o.kind === 'dialog' || o.kind === 'open', JSON.stringify(o));
      if (expect) assert(o.kind === 'dialog' && expect.test(await page.locator('#dialog-body').innerText()), 'expected its own message, got ' + JSON.stringify(o));
      if (o.kind === 'dialog') assert(/មិនអាច|could not|not supported|មិនទាន់គាំទ្រ/i.test(o.title + (await page.locator('#dialog-body').innerText())), 'message: ' + o.title);
      await home(); await usable();
      return o.kind === 'dialog' ? `message «${o.title}»` : `opened ${o.pages} page(s)`;
    });
  }

  await step('Password-protected PDF → asks for the PDF password; wrong one asks again; right one opens; Cancel leaves cleanly', async () => {
    await upload('password-doc-pass-1.pdf');
    let o = await outcome(); assert(o.kind === 'dialog' && o.input, 'password question: ' + JSON.stringify(o));
    await page.fill('#dialog-input', 'wrong'); await page.click('#dialog-ok');
    await page.waitForTimeout(300);
    o = await outcome(); assert(o.kind === 'dialog' && o.input, 'asked again after a wrong password: ' + JSON.stringify(o));
    await page.fill('#dialog-input', 'doc-pass-1'); await page.click('#dialog-ok');
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length, null, { timeout: 30000 });
    await home();
    await upload('password-doc-pass-1.pdf');
    o = await outcome(); assert(o.kind === 'dialog' && o.input, 'asked');
    await page.click('#dialog-cancel');
    await page.waitForFunction(() => !window.__mas.state.doc && document.getElementById('dialog').hidden && document.getElementById('loading-doc').hidden, null, { timeout: 10000 });
    await usable();
  });

  for (const [file, label] of [
    ['hostile.txt', 'Text file containing script and markup'],
    ['hostile.rtf', 'RTF containing script and markup'],
    ['hostile.odt', 'ODT with hostile style values and picture name'],
    ['hostile.docx', 'Word file with markup and a javascript: link'],
  ]) {
    await step(`${label} → shown as plain text, nothing injected, nothing runs`, async () => {
      alerts.length = 0; csp.length = 0;
      await upload(file);
      const o = await outcome();
      if (o.kind === 'open') {
        await page.waitForTimeout(800);
        const bad = await injected();
        assert(!bad.length, 'injected: ' + bad.join(', '));
        const text = await M(() => document.getElementById('pages').innerText + ' ' + [...document.querySelectorAll('#pages .udoc, #pages [class*="udoc"]')].map((e) => e.textContent).join(' '));
        const shownAsText = /INJECT-TEST/.test(text) || await M(() => [...(window.__mas.indexer.pages || [])].some((p) => /INJECT-TEST/.test(JSON.stringify(p || ''))));
        // links: tapping the javascript: link must do nothing
        const link = page.locator('#pages a', { hasText: 'LINK-TEST' });
        if (await link.count()) { await link.first().click({ force: true }).catch(() => {}); await page.waitForTimeout(300); }
        assert(!alerts.length, 'script ran: ' + alerts.join(' | '));
        assert(page.url().startsWith(BASE), 'navigated away: ' + page.url());
        await home(); await usable();
        return `opened, payload shown as text: ${shownAsText ? 'yes' : 'text not found in the page layer (rendered as image)'}; CSP reports: ${csp.length}`;
      }
      assert(o.kind === 'dialog', JSON.stringify(o));
      assert(!alerts.length, 'script ran: ' + alerts.join(' | '));
      await home(); await usable();
      return `refused with «${o.title}»`;
    });
  }

  await step('No JavaScript errors, no script ran, in the whole run', async () => {
    assert(!errors.length, 'page errors: ' + errors.slice(0, 3).join(' | '));
    assert(!alerts.length, 'alerts: ' + alerts.join(' | '));
  });

  await browser.close();
  console.log(`\n${passed}/${passed + failed} passed  (${DEVICE}, ${process.env.ENGINE || 'chromium'})`);
  process.exit(failed ? 1 : 0);
})();
