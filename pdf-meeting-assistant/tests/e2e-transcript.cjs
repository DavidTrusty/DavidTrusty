// v3.1 transcript search and audio time marks through the real screens (Chromium fake microphone; recording switched
// on for this test server only). Library search also finds words in drafts, in minutes AND the meeting record they were
// drafted from, and in notes of recording marks; tapping a hit opens the draft or plays the recording from the mark.
// Usage: MAS_EXTRA_CONFIG='"allow_recording":true' bash tests/run-local-port.sh L; BASE=… node tests/e2e-transcript.cjs
const pw = require('playwright');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

(async () => {
  const browser = await pw.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ ...pw.devices['Galaxy Tab S4 landscape'], permissions: ['microphone'] });
  await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.lang', '"en"'); });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const posts = []; page.on('request', (r) => { if (r.method() === 'POST') posts.push(r.url()); });
  const M = (fn, a) => page.evaluate(fn, a);
  const search = async (q) => {
    await page.click('#appnav [data-nav="home"]').catch(() => {});
    await M((q) => { const el = document.getElementById('lib-search'); el.hidden = false; el.value = q; el.dispatchEvent(new Event('input', { bubbles: true })); }, q);
  };

  await step('1. Setup: signed in, library on, one synthetic document; a minutes draft whose meeting record holds a word not in the minutes', async () => {
    await page.goto(BASE);
    await page.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
    await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
    await page.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer.pdf'));
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 60000 });
    await M(() => document.getElementById('btn-new').click());
    await M(() => window.__mas.writer.load());
    await M(() => window.__mas.writer.putDraft({ id: 'dmin1', title: 'SYNTHETIC weekly meeting minutes', kind: 'minutes', text: 'Decisions: proceed.', record: 'H.E. SYNTHETIC said the BRIDGEWORKS budget must be checked again before the next meeting.' }));
    return 'draft stored';
  });

  await step('2. Searching a word that is only in the meeting record finds the minutes, labelled "original meeting record"', async () => {
    await search('bridgeworks');
    await page.waitForSelector('#lib-x-head', { timeout: 10000 });
    const items = await page.$$eval('.lib-x', (l) => l.map((x) => ({ k: x.dataset.x, t: x.textContent })));
    assert(items.length === 1 && items[0].k === 'd:dmin1' && /original meeting record/.test(items[0].t) && /BRIDGEWORKS/.test(items[0].t), JSON.stringify(items));
    return items[0].t.trim().replace(/\s+/g, ' ').slice(0, 90);
  });

  await step('3. Tapping the hit opens that draft in Writing', async () => {
    await page.click('.lib-x [data-a="x"]');
    await page.waitForFunction(() => window.__mas.writer.isOpen && window.__mas.writer.id === 'dmin1', null, { timeout: 10000 });
    return 'opened';
  });

  let recId;
  await step('4. While recording, "Mark" records the time and an optional note; recording keeps running', async () => {
    await M(() => window.__mas.writer.close && window.__mas.writer.close());
    await M(() => window.__mas.recorder.load());
    await M(() => { window.__mas.recorder.start(); });
    await page.waitForSelector('#rc-name');
    await page.fill('#rc-name', 'SYNTHETIC recording');
    await page.click('#dialog-ok');
    await page.waitForSelector('#rec-bar #rec-mark', { timeout: 15000 });
    await page.waitForFunction(() => document.getElementById('rec-time').textContent >= '00:02', null, { timeout: 10000 });
    await page.click('#rec-mark');
    await page.waitForFunction(() => !document.getElementById('dialog').hidden && document.getElementById('dialog-input').type === 'text');
    await page.fill('#dialog-input', 'ROADPLAN vote taken');
    await page.click('#dialog-ok');
    assert(await M(() => window.__mas.recorder.recording), 'recording stopped by the mark');
    await page.waitForFunction(() => document.getElementById('rec-time').textContent >= '00:04', null, { timeout: 10000 });
    await page.click('#rec-stop');
    await page.waitForFunction(() => !window.__mas.recorder.recording && window.__mas.recorder.list[0].done, null, { timeout: 15000 });
    const meta = await M(() => window.__mas.recorder.list[0]);
    recId = meta.id;
    assert(meta.marks.length === 1 && meta.marks[0].ms >= 1500 && meta.marks[0].note === 'ROADPLAN vote taken', JSON.stringify(meta.marks));
    return 'mark at ' + Math.round(meta.marks[0].ms / 1000) + ' s';
  });

  await step('5. Searching the mark note finds the recording; tapping plays it from the mark', async () => {
    await search('roadplan');
    await page.waitForSelector('.lib-x[data-x^="r:"]', { timeout: 10000 });
    const t = await page.textContent('.lib-x[data-x^="r:"]');
    assert(/recording mark/.test(t) && /ROADPLAN/.test(t), t);
    await page.click('.lib-x[data-x^="r:"] [data-a="x"]');
    await page.waitForSelector('#rc-audio');
    await page.waitForSelector('#rc-marks [data-seek]');
    const pos = await page.waitForFunction(() => { const a = document.getElementById('rc-audio'); return a && a.currentTime >= 1 ? a.currentTime : false; }, null, { timeout: 10000 }).then((h) => h.jsonValue());
    await page.click('#dialog-ok');
    return 'playback started at ' + pos.toFixed(1) + ' s';
  });

  await step('6. Nothing was sent to the server for searching or marking (only the app\'s own sign-in / sync calls)', async () => {
    const bad = posts.filter((u) => !/api\/(login|session|ping|verify-password|security|sync)\.php/.test(u));
    assert(!bad.length, bad.join(', '));
    return posts.length + ' POSTs, none for search';
  });

  await step('7. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} transcript search / audio mark steps passed`);
  process.exit(failed ? 1 : 0);
})();
