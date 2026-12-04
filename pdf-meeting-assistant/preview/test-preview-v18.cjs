// v1.8 preview: "សួរ AI" and handwritten questions inside the single-file preview (file://, no server).
// SIMULATED AI: answers are generated locally and labelled; the preview does NOT read handwriting.
// WebKit iPad Pro 11 + WebKit iPhone 15 + Chromium Galaxy Tab S4. Synthetic pointer events, not a physical stylus.
// Usage: PLAYWRIGHT_BROWSERS_PATH=<webkit dir> node preview/test-preview-v18.cjs
const { webkit, chromium, devices } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.join(__dirname, 'dist', process.env.PREVIEW_NAME || 'chandydocument-preview-v2.0.html');
const SHOTS = path.join(__dirname, 'screenshots');
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
(async () => {
  const errors = [];
  for (const r of [{ tag: 'iPad Pro 11 landscape · WebKit', key: 'ipad', engine: webkit, dev: devices['iPad Pro 11 landscape'] }, { tag: 'iPhone 15 · WebKit', key: 'iphone', engine: webkit, dev: devices['iPhone 15'], phone: true }, { tag: 'Galaxy Tab S4 · Chromium', key: 'tablet', engine: chromium, dev: devices['Galaxy Tab S4 landscape'] }]) {
    const browser = await r.engine.launch(r.engine === chromium && process.env.PLAYWRIGHT_BROWSERS_PATH ? { executablePath: '/opt/pw-browsers/chromium' } : {});
    const ctx = await browser.newContext({ ...r.dev });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b) b.click(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {} });
    const page = await ctx.newPage();
    const net = []; page.on('request', (q) => { const u = q.url(); if (!u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('file:')) net.push(u); });
    page.on('pageerror', (e) => errors.push(r.tag + ': ' + e.message));
    const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  [${r.tag}] ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  [${r.tag}] ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); } };
    const M = (fn, a) => page.evaluate(fn, a);
    const answered = (k) => page.waitForFunction((k) => { const c = window.__mas.chat; return !c.busy && c.conv && c.conv.msgs.filter((m) => m.role === 'assistant' && m.text).length >= k; }, k, { timeout: 15000 });
    const write = (type = 'pen', k = 4) => M(([type, k]) => { const el = document.querySelector('.hw-canvas'); const b = el.getBoundingClientRect(); const ev = (t, x, y, p) => el.dispatchEvent(new PointerEvent(t, { pointerType: type, pointerId: 7, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: t === 'pointerup' ? 0 : 1, width: type === 'touch' ? 22 : 1, height: type === 'touch' ? 22 : 1, pressure: p, bubbles: true, cancelable: true })); for (let s = 0; s < k; s++) { const x0 = b.left + 24 + s * 50, y0 = b.top + b.height * 0.4; ev('pointerdown', x0, y0, 0.3); for (let i = 1; i < 30; i++) ev('pointermove', x0 + 14 * Math.sin(i / 4) + i * 0.6, y0 + 15 * Math.cos(i / 5) - 15, 0.3 + 0.4 * Math.abs(Math.sin(i / 7))); ev('pointerup', x0 + 22, y0, 0); } }, [type, k]);

    await page.goto(FILE);
    await step('Preview notice names v2.0.0, Ask AI and handwriting, and says the AI and the handwriting reading are simulated', async () => {
      const t = await page.textContent('.preview-card');
      assert(/v[23]\.0\.0/.test(t) && /simulated/i.test(t) && /សួរ AI/.test(t) && /does not actually read handwriting/.test(t) && /មិនអានអក្សរដៃពិតទេ/.test(t), t.slice(0, 80));
      await page.click('.preview-card button');
      await page.waitForSelector('#app:not([hidden])');
    });
    await step('Ask AI opens without a document; a typed Khmer question gets a labelled SIMULATED answer', async () => {
      await page.click('#home-chat'); await page.waitForSelector('#chat:not([hidden])');
      await page.fill('#chat-text', 'តើអនុក្រឹត្យជាអ្វី?'); await page.click('#chat-send'); await answered(1);
      const a = await page.textContent('.chat-msg.assistant .chat-body');
      assert(/SIMULATED/.test(a) && /មិនមែនពី Claude/.test(a) && /អនុក្រឹត្យជាអ្វី/.test(a), a.slice(0, 80));
      await page.fill('#chat-text', 'And in English?'); await page.click('#chat-send'); await answered(2);
      const b = await M(() => [...document.querySelectorAll('.chat-msg.assistant .chat-body')].pop().textContent);
      assert(/សំណួរទី ២/.test(b), 'follow-up counted: ' + b.slice(0, 80));
      return 'general conversation, 2 turns';
    });
    await step('Handwriting area: write with the pen, undo/redo/clear, full screen; convert shows the labelled sample text; send shows a labelled simulated reading', async () => {
      await page.click('.chat-mode [data-m="hw"]'); await page.waitForTimeout(300);
      await write('pen', 4);
      assert(await M(() => window.__mas.chat.pad.strokes.length) === 4, 'pen strokes');
      await page.click('#hw-undo'); await page.click('#hw-redo');
      await page.click('#hw-full'); await page.waitForTimeout(300);
      const h = await M(() => document.getElementById('hw-pad').offsetHeight);
      assert(h > r.dev.viewport.height * 0.5, 'full-screen pad ' + h);
      await write('pen', 2);
      await page.screenshot({ path: path.join(SHOTS, `preview18-${r.key}-handwriting.png`) }).catch(() => {});
      await page.click('#hw-full'); await page.waitForTimeout(250);
      await page.click('#hw-convert');
      await page.waitForFunction(() => document.getElementById('chat-text').value.length > 5, null, { timeout: 8000 });
      const v = await page.inputValue('#chat-text');
      assert(/អត្ថបទសាកល្បង/.test(v) && /មិនអានអក្សរដៃពិតទេ/.test(v), 'sample text is labelled: ' + v);
      await page.fill('#chat-text', '');
      await page.click('.chat-mode [data-m="hw"]'); await page.waitForTimeout(2900);
      await write('pen', 3);
      await page.click('#hw-send'); await answered(3);
      const u = await M(() => [...document.querySelectorAll('.chat-msg.user')].pop().textContent);
      assert(/សាកល្បង/.test(u) && /មិនអានអក្សរដៃពិតទេ/.test(u), 'reading labelled as simulated: ' + u.slice(0, 80));
      assert(await M(() => !![...document.querySelectorAll('.chat-msg.user')].pop().querySelector('img.chat-hwimg')), 'handwriting thumbnail');
      await page.click('.chat-mode [data-m="type"]');
      return `full-screen pad ${h} px`;
    });
    await step('Sample document: "Current document" question cites real passages; tapping a reference goes to the page', async () => {
      if (r.phone) await M(() => document.getElementById('tab-answers').click());
      await page.click('#preview-sample');
      await page.waitForFunction(() => window.__mas.state.doc && window.__mas.indexer.complete, null, { timeout: 30000 });
      await M(() => { window.__mas.chat.show(); window.__mas.chat.setScope('document'); }); await page.waitForTimeout(300);
      await page.fill('#chat-text', 'តើប្រកាសនេះកំណត់អ្វីខ្លះ?'); await page.click('#chat-send');
      await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
      await answered(1);
      const info = await M(() => { const m = [...document.querySelectorAll('.chat-msg.assistant')].pop(); return { cites: m.querySelectorAll('.chat-cite').length, text: m.textContent }; });
      assert(info.cites >= 2 && /SIMULATED/.test(info.text) && /ចំណេះដឹងទូទៅ \(មិនមែនពីឯកសារ\)/.test(info.text), JSON.stringify(info).slice(0, 120));
      await page.click('.chat-msg.assistant:last-of-type .chat-cite');
      await page.waitForTimeout(500);
      assert(await M(() => !!window.__mas.input.searchHighlight), 'navigated');
      await M(() => window.__mas.chat.show());
      await page.screenshot({ path: path.join(SHOTS, `preview18-${r.key}-chat.png`) }).catch(() => {});
      return `${info.cites} references`;
    });
    await step('Quick actions and "add to notes" work; nothing was sent over the network', async () => {
      await page.click('#chat-quick [data-q="meeting"]'); await answered(2);
      const t = await M(() => [...document.querySelectorAll('.chat-msg.assistant .chat-body')].pop().textContent);
      assert(/សម្រាប់លើកឡើងក្នុងអង្គប្រជុំ/.test(t), t.slice(0, 60));
      await page.click('.chat-msg.assistant:last-of-type [data-a="note"]');
      assert(/SIMULATED/.test(await M(() => document.getElementById('notes-editor').innerText)), 'note added');
      assert(net.length === 0, 'network requests: ' + net.slice(0, 3));
      return '0 network requests';
    });
    await browser.close();
  }
  if (errors.length) { fails++; console.log('FAIL  page errors: ' + errors.slice(0, 3).join(' | ')); }
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})();
