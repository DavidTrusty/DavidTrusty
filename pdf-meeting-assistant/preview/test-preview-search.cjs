// v1.2 preview: real local search/navigation + clearly labelled simulated AI,
// on WebKit with the iPhone 15 profile, loaded from a local file.
const { webkit, devices } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.join(__dirname, 'dist', process.env.PREVIEW_NAME || 'meeting-assistant-preview-v1.9.html');
const FIX = path.join(__dirname, '..', 'tests', 'fixtures');
const SHOTS = path.join(__dirname, 'screenshots');
let fails = 0, n = 0;
async function step(name, fn) { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n')[0]}`); } }
const assert = (c, m) => { if (!c) throw new Error(m); };
(async () => {
  const b = await webkit.launch();
  const ctx = await b.newContext({ ...devices['iPhone 15'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = [], net = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { if (!/^(data|blob|file):/.test(r.url())) net.push(r.url()); });
  const openNav = async (tab) => { if (!(await page.isVisible('#nav'))) await page.click('#btn-search'); if (tab) await page.click(`button[data-tab="${tab}"]`); };
  await step('Open preview, upload 101-page PDF, local index completes', async () => {
    await page.goto(FILE);
    await page.click('.preview-card button');
    await page.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer-long.pdf'));
    await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 120000 });
    return (await page.textContent('#index-status')).trim();
  });
  await step('Local keyword search → page 88, highlight, Back', async () => {
    await openNav('results');
    await page.fill('#search-input', 'មាត្រា ៧៨០');
    await page.click('#search-form button[type="submit"]');
    await page.waitForSelector('.res');
    await page.screenshot({ path: path.join(SHOTS, 'preview12-01-search.png') });
    await page.click('.res >> nth=0');
    await page.waitForTimeout(500);
    const hl = await page.evaluate(() => window.__mas.input.searchHighlight);
    assert(hl && hl.page + 1 === 88, 'page ' + (hl && hl.page + 1));
    await page.screenshot({ path: path.join(SHOTS, 'preview12-02-jump.png') });
    await page.click('#back-pill');
    await page.waitForTimeout(300);
    return 'back to page ' + await page.evaluate(() => window.__mas.viewer.currentPage + 1);
  });
  await step('Table of contents works', async () => {
    await openNav('toc');
    await page.waitForSelector('.toc-row');
    await page.screenshot({ path: path.join(SHOTS, 'preview12-03-toc.png') });
    await page.click('.toc-row >> nth=5');
    await page.waitForTimeout(300);
    assert(await page.evaluate(() => !!window.__mas.input.searchHighlight), 'navigated');
    return (await page.locator('.toc-row').count()) + ' rows';
  });
  await step('Simulated AI search is clearly labelled, finds different wording (ពិន័យ → ទណ្ឌកម្ម)', async () => {
    await openNav('results');
    await page.click('#search-mode button[data-v="ai"]');
    await page.fill('#search-input', 'ពិន័យមន្ត្រី');
    await page.click('#search-form button[type="submit"]');
    await page.waitForSelector('#dialog:not([hidden])');
    assert(/សាកល្បង/.test(await page.textContent('#dialog')), 'consent labelled');
    await page.click('#dialog-ok');
    await page.waitForSelector('.ai-answer');
    const tag = await page.textContent('.ai-answer');
    const first = (await page.locator('.res').evaluateAll((els) => els.slice(0, 3).map((e) => e.textContent.replace(/\s+/g, ' ').trim()))).join(' | ');
    assert(/SIMULATED/.test(tag), 'answer labelled simulated');
    assert(/ទណ្ឌកម្ម|ទោស|ល្មើស/.test(first), 'found penalty passage: ' + first.slice(0, 120));
    await page.screenshot({ path: path.join(SHOTS, 'preview12-04-ai-sim.png') });
    await page.click('#search-mode button[data-v="local"]');
    return first.slice(0, 90);
  });
  await step('Simulated document overview labelled, with limitations', async () => {
    await page.click('#btn-overview');
    await page.waitForSelector('#dialog:not([hidden])');
    await page.click('#dialog-ok');
    await page.waitForFunction(() => { const c = document.querySelector('.card.current'); return c && /ដែនកំណត់/.test(c.textContent) && !c.querySelector('.cursor'); }, null, { timeout: 20000 });
    const t = await page.textContent('.card.current');
    assert(/SIMULATED/.test(t), 'labelled');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOTS, 'preview12-05-overview.png') });
    return 'ok';
  });
  await step('History lists searches and passages', async () => {
    await openNav('history');
    const c = await page.locator('.hist').count();
    assert(c >= 4, 'entries ' + c);
    return c + ' entries';
  });
  await step('Scanned PDF: AI reading says it is unavailable in preview (no fake text)', async () => {
    await page.click('#nav-close');
    if (await page.isVisible('#btn-new')) { await page.click('#btn-new'); await page.click('#dialog-ok'); }
    await page.setInputFiles('#file-input', path.join(FIX, 'khmer-scanned.pdf'));
    await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 60000 });
    await openNav('results');
    await page.click('#btn-transcribe');
    await page.click('#dialog-ok');
    await page.waitForFunction(() => /កំណែសាកល្បង/.test(document.getElementById('nav-results').textContent), null, { timeout: 20000 });
    return 'ok';
  });
  await step('No network requests', async () => { assert(!net.length, net.join(',')); return 'offline-only'; });
  await b.close();
  console.log('Page errors:', errors.length ? errors : 'none');
  console.log(`${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})();
