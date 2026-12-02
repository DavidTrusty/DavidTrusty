// TEST-ONLY: AI request robustness in «សួរ AI» — duplicate taps, a slow answer, an answer that stops
// half-way, a server that never answers, and recovery afterwards.
// SIMULATED AI: every answer comes from tests/mock-anthropic.mjs (no real Claude API call, no credit used).
// The mock's behaviour is switched by writing <STORE>/mock.json.mode. Real timers are used (no fake clock),
// so the stalled and hanging cases wait the app's real 40 s / 45 s limits: this suite takes about 3 minutes.
// Start the lane with PHP_CLI_SERVER_WORKERS=4. PHP's built-in server otherwise handles ONE request at a time,
// and the server side of a stalled answer waits for Claude's 60 s timeout. A Retry would then queue behind it,
// which never happens on the real Apache/LiteSpeed host, where requests run in parallel.
//   PHP_CLI_SERVER_WORKERS=4 tests/run-local-port.sh 5; BASE=http://127.0.0.1:8350/ STORE=/tmp/mas-lane-5 node tests/e2e-ai-robustness.cjs
const { chromium, webkit, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const ENGINE = process.env.ENGINE === 'webkit' ? webkit : chromium;
const MODE = path.join(STORE, 'mock.json.mode');
const setMode = (m) => { if (m) fs.writeFileSync(MODE, m); else try { fs.unlinkSync(MODE); } catch (_) { /* none */ } };
const chatCalls = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => JSON.stringify(r.body.system || '').includes('សួរ AI')).length : 0; };
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) {
  try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message}`); failed++; }
}

(async () => {
  setMode('');
  const browser = await ENGINE.launch();
  const ctx = await browser.newContext({ ...devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const M = (fn, a) => page.evaluate(fn, a);
  const msgs = () => M(() => window.__mas.chat.conv.msgs.map((m) => ({ role: m.role, len: (m.text || '').length, error: m.error || null })));
  const last = async () => (await msgs()).pop();
  const ask = async (q, dbl = false) => { await M(() => window.__mas.chat.setInputMode('type')); await page.fill('#chat-text', q); if (dbl) await page.dblclick('#chat-send'); else await page.click('#chat-send'); };
  const idle = (ms) => page.waitForFunction(() => !window.__mas.chat.busy, null, { timeout: ms });

  await step('1. Sign in, open «សួរ AI»', async () => {
    await page.goto(BASE);
    await page.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit');
    await page.waitForSelector('#lock', { state: 'hidden' });
    await page.click('#home-chat'); await page.waitForSelector('#chat-text', { state: 'visible' });
  });

  await step('2. Double-tap on Send → one request, one answer (the second tap is not taken as Stop)', async () => {
    const n0 = chatCalls();
    await ask('What is a sub-decree?', true); await idle(20000);
    const m = await msgs();
    assert(m.length === 2 && m[1].role === 'assistant' && m[1].len > 10 && !m[1].error, 'answer kept: ' + JSON.stringify(m));
    await page.waitForTimeout(500);
    assert(chatCalls() - n0 === 1, 'requests sent: ' + (chatCalls() - n0));
    return '1 request';
  });

  await step('3. Stop still works once the answer is under way', async () => {
    setMode('slow');
    await ask('Second question');
    await page.waitForFunction(() => { const c = window.__mas.chat; const m = c.conv.msgs[c.conv.msgs.length - 1]; return c.busy && m.text && m.text.length > 0; }, null, { timeout: 15000 });
    await page.click('#chat-send');
    await idle(5000);
    const l = await last();
    assert(l.role === 'assistant' && l.len > 0, 'partial answer kept after Stop: ' + JSON.stringify(l));
    setMode('');
    return 'partial answer kept';
  });

  await step('4. Slow answer (one piece every 3 s) completes, the app stays usable meanwhile', async () => {
    setMode('slow');
    await ask('A slow answer please');
    await page.waitForTimeout(4000);
    // the rest of the app answers while waiting: switch tabs and back
    await page.click('#tab-notes'); await page.waitForTimeout(300); await page.click('#tab-chat');
    const t0 = Date.now(); await idle(90000);
    const l = await last();
    assert(!l.error && l.len > 30, 'slow answer arrived whole: ' + JSON.stringify(l));
    setMode('');
    return `finished ${Math.round((Date.now() - t0) / 1000) + 4} s after sending`;
  });

  await step('5. Answer stops half-way → clear "interrupted" message with Retry after the 40 s limit', async () => {
    setMode('stall');
    const t0 = Date.now();
    await ask('This answer will stop');
    await idle(70000);
    const l = await last();
    assert(l.error === 'stalled', 'error code: ' + JSON.stringify(l));
    assert(await page.locator('.chat-msg.err [data-a="retry"]').count() === 1, 'Retry offered');
    const shown = await page.locator('.chat-msg.err').last().innerText();
    assert(/ការតភ្ជាប់ត្រូវបានកាត់|interrupted/.test(shown), 'message shown: ' + shown.slice(0, 80));
    return `after ${Math.round((Date.now() - t0) / 1000)} s`;
  });

  await step('6. Retry after the interruption gets a full answer', async () => {
    setMode('');
    await page.click('.chat-msg.err [data-a="retry"]'); await idle(20000);
    const l = await last();
    assert(!l.error && l.len > 10, JSON.stringify(l));
  });

  await step('7. Server never answers → "took too long" message with Retry after the 45 s limit', async () => {
    setMode('hang');
    const t0 = Date.now();
    await ask('No answer will come');
    await idle(80000);
    const l = await last();
    assert(l.error === 'api_timeout', 'error code: ' + JSON.stringify(l));
    const shown = await page.locator('.chat-msg.err').last().innerText();
    assert(/យឺតពេក|too long/.test(shown), 'message shown: ' + shown.slice(0, 80));
    assert(await page.locator('.chat-msg.err [data-a="retry"]').count() === 1, 'Retry offered');
    return `${l.error} after ${Math.round((Date.now() - t0) / 1000)} s`;
  });

  await step('8. Retry once the server answers again → full answer; no page errors throughout', async () => {
    setMode('');
    await page.click('.chat-msg.err [data-a="retry"]'); await idle(20000);
    const l = await last();
    assert(!l.error && l.len > 10, JSON.stringify(l));
    assert(!errors.length, 'page errors: ' + errors.join(' | '));
  });

  setMode('');
  await browser.close();
  console.log(`\n${passed}/${passed + failed} passed  (${DEVICE}, ${process.env.ENGINE || 'chromium'})`);
  process.exit(failed ? 1 : 0);
})();
