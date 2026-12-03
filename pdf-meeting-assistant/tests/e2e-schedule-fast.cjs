// TEST-ONLY: the optional "cheaper model first" setting for schedule reading. SIMULATED AI (mock).
// The lane must be started with MAS_EXTRA_CONFIG='"schedule_model_fast":"claude-haiku-5-5"'.
// The mock makes the fast model unsure about one session of the programme, so that document must be read
// again by the main model; a clear invitation must be accepted from the fast model alone.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const FX = path.join(__dirname, 'fixtures', 'schedule');
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message}`); failed++; } }
const mockModels = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).body.model) : []; };

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] })).newPage();
  await page.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); });
  const open = async (f) => { await page.setInputFiles('#file-input', { name: f, mimeType: 'application/pdf', buffer: fs.readFileSync(path.join(FX, f)) }); await page.waitForFunction((n) => window.__mas.state.doc && window.__mas.state.doc.name === n && window.__mas.viewer.pages.length, f, { timeout: 60000 }); };

  await step('1. Sign in', async () => {
    await page.goto(BASE);
    await page.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
  });
  await step('2. Clear invitation → accepted from the fast model alone (one request)', async () => {
    await open('invite-letter.pdf');
    const n0 = mockModels().length;
    const r = await page.evaluate(() => window.__mas.scheduleRaw());
    const used = mockModels().slice(n0);
    assert(r.meta.models.join() === 'claude-haiku-5-5' && used.length === 1 && /haiku/.test(used[0]), JSON.stringify({ meta: r.meta.models, used }));
    assert(r.events[0].date === '2026-12-18', 'answer kept');
    return 'models: ' + r.meta.models.join(' → ');
  });
  await step('3. Programme with an unsure session → read again by the main model; its answer is the one returned', async () => {
    await page.evaluate(() => document.getElementById('btn-new').click());
    await open('programme.pdf');
    const n0 = mockModels().length;
    const r = await page.evaluate(() => window.__mas.scheduleRaw());
    const used = mockModels().slice(n0);
    assert(r.meta.models.join() === 'claude-haiku-5-5,claude-opus-5-5' && used.length === 2, JSON.stringify({ meta: r.meta.models, used }));
    assert(r.events.every((e) => e.confidence === 'high') && r.events.length === 3, 'main model answer: ' + r.events.map((e) => e.confidence));
    return 'models: ' + r.meta.models.join(' → ');
  });
  await step('4. An unknown model name in a comparison request is refused (on production servers the request field is ignored unless schedule_eval_allowed is on — a config check, not exercised here)', async () => {
    const r = await page.evaluate(() => window.__mas.scheduleRaw('claude-not-a-model').catch((e) => ({ err: e.code })));
    assert(r.err === 'bad_field', 'unknown model refused: ' + JSON.stringify(r));
  });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} passed`);
  process.exit(failed ? 1 : 0);
})();
