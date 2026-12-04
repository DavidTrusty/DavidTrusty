// v2.3 Knowledge Centre in the browser: search across a saved library on the device (no request), ask the AI with
// only the chosen passages, confidentiality rules (restricted never sent, confidential asks by name), quotes checked
// against the original, "not found" instead of invention, contradictions across documents, relationship map,
// saved questions, texts dropped on lock. SYNTHETIC library (tests/kcorpus.mjs), TEST-ONLY mock AI.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-knowledge.cjs   (after tests/run-local-port.sh L)
const pw = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test';
const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const PW = 'meeting-pass-2026';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const mockAll = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; };

(async () => {
  const { corpus, TOPICS } = await import('./kcorpus.mjs');
  const DOCS = corpus(36);
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-know-'));
  const files = DOCS.map((d, i) => { const f = path.join(TMP, `${d.topic}-${String(i).padStart(2, '0')}.txt`); fs.writeFileSync(f, d.text); return f; });
  const topicQ = (k) => TOPICS.find((t) => t.k === k).q;

  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) { /* ignore */ } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const reqs = []; page.on('request', (r) => { const m = /\/api\/(knowledge|search-expand|search-rank|ask|compare|chat|handwriting|overview|transcribe|schedule)\.php/.exec(r.url()); if (m) reqs.push({ api: m[1], body: r.postData() || '' }); });
  const count = (api) => reqs.filter((r) => r.api === api).length;
  const M = (fn, a) => page.evaluate(fn, a);
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); } };
  const tr = (k) => M((k) => window.__mas.t ? window.__mas.t(k) : k, k);
  const login = async () => { await page.waitForSelector('#lock:not([hidden])'); await page.waitForFunction(() => !document.getElementById('lock-submit').disabled); await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); };
  const idOf = (i) => M((name) => { const d = window.__mas.library.all.find((x) => (x.name || '').includes(name) || (x.title || '').includes(name)); return d ? d.id : null; }, path.basename(files[i], '.txt'));
  const openKC = async () => { if (await M(() => !window.__mas.knowledge.isOpen)) await page.click('#appnav [data-nav="know"]'); await page.waitForSelector('#kview:not([hidden]) #k-q'); await page.waitForFunction(() => window.__mas.knowledge.docs.length > 0, null, { timeout: 30000 }); };
  const ask = async (q, mode = 'ask') => {
    await page.fill('#k-q', q);
    await page.click(`#k-mode [data-v="${mode}"]`);
    await page.click('#k-ask');
  };
  const idle = () => page.waitForFunction(() => document.getElementById('k-busy').hidden, null, { timeout: 30000 });
  const topicOfTop = () => M(() => { const li = document.querySelector('#k-results .k-doc'); if (!li) return null; const d = window.__mas.library.all.find((x) => x.id === li.dataset.id); return (d.name || d.title || '').split('-')[0]; });

  await page.goto(BASE);
  await login();
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');

  await step('36 synthetic letters imported; their text is kept on the device; no AI request', async () => {
    await page.setInputFiles('#bulk-files', files);
    await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
    await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 300000, polling: 300 });
    if (await page.isVisible('#dialog:not([hidden]) #dialog-ok')) await page.click('#dialog-ok');
    let k = 0;
    for (let t0 = Date.now(); (k = await M(async () => (await window.__mas.library.vault.kvKeys('text:')).length)) < 36; await page.waitForTimeout(400)) if (Date.now() - t0 > 180000) throw new Error('texts stored: ' + k);
    assert(reqs.length === 0, 'requests: ' + JSON.stringify(reqs.map((r) => r.api)));
    return `${k} texts`;
  });

  await step('Knowledge Centre opens from the navigation and says how much of the library is searchable', async () => {
    await openKC();
    const st = await page.textContent('#k-status');
    const docs = await M(() => window.__mas.knowledge.docs.length);
    assert(docs === 36 && /36|៣៦/.test(st), `docs ${docs}, status: ${st}`);
    return st;
  });

  await step('A Khmer question without spaces finds the right documents on the device: matched words marked, 0 requests', async () => {
    let right = 0;
    for (const k of ['water', 'tax', 'flood', 'school']) {
      await page.fill('#k-q', topicQ(k)); await page.click('#k-search');
      await page.waitForSelector('#k-results .k-doc');
      if ((await topicOfTop()) === k) right++;
    }
    const marks = await page.locator('#k-results mark').count();
    assert(right === 4, `top result on topic for ${right}/4 questions`);
    assert(marks >= 1, 'matched wording is highlighted');
    assert(reqs.length === 0, 'device search made requests: ' + JSON.stringify(reqs.map((r) => r.api)));
    return `4/4 questions, ${marks} highlights, 0 requests`;
  });

  await step('A result opens its document; coming back keeps the Knowledge Centre usable', async () => {
    const id = await M(() => document.querySelector('#k-results .k-doc').dataset.id);
    await page.click('#k-results .k-hit');
    await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id, id, { timeout: 30000 });
    assert(await M(() => !window.__mas.knowledge.isOpen), 'the reader is shown');
    await M(() => document.getElementById('btn-new').click());
    await page.waitForFunction(() => !window.__mas.state.doc);
    await openKC();
  });

  let restricted, confidential, rTitle, cTitle;
  await step('Confidential document: «Ask AI» names it and asks first; Cancel sends no passages', async () => {
    // the three budget letters: one restricted, one confidential, one normal
    restricted = await idOf(0); confidential = await idOf(12);
    await M(async ([r, c]) => { await window.__mas.library._patch(r, { classification: 'restricted' }); await window.__mas.library._patch(c, { classification: 'confidential' }); }, [restricted, confidential]);
    [rTitle, cTitle] = await M(([r, c]) => [r, c].map((id) => { const d = window.__mas.library.all.find((x) => x.id === id); return d.title || d.name; }), [restricted, confidential]);
    await M(() => window.__mas.knowledge.close()); await openKC();
    await ask(topicQ('budget'));
    await page.waitForSelector('#dialog:not([hidden])');
    const body = await page.textContent('#dialog-body');
    assert(body.includes(cTitle), 'dialog names the confidential document: ' + body);
    assert(!body.includes(rTitle), 'the restricted document is not offered at all');
    await page.click('#dialog-cancel'); await idle();
    assert(count('knowledge') === 0, 'no passages were sent after Cancel');
    return 'asked by name; Cancel → 0 knowledge requests';
  });

  await step('Restricted document: never in the request; the screen says it was left out', async () => {
    await ask(topicQ('budget'));
    await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
    await page.waitForSelector('#k-answer:not([hidden]) .k-text', { timeout: 30000 }); await idle();
    const sent = reqs.filter((r) => r.api === 'knowledge');
    assert(sent.length === 1, 'one knowledge request, got ' + sent.length);
    const b = JSON.parse(sent[0].body);
    const rText = DOCS[0].text.split('\n').find((l) => l.includes('លានរៀល'));
    assert(!sent[0].body.includes(rTitle) && !b.sources.some((s) => s.text.includes(rText)), 'restricted title or text found in the request');
    assert(b.sources.some((s) => s.title === cTitle), 'the confirmed confidential document is included');
    assert(b.sources.length <= 16 && b.sources.every((s) => s.text.length <= 1600), 'passages only, within the limits');
    const whole = b.sources.reduce((a, s) => a + s.text.length, 0);
    const warn = await page.textContent('#k-answer');
    assert(warn.includes(rTitle), 'the answer card names the document that was left out');
    // what reached the AI provider (mock): the same passages, nothing else of the library
    const m = JSON.stringify(mockAll().pop());
    assert(!m.includes(rText), 'restricted text reached the AI');
    // the expansion request carried the question only
    const ex = reqs.filter((r) => r.api === 'search-expand').map((r) => JSON.parse(r.body));
    assert(ex.length >= 1 && ex.every((x) => Object.keys(x).sort().join() === 'noOpenDoc,query'), 'expansion body: ' + JSON.stringify(ex[0]));
    return `${b.sources.length} passages (${whole} characters) from ${new Set(b.sources.map((s) => s.title)).size} documents sent; restricted left out and named`;
  });

  await step('Answer: citations are clickable, a citation of a source that was not sent is removed, an invented quote is flagged', async () => {
    const a = await M(() => { const k = window.__mas.knowledge.answer; return { text: k.text, points: k.points.map((p) => p.sources.map((c) => c.ok)), n: k.sources.length }; });
    assert(!/\[99\]/.test(a.text), 'the invented source number was removed by the server');
    assert(a.points.length === 2, 'the point citing a source that was not sent is dropped: ' + JSON.stringify(a.points));
    assert(a.points[0].every((x) => x === true) && a.points[1][0] === false, 'quote check: ' + JSON.stringify(a.points));
    assert((await page.locator('#k-answer .k-quote.ok').count()) >= 1 && (await page.locator('#k-answer .k-quote.bad').count()) === 1, 'both kinds are shown');
    assert(await page.isVisible('#k-answer .k-warn'), 'a warning is shown for the quote that is not in the original');
    await page.click('#k-answer .k-text .k-cite');
    await page.waitForSelector('#k-answer .k-srcs li.flash');
    return 'real quote ✓, invented quote ⚠ with warning, [99] removed';
  });

  await step('The same question again is answered from memory: nothing is sent twice', async () => {
    const before = count('knowledge'), ex = count('search-expand');
    await ask(topicQ('budget')); await idle();
    await page.waitForFunction(() => window.__mas.knowledge.answer && window.__mas.knowledge.answer.cached);
    assert(count('knowledge') === before && count('search-expand') === ex, 'requests repeated');
  });

  await step('When the passages do not contain the answer the screen says so — nothing is made up', async () => {
    await ask('NOANSWER ' + topicQ('road')); await idle();
    await page.waitForSelector('#k-answer .k-notfound');
    const a = await M(() => window.__mas.knowledge.answer);
    assert(!a.answered && !a.text && !a.points.length, JSON.stringify({ answered: a.answered, text: a.text }));
  });

  await step('Contradictions across documents: passages from several documents, the point cites two of them', async () => {
    await ask(topicQ('training'), 'contradict'); await idle();
    await page.waitForSelector('#k-answer .k-kind-contradiction');
    const sent = JSON.parse(reqs.filter((r) => r.api === 'knowledge').pop().body);
    assert(sent.mode === 'contradict' && new Set(sent.sources.map((s) => s.title)).size >= 2, 'mode / documents: ' + sent.mode);
    const p = await M(() => window.__mas.knowledge.answer.points[0]);
    const docs = await M((ns) => ns.map((n) => window.__mas.knowledge.answer.sources.find((s) => s.n === n).id), p.sources.map((c) => c.n));
    assert(p.sources.length === 2 && docs[0] !== docs[1] && p.sources.every((c) => c.ok), JSON.stringify(p));
    assert(/cannot both be true/.test(JSON.stringify(mockAll().pop())), 'the contradiction task reached the AI');
    return 'two documents quoted, both quotes found in the originals';
  });

  await step('Saved preferences: sent as a separate block with the next question; deleting them stops that', async () => {
    await page.click('.k-opts summary'); await page.click('#k-prefs');
    await page.waitForSelector('#dialog:not([hidden]) #kp-terms');
    await page.selectOption('#kp-len', 'short'); await page.fill('#kp-terms', 'ប្រើពាក្យ «ថវិកាជាតិ» SYNTHETIC-PREF');
    await page.click('#dialog-ok');
    await page.waitForFunction(() => window.__mas.knowledge.prefs && window.__mas.knowledge.prefs.length === 'short');
    await ask(topicQ('health'), 'summary'); await idle();
    await page.waitForSelector('#k-answer .k-text');
    const body = JSON.parse(reqs.filter((r) => r.api === 'knowledge').pop().body);
    assert(body.mode === 'summary' && body.prefs && body.prefs.length === 'short' && /SYNTHETIC-PREF/.test(body.prefs.terms), JSON.stringify(body.prefs));
    const sent = JSON.stringify(mockAll().pop().body.messages);
    assert(/<preferences>[^]*Preferred length: brief[^]*SYNTHETIC-PREF[^]*<\/preferences>/.test(sent.replace(/\\n/g, '\n')), 'preferences block reached the AI after the sources');
    await page.click('#k-prefs'); await page.waitForSelector('#dialog:not([hidden]) #kp-del'); await page.check('#kp-del'); await page.click('#dialog-ok');
    await page.waitForFunction(() => !window.__mas.knowledge.prefs);
    await ask(topicQ('power')); await idle(); await page.waitForSelector('#k-answer .k-text');
    assert(!('prefs' in JSON.parse(reqs.filter((r) => r.api === 'knowledge').pop().body)), 'no preferences after deleting them');
    await page.click('.k-opts summary');
  });

  await step('No relevant passage → «Ask AI» sends nothing', async () => {
    await page.click('.k-opts summary'); await page.uncheck('#k-expand');
    const before = reqs.length;
    await ask('តើច្បាប់ស្តីពីអាកាសចរណ៍ស៊ីវិលចែងអ្វីខ្លះ'); await idle();
    await page.waitForFunction(() => window.__mas.knowledge.answer && window.__mas.knowledge.answer.none);
    assert(reqs.length === before, 'requests: ' + JSON.stringify(reqs.slice(before).map((r) => r.api)));
    await page.check('#k-expand');
  });

  await step('Relationship map: the letter that refers to another one is linked to it by number', async () => {
    await page.fill('#k-q', topicQ('budget')); await page.click('#k-search');
    const id = await idOf(12);                               // «យោង៖ លិខិតលេខ ១០០» → document 0
    await page.waitForSelector(`#k-results .k-rel[data-id="${id}"]`);
    await page.click(`#k-results .k-rel[data-id="${id}"]`);
    await page.waitForSelector('#dialog:not([hidden]) svg.k-map');
    const nodes = await page.locator('#dialog svg.k-map .k-node').count();
    const refs = await page.locator('#dialog svg.k-map line.k-e-ref').count();
    const first = await M(() => document.querySelector('#dialog .k-maplist .k-open').dataset.id);
    assert(nodes >= 3 && refs >= 1, `nodes ${nodes}, reference links ${refs}`);
    assert(first === restricted, 'the referred letter is listed first');
    await page.click('#dialog-ok');
    return `${nodes} documents, ${refs} reference link(s)`;
  });

  await step('Questions are kept on the device (encrypted) and survive a reload; locking drops the decrypted texts', async () => {
    const raw = await M(async () => { const db = await new Promise((res, rej) => { const r = indexedDB.open('mas-vault'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); const all = await new Promise((res) => { const q = db.transaction('kv').objectStore('kv').getAll(); q.onsuccess = () => res(q.result); }); db.close(); return JSON.stringify(all, (k, v) => (v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? '[bin]' : v)); });
    assert(!raw.includes('ថវិកា') && !raw.includes('NOANSWER'), 'question text readable in the stored data');
    await M(() => window.__mas.lockNow());
    await page.waitForSelector('#lock:not([hidden])');
    assert(await M(() => window.__mas.knowledge.docs.length === 0 && !window.__mas.knowledge.answer), 'texts and answer dropped on lock');
    await page.reload(); await login();
    await page.waitForSelector('#lib:not([hidden])');
    await openKC();
    await page.waitForSelector('#k-history .k-again');
    const hist = await page.locator('#k-history .k-again').allTextContents();
    assert(hist.some((h) => h === topicQ('budget')) && !hist.some((h) => /NOANSWER/.test(h)), 'history: ' + hist.join(' | '));
    return `${hist.length} saved question(s)`;
  });

  await step('No page errors', async () => { assert(!errors.length, errors.join(' | ')); return String(errors.length); });

  console.log(`\n${n - fails}/${n} passed  (${ENGINE}, ${DEVICE})`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
