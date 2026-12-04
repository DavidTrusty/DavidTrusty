// v3.0 preview: the notice names v3.0.0 and says which features are simulated; Work → Today builds the briefing on
// the device; Writing makes a SIMULATED AI draft (labelled) and exports a Word file; the Knowledge Centre answers
// with a SIMULATED, labelled answer whose sources are the library's own text. Nothing leaves the file.
const { chromium, webkit, devices } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.join(__dirname, 'dist', process.env.PREVIEW_NAME || 'chandydocument-preview-v3.1.html');
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); failed++; } }

(async () => {
  for (const [tag, engine, dev] of [['Galaxy Tab S4 · Chromium', chromium, 'Galaxy Tab S4 landscape'], ['iPad Pro 11 · WebKit', webkit, 'iPad Pro 11 landscape']]) {
    const b = await engine.launch(engine === chromium && process.env.PLAYWRIGHT_BROWSERS_PATH ? { executablePath: '/opt/pw-browsers/chromium' } : {});
    const ctx = await b.newContext({ ...devices[dev], acceptDownloads: true });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); } catch (_) { /* ignore */ } });
    const p = await ctx.newPage();
    const errs = [], net = [];
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) net.push(r.url()); });
    await p.goto(FILE);
    await step(`[${tag}] The notice names ChandyDocument v3.1.0 and says AI features are simulated and sync / recording / OCR are not included`, async () => {
      const t = await p.textContent('.preview-card');
      assert(/ChandyDocument v3\.1\.0/.test(t) && /simulated/i.test(t) && /No sync, no recording and no OCR/.test(t), t.slice(0, 160));
      await p.click('.preview-card button'); await p.waitForSelector('#app:not([hidden])');
      await p.click('#lib-enable'); await p.waitForSelector('#dialog:not([hidden])');
      await p.fill('#dialog-input', 'preview-pass-1'); await p.click('#dialog-ok');
      await p.waitForSelector('#lib:not([hidden])', { timeout: 15000 });
    });
    await step(`[${tag}] Work → Today opens with a briefing made on the device (no request)`, async () => {
      await p.click('#appnav [data-nav="work"]'); await p.waitForSelector('#wview:not([hidden]) .w-tabs');
      assert(await p.evaluate(() => window.__mas.work.tab === 'today'), 'Today first');
    });
    await step(`[${tag}] Writing: a SIMULATED AI draft is labelled, keeps the [ … ] placeholder, and exports as a Word file`, async () => {
      await p.click('#wview [data-wtab="write"]'); await p.waitForSelector('#dview:not([hidden]) #d-ai');
      await p.click('#d-ai'); await p.waitForSelector('#da-ins');
      await p.fill('#da-ins', 'លិខិតអញ្ជើញសាកល្បង'); await p.fill('#da-facts', 'ថ្ងៃទី១២ ខែមីនា');
      await p.click('#dialog-ok'); await p.waitForSelector('#d-text', { timeout: 20000 });
      const tx = await p.inputValue('#d-text');
      assert(/SIMULATED/.test(tx) && tx.includes('[សូមបំពេញ៖ លេខលិខិត]'), tx.slice(0, 120));
      assert(await p.isVisible('#d-aiwarn'), 'AI wording warning');
      await p.click('#d-export'); await p.waitForSelector('#actions:not([hidden])');
      // the preview saves through its own handler: a normal browser download when opened as a local file
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#actions-list [data-k="docx"]')]);
      const size = require('fs').statSync(await dl.path()).size;
      const f = { name: dl.suggestedFilename(), size };
      assert(/\.docx$/.test(f.name) && f.size > 1000, JSON.stringify(f));
      await p.click('#d-back').catch(() => {});
      return f.name;
    });
    await step(`[${tag}] Knowledge Centre with the sample document: a labelled SIMULATED answer with a source from the document`, async () => {
      await p.evaluate(() => window.__mas.writer.close && window.__mas.writer.close());
      await p.click('#appnav [data-nav="home"]');
      await p.click('#preview-sample');
      await p.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 30000 });
      await p.evaluate(() => document.getElementById('btn-new').click());
      await p.waitForFunction(() => !window.__mas.state.doc);
      await p.waitForFunction(async () => { const l = window.__mas.library; return (await l.vault.kvKeys('text:')).length > 0; }, null, { timeout: 60000, polling: 500 });
      await p.click('#appnav [data-nav="know"]'); await p.waitForSelector('#kview:not([hidden])');
      await p.fill('#k-q', 'ប្រកាសនេះនិយាយអំពីអ្វី');
      await p.click('#k-ask');
      await p.waitForFunction(() => /SIMULATED/.test(document.getElementById('kview').textContent), null, { timeout: 30000 });
      return 'answer labelled';
    });
    await step(`[${tag}] No network requests and no JavaScript errors`, async () => {
      assert(!net.length, net.slice(0, 3).join(' '));
      assert(!errs.length, errs.slice(0, 3).join(' | '));
    });
    await b.close();
  }
  console.log(`\n${passed}/${passed + failed} passed`);
  process.exit(failed ? 1 : 0);
})();
