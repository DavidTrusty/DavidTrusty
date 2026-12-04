// v2.7 meeting audio recording in the browser (Chromium with its built-in fake microphone; recording is switched on
// for this test server only — it is OFF by default).
// Checks: off by default (no control, microphone forbidden by the site), never starts without the confirmation,
// indicator visible on every screen, pause / resume / stop, stored encrypted in pieces, playback, export, delete,
// retention, locking stops and keeps the recording, nothing is sent to the server or the AI.
// Usage: MAS_EXTRA_CONFIG='"allow_recording":true' bash tests/run-local-port.sh L; BASE=… node tests/e2e-record.cjs
//        (a second server without the setting is checked through BASE_OFF when given)
const pw = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const BASE_OFF = process.env.BASE_OFF || '';
const PW = 'meeting-pass-2026';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const browser = await pw.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const mk = async (base) => {
    const ctx = await browser.newContext({ ...pw.devices['Galaxy Tab S4 landscape'], permissions: ['microphone'] });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) { /* ignore */ } window.__saved = []; globalThis.__masSaveFile = async (blob, name) => { window.__saved.push({ name, type: blob.type, size: blob.size }); return true; };
      const gum = navigator.mediaDevices && navigator.mediaDevices.getUserMedia ? navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices) : null; window.__gum = 0; if (gum) navigator.mediaDevices.getUserMedia = (c) => { window.__gum++; return gum(c); }; });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    const posts = []; page.on('request', (r) => { if (r.method() === 'POST') posts.push({ url: r.url(), size: (r.postDataBuffer() || Buffer.alloc(0)).length }); });
    const login = async () => { await page.waitForSelector('#lock:not([hidden])'); await page.waitForFunction(() => !document.getElementById('lock-submit').disabled); await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); };
    await page.goto(base); await login();
    await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
    const openWriting = async () => { await page.click('#appnav [data-nav="work"]'); await page.waitForSelector('#wview:not([hidden]) .w-tabs'); await page.click('#wview [data-wtab="write"]'); await page.waitForSelector('#dview:not([hidden]) #d-new'); };
    return { ctx, page, errors, posts, login, openWriting };
  };
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); } };

  if (BASE_OFF) {
    const o = await mk(BASE_OFF);
    await step('Off by default: no recording control is shown and the site forbids the microphone (Permissions-Policy)', async () => {
      await o.openWriting();
      assert(!(await o.page.isVisible('#rec-sec')) && !(await o.page.isVisible('#rc-new')), 'recording control shown');
      const hdr = (await (await o.page.request.get(BASE_OFF)).headers())['permissions-policy'] || '';
      assert(/microphone=\(\)/.test(hdr), 'header: ' + hdr);
      const err = await o.page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); return 'allowed'; }, (e) => e.name));
      assert(err !== 'allowed', 'the microphone could be opened although the feature is off');
      return `${hdr.match(/microphone=\(\)/)[0]} → ${err}`;
    });
    await o.ctx.close();
  }

  const { page, errors, posts, login, openWriting } = await mk(BASE);
  const M = (fn, a) => page.evaluate(fn, a);

  await step('Switched on by the owner: the header allows the microphone for this site only, and a Record button appears', async () => {
    const hdr = (await (await page.request.get(BASE)).headers())['permissions-policy'] || '';
    assert(/microphone=\(self\)/.test(hdr), 'header: ' + hdr);
    await openWriting(); await page.waitForSelector('#rc-new');
    return 'microphone=(self)';
  });

  await step('Nothing is recorded without the confirmation: cancelling leaves the microphone untouched', async () => {
    await page.click('#rc-new'); await page.waitForSelector('#rc-name');
    assert((await page.textContent('#dialog')).length > 80, 'the confirmation explains what will happen');
    await page.click('#dialog-cancel'); await page.waitForSelector('#dialog', { state: 'hidden' });
    assert((await M(() => window.__gum)) === 0 && !(await M(() => window.__mas.recorder.recording)) && !(await page.isVisible('#rec-bar')), 'microphone opened without consent');
    return 'microphone not opened';
  });

  await step('After confirming, recording starts with a visible indicator and running time; pause and resume work', async () => {
    await page.click('#rc-new'); await page.waitForSelector('#rc-name');
    await page.fill('#rc-name', 'កិច្ចប្រជុំសាកល្បង'); await page.selectOption('#rc-keep', '30');
    await page.click('#dialog-ok'); await page.waitForSelector('#rec-bar', { timeout: 15000 });
    assert((await M(() => window.__gum)) === 1 && (await M(() => window.__mas.recorder.recording)), 'recording');
    await page.waitForFunction(() => document.getElementById('rec-time').textContent >= '00:02', null, { timeout: 10000 });
    await page.click('#rec-pause');
    const t1 = await page.textContent('#rec-time'); await page.waitForTimeout(1600);
    assert((await page.textContent('#rec-time')) === t1 && (await M(() => document.getElementById('rec-bar').classList.contains('paused'))), 'time runs while paused');
    await page.click('#rec-pause');
    await page.waitForFunction((t) => document.getElementById('rec-time').textContent > t, t1, { timeout: 6000 });
    return 'paused at ' + t1 + ', resumed';
  });

  await step('The indicator stays visible on other screens of the app while recording', async () => {
    await page.click('#appnav [data-nav="home"]');
    assert(await page.isVisible('#rec-bar'), 'hidden on the home screen');
    await page.click('#appnav [data-nav="calendar"]');
    assert(await page.isVisible('#rec-bar') && await page.isVisible('#rec-stop'), 'hidden on the calendar');
    return 'home, calendar';
  });

  let meta;
  await step('Stop releases the microphone and keeps the recording, stored in encrypted pieces on the device', async () => {
    await page.waitForFunction(() => { const r = window.__mas.recorder; return r.cur && r.cur.meta.chunks >= 1; }, null, { timeout: 15000 });
    const live = await M(() => window.__mas.recorder.cur.stream.getTracks().filter((t) => t.readyState === 'live').length);
    const stream = await M(() => { window.__st = window.__mas.recorder.cur.stream; return 1; });
    await page.click('#rec-stop'); await page.waitForSelector('#rec-bar', { state: 'detached', timeout: 15000 });
    await page.waitForFunction(() => window.__mas.recorder.list[0] && window.__mas.recorder.list[0].done);
    assert(live === 1 && stream && (await M(() => window.__st.getTracks().every((t) => t.readyState === 'ended'))), 'microphone still open after Stop');
    meta = await M(() => window.__mas.recorder.list[0]);
    assert(meta.chunks >= 1 && meta.size > 500 && meta.ms >= 3000 && meta.keepDays === 30, JSON.stringify(meta));
    const raw = await M((id) => new Promise((res, rej) => { const o = indexedDB.open('mas-vault'); o.onsuccess = () => { const st = o.result.transaction('kv').objectStore('kv'); const out = {}; const a = st.get('recs'), b = st.get('rec:' + id + ':0'); const dec = (v) => { const buf = v instanceof ArrayBuffer ? v : v && v.buffer ? v.buffer : null; return buf ? new TextDecoder('utf-8', { fatal: false }).decode(buf) : JSON.stringify(v || null); }; a.onsuccess = () => { out.index = dec(a.result); b.onsuccess = () => { out.chunk = dec(b.result); res(out); }; }; a.onerror = () => rej(a.error); }; }), meta.id);
    assert(raw.index.length > 50 && !raw.index.includes('កិច្ចប្រជុំសាកល្បង') && !raw.index.includes('"chunks"'), 'the list of recordings is readable in storage');
    assert(raw.chunk.length > 200 && !/webm|OpusHead|"d":/.test(raw.chunk), 'the audio piece is readable in storage');
    return `${meta.chunks} piece(s), ${Math.round(meta.size / 1024)} KB, ${Math.round(meta.ms / 1000)} s`;
  });

  await step('The recording can be played back and exported as an audio file (the export is marked as not encrypted)', async () => {
    await openWriting(); await page.waitForSelector(`#rc-list [data-rplay="${meta.id}"]`);
    await page.click(`#rc-list [data-rplay="${meta.id}"]`); await page.waitForSelector('#rc-audio');
    const ok = await M(() => new Promise((res) => { const a = document.getElementById('rc-audio'); const done = () => res({ ready: a.readyState, err: a.error ? a.error.code : 0 }); if (a.readyState >= 1) return done(); a.onloadedmetadata = done; a.onerror = done; setTimeout(done, 8000); }));
    assert(ok.ready >= 1 && !ok.err, 'audio not playable: ' + JSON.stringify(ok));
    await page.click('#dialog-ok');
    await page.click(`#rc-list [data-rmore="${meta.id}"]`); await page.waitForSelector('#actions:not([hidden])');
    assert(/មិនត្រូវបានអ៊ិនគ្រីប|not encrypted/.test(await page.textContent('#actions')), 'warning about the exported file');
    await page.click('#actions-list [data-k="export"]');
    await page.waitForFunction(() => window.__saved.length === 1);
    const s = await M(() => window.__saved[0]);
    assert(/\.(webm|m4a|ogg)$/.test(s.name) && Math.abs(s.size - meta.size) < 64, JSON.stringify(s));
    return s.name;
  });

  await step('Locking while recording stops and keeps the recording before the app locks; it is there after signing in', async () => {
    await page.click('#rc-new'); await page.waitForSelector('#rc-name'); await page.fill('#rc-name', 'ទីពីរ'); await page.click('#dialog-ok');
    await page.waitForSelector('#rec-bar'); await page.waitForFunction(() => document.getElementById('rec-time').textContent >= '00:02');
    await M(() => window.__mas.lockNow());
    await page.waitForSelector('#lock:not([hidden])');
    assert(!(await page.isVisible('#rec-bar')) && !(await M(() => window.__mas.recorder.recording)), 'still recording behind the lock screen');
    assert((await M(() => window.__mas.recorder.list.length)) === 0, 'list kept in memory while locked');
    await login(); await openWriting(); await page.waitForSelector('#rc-list .w-row');
    const list = await M(() => window.__mas.recorder.list);
    assert(list.length === 2 && list[0].title === 'ទីពីរ' && list[0].done && list[0].size > 0, JSON.stringify(list.map((x) => [x.title, x.done, x.size])));
    assert((await M(async (id) => { const b = await window.__mas.recorder.blob(id); return b ? b.size : 0; }, list[0].id)) > 0, 'second recording has data');
    return `${Math.round(list[0].ms / 1000)} s kept`;
  });

  await step('Deleting removes the sound from the device; a recording past its retention time is removed at the next sign-in', async () => {
    const id2 = await M(() => window.__mas.recorder.list[0].id);
    await page.click(`#rc-list [data-rmore="${id2}"]`); await page.waitForSelector('#actions:not([hidden])'); await page.click('#actions-list [data-k="del"]');
    await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
    await page.waitForFunction(() => window.__mas.recorder.list.length === 1);
    const left = await M(async (id) => (await window.__mas.library.vault.kvKeys('rec:' + id)).length, id2);
    assert(left === 0, 'pieces left after delete: ' + left);
    // make the first recording look 31 days old (kept for 30 days)
    await M(async () => { const r = window.__mas.recorder; r.list[0].at = Date.now() - 31 * 86400000; await r._saveIndex(); await r.load(); });
    assert((await M(() => window.__mas.recorder.list.length)) === 0, 'expired recording still listed');
    assert((await M(async (id) => (await window.__mas.library.vault.kvKeys('rec:' + id)).length, meta.id)) === 0, 'expired recording still stored');
    return 'deleted; expired one purged';
  });

  await step('No sound left the device: no upload and no AI request was made during the whole test', async () => {
    const big = posts.filter((p) => p.size > 4000), ai = posts.filter((p) => /\/api\/(ask|chat|write|tasks|knowledge|transcribe|handwriting|compare|overview)\.php/.test(p.url));
    assert(!big.length && !ai.length, `large posts: ${big.map((p) => p.url + ' ' + p.size).join(', ')}; AI: ${ai.length}`);
    return `${posts.length} small requests (sign-in, session)`;
  });

  await step('No page errors', async () => { assert(!errors.length, errors.join(' | ')); return 'none'; });

  console.log(`\n${n - fails}/${n} recording steps passed (chromium, fake microphone)`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
