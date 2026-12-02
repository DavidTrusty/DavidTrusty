// v1.4 document scanner — end-to-end tests with a SIMULATED camera.
// Chromium's fake capture device plays tests/fixtures/scan/camera-tilted.y4m (a photo of a
// tilted Khmer page on a dark table) as the webcam. Torch, several rear lenses and
// permission states are simulated by stubbing the browser's media APIs. These are NOT
// physical-device camera tests. Requires tests/run-local.sh (PHP app + mock Claude API).
// Usage: node tests/e2e-scan.cjs        (ENGINE=webkit runs the fallback/processing subset)
const { chromium, webkit, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const PW = process.env.PW || 'meeting-pass-2026';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const SHOTS = process.env.SHOTS || path.join(__dirname, '..', 'docs', 'screenshots');
const SCAN = path.join(__dirname, 'fixtures', 'scan');
const ENGINE = process.env.ENGINE || 'chromium';
const truth = JSON.parse(fs.readFileSync(path.join(SCAN, 'truth.json'), 'utf8'));
const SAMSUNG_UA = 'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Safari/537.36';
fs.mkdirSync(SHOTS, { recursive: true });

const results = []; let failures = 0;
async function step(name, fn) {
  const t0 = Date.now();
  try { const info = await fn(); results.push({ name, ok: true, ms: Date.now() - t0, info: info || '' }); console.log(`PASS  ${name}${info ? '  — ' + info : ''}`); }
  catch (e) { failures++; results.push({ name, ok: false, ms: Date.now() - t0, info: e.message }); console.log(`FAIL  ${name}  — ${e.message.split("\n").slice(0, 4).join(" / ")}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function mock() { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; }

/** Records getUserMedia constraints and streams; optional torch / multi-lens / deny stubs. */
function mediaStubs(opts) {
  window.__gum = [];
  window.__streams = [];
  const md = navigator.mediaDevices;
  if (!md) return;
  const orig = md.getUserMedia.bind(md);
  if (opts.lenses) {
    const realEnum = md.enumerateDevices.bind(md);
    md.enumerateDevices = async () => [
      { kind: 'videoinput', deviceId: 'uw', label: 'camera2 2, facing back', groupId: 'g' },
      { kind: 'videoinput', deviceId: 'front', label: 'camera2 1, facing front', groupId: 'g' },
      { kind: 'videoinput', deviceId: 'main', label: 'camera2 0, facing back', groupId: 'g' },
      ...(await realEnum()).filter((d) => d.kind !== 'videoinput'),
    ];
  }
  md.getUserMedia = async (c) => {
    window.__gum.push(JSON.parse(JSON.stringify(c)));
    if (opts.deny) { const e = new Error('Permission denied'); e.name = 'NotAllowedError'; throw e; }
    const v = c.video && c.video.deviceId ? { width: { ideal: 1280 } } : c.video;     // fake device has no such ids
    const s = await orig({ audio: false, video: v });
    if (opts.lenses) {
      const tr = s.getVideoTracks()[0];
      const id = c.video && c.video.deviceId ? c.video.deviceId.exact : 'uw';     // default lens = ultra-wide (Samsung case)
      Object.defineProperty(tr, 'label', { value: id === 'main' ? 'camera2 0, facing back' : 'camera2 2, facing back' });
    }
    window.__streams.push(s);
    return s;
  };
  if (opts.torch) {
    const gc = MediaStreamTrack.prototype.getCapabilities;
    MediaStreamTrack.prototype.getCapabilities = function () { return { ...(gc ? gc.call(this) : {}), torch: true }; };
    const ac = MediaStreamTrack.prototype.applyConstraints;
    window.__torch = [];
    MediaStreamTrack.prototype.applyConstraints = function (c) { if (c && c.advanced && c.advanced.some((a) => 'torch' in a)) { window.__torch.push(c.advanced[0].torch); return Promise.resolve(); } return ac.call(this, c); };
  }
}

async function newPage(browser, device, opts = {}) {
  const ctx = await browser.newContext({ ...device, acceptDownloads: true, permissions: opts.noPermission || ENGINE === 'webkit' ? [] : ['camera'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  await ctx.addInitScript(mediaStubs, opts);
  const page = await ctx.newPage();
  page.__errors = []; page.__api = []; page.__external = [];
  page.on('pageerror', (e) => page.__errors.push(e.message));
  page.on('request', (r) => {
    const u = r.url();
    if (/\/api\/(ask|search-|overview|transcribe)/.test(u)) page.__api.push(u);
    if (!u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:')) page.__external.push(u);
  });
  await page.goto(BASE);
  await page.fill('#lock-password', PW);
  await page.click('#lock-submit');
  await page.waitForSelector('#app:not([hidden])');
  return { ctx, page };
}
const tracksLive = (page) => page.evaluate(() => window.__streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length);
async function waitVideo(page) { await page.waitForFunction(() => document.getElementById('sc-video').videoWidth > 0, null, { timeout: 15000 }); }
async function capture(page) {
  await waitVideo(page);
  await page.click('#sc-shutter');
  await page.waitForSelector('#sc-edit:not([hidden])', { timeout: 30000 });
  await page.waitForSelector('#sc-busy', { state: 'hidden' });
}
const cur = (page) => page.evaluate(() => { const c = window.__mas.scanner.cur; return c && { w: c.srcW, h: c.srcH, outW: c.outW, outH: c.outH, quad: c.quad, mode: c.mode, rot: c.rot, auto: c.auto, method: c.method, size: c.outBlob.size }; });

(async () => {
  const browser = ENGINE === 'webkit'
    ? await webkit.launch()
    : await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + path.join(SCAN, 'camera-tilted.y4m')] });
  const allErrors = [];

  if (ENGINE !== 'webkit') {
    // ================================================================== main flow on an Android phone
    const { ctx, page } = await newPage(browser, devices['Pixel 7']);
    const mock0 = mock().length;
    await step('[Pixel 7 · Chrome] Scan button opens the live camera immediately, rear camera requested', async () => {
      assert(await page.isVisible('#btn-scan') && await page.isVisible('#btn-upload'), 'scan and upload are separate toolbar buttons');
      await page.click('#btn-scan');
      await waitVideo(page);
      const c = await page.evaluate(() => window.__gum[0]);
      assert(c.video.facingMode.ideal === 'environment' && !c.audio, JSON.stringify(c));
      const v = await page.evaluate(() => [document.getElementById('sc-video').videoWidth, document.getElementById('sc-video').videoHeight]);
      return `facingMode=environment, ${v[0]}×${v[1]} video, audio off`;
    });
    await step('Live edge detection finds the tilted page and outlines it', async () => {
      await page.waitForFunction(() => window.__mas.scanner.liveQuad, null, { timeout: 10000 });
      const st = await page.textContent('#sc-status');
      await page.screenshot({ path: path.join(SHOTS, 'v14-scan-camera.png') });
      assert(/រកឃើញ/.test(st), st);
      return st;
    });
    await step('Capture → automatic crop, perspective correction (corners within 3% of the true page corners)', async () => {
      await capture(page);
      const c = await cur(page);
      const k = c.w / 1200;   // fake camera frames are the 1200×1600 photo scaled to 720×960
      const err = Math.max(...truth['scan-tilted.jpg'].map((t, i) => Math.hypot(c.quad[i][0] - t[0] * k, c.quad[i][1] - t[1] * k))) / Math.max(c.w, c.h);
      await page.screenshot({ path: path.join(SHOTS, 'v14-scan-result.png') });
      assert(c.auto && err < 0.03, `auto=${c.auto} err=${(err * 100).toFixed(2)}%`);
      assert(c.outH > c.outW * 1.3, `portrait page ${c.outW}×${c.outH}`);
      return `method=${c.method}, max corner error ${(err * 100).toFixed(2)}%, page ${c.outW}×${c.outH}`;
    });
    await step('Colour modes: enhanced / original / grayscale / black-and-white each re-render the page', async () => {
      const sizes = {};
      for (const m of ['original', 'gray', 'bw', 'color']) {
        await page.click(`#sc-modes button[data-m="${m}"]`);
        await page.waitForFunction((m) => window.__mas.scanner.cur.mode === m && document.getElementById('sc-busy').hidden, m);
        sizes[m] = (await cur(page)).size;
        assert(await page.getAttribute(`#sc-modes button[data-m="${m}"]`, 'aria-pressed') === 'true', 'pressed state');
      }
      assert(new Set(Object.values(sizes)).size === 4, JSON.stringify(sizes));
      // the B&W page is pure black/white
      await page.click('#sc-modes button[data-m="bw"]');
      await page.waitForFunction(() => window.__mas.scanner.cur.mode === 'bw' && document.getElementById('sc-busy').hidden);
      const grey = await page.evaluate(async () => { const b = await createImageBitmap(window.__mas.scanner.cur.outBlob); const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const x = c.getContext('2d'); x.drawImage(b, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let mid = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 60 && d[i] < 195) mid++; return mid / (d.length / 4); });
      assert(grey < 0.02, `mid-tones in B&W ${grey}`);
      await page.click('#sc-modes button[data-m="color"]');
      await page.waitForFunction(() => window.__mas.scanner.cur.mode === 'color' && document.getElementById('sc-busy').hidden);
      return Object.entries(sizes).map(([k, v]) => `${k} ${Math.round(v / 1024)} KB`).join(', ');
    });
    await step('Original photo can always be viewed', async () => {
      await page.click('#sc-original');
      const src = await page.getAttribute('#sc-result', 'src');
      const isSrc = await page.evaluate((s) => s === window.__mas.scanner.cur.srcUrl, src);
      await page.click('#sc-original');
      const back = await page.evaluate(() => document.getElementById('sc-result').src === window.__mas.scanner.cur.outUrl);
      assert(isSrc && back, 'toggle');
      return 'original ↔ processed';
    });
    await step('Manual corner adjustment: dragging a corner changes the crop', async () => {
      const before = await cur(page);
      await page.click('#sc-crop');
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, 'v14-scan-corners.png') });
      const h = await page.locator('#sc-corners .sc-h >> nth=0').boundingBox();
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
      await page.mouse.down();
      await page.mouse.move(h.x + h.width / 2 + 30, h.y + h.height / 2 + 40, { steps: 6 });
      const loupe = await page.isVisible('#sc-loupe');
      await page.mouse.up();
      await page.click('#sc-corners-ok');
      await page.waitForSelector('#sc-busy', { state: 'hidden' });
      const after = await cur(page);
      const moved = Math.hypot(after.quad[0][0] - before.quad[0][0], after.quad[0][1] - before.quad[0][1]);
      assert(moved > 20, `corner moved ${moved}`);
      assert(loupe, 'magnifier shown while dragging');
      // "Automatic" restores the detected corners
      await page.click('#sc-crop'); await page.click('#sc-corners-auto'); await page.click('#sc-corners-ok');
      await page.waitForSelector('#sc-busy', { state: 'hidden' });
      const auto = await cur(page);
      assert(Math.hypot(auto.quad[0][0] - before.quad[0][0], auto.quad[0][1] - before.quad[0][1]) < 3, 'auto corners restored');
      return `corner moved ${moved.toFixed(0)} px (image), magnifier ✓, automatic restore ✓`;
    });
    await step('Rotate turns the page 90°', async () => {
      const a = await cur(page);
      await page.click('#sc-rotate');
      await page.waitForFunction((r) => window.__mas.scanner.cur.rot !== r && document.getElementById('sc-busy').hidden, a.rot);
      const b = await cur(page);
      assert(b.outW === a.outH && b.outH === a.outW, `${a.outW}×${a.outH} → ${b.outW}×${b.outH}`);
      for (let i = 0; i < 3; i++) { await page.click('#sc-rotate'); await page.waitForSelector('#sc-busy', { state: 'hidden' }); }
      return `${a.outW}×${a.outH} → ${b.outW}×${b.outH} → back`;
    });
    await step('Retake returns to the camera; confirm + scan a second page; camera stops in the review', async () => {
      await page.click('#sc-retake');
      await capture(page);
      await page.click('#sc-confirm');
      await page.waitForSelector('#sc-cam:not([hidden])');
      assert((await page.textContent('#sc-count')).trim() === '១', 'count 1');
      await capture(page);
      await page.click('#sc-modes button[data-m="bw"]');
      await page.waitForFunction(() => window.__mas.scanner.cur.mode === 'bw' && document.getElementById('sc-busy').hidden);
      await page.click('#sc-confirm');
      await page.waitForSelector('#sc-cam:not([hidden])');
      await waitVideo(page);
      await page.click('#sc-done');
      await page.waitForSelector('#sc-review:not([hidden])');
      const n = await page.locator('.sc-item').count();
      const live = await tracksLive(page);
      await page.screenshot({ path: path.join(SHOTS, 'v14-scan-review.png') });
      assert(n === 2 && live === 0, `pages ${n}, live tracks ${live}`);
      return `2 pages, ${live} camera tracks live`;
    });
    await step('Review: reorder, delete (with confirmation), retake a single page, add more', async () => {
      const ids = () => page.evaluate(() => window.__mas.scanner.pages.map((p) => p.id));
      const a = await ids();
      await page.click('.sc-item >> nth=1 >> button[data-a="up"]');
      const b = await ids();
      assert(b[0] === a[1] && b[1] === a[0], 'reordered');
      // retake page 2 → replaced in place
      await page.click('.sc-item >> nth=1 >> button[data-a="retake"]');
      await capture(page);
      assert(/២/.test(await page.textContent('#sc-confirm')), 'replace label');
      await page.click('#sc-confirm');
      await page.waitForSelector('#sc-review:not([hidden])');
      const c = await ids();
      assert(c.length === 2 && c[0] === b[0] && c[1] !== b[1], 'page 2 replaced ' + JSON.stringify([b, c]));
      // add a third page, then delete it (cancel first)
      await page.click('#sc-add');
      await capture(page);
      await page.click('#sc-confirm');
      await page.waitForSelector('#sc-cam:not([hidden])');
      await page.click('#sc-done');
      await page.waitForSelector('#sc-review:not([hidden])');
      assert((await page.locator('.sc-item').count()) === 3, '3 pages');
      await page.click('.sc-item >> nth=2 >> button[data-a="del"]'); await page.click('#dialog-cancel');
      assert((await page.locator('.sc-item').count()) === 3, 'cancel keeps it');
      await page.click('.sc-item >> nth=2 >> button[data-a="del"]'); await page.click('#dialog-ok');
      assert((await page.locator('.sc-item').count()) === 2, 'deleted');
      return 'reorder ✓, retake page 2 ✓, add ✓, delete ✓';
    });
    await step('Export the scan as a PDF (built on the device)', async () => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#sc-pdf')]);
      const f = await d.path();
      const py = fs.existsSync('/tmp/claude-0/build/venv/bin/python') ? '/tmp/claude-0/build/venv/bin/python' : 'python3';
      const out = execFileSync(py, ['-c', 'import sys,pypdf; r=pypdf.PdfReader(sys.argv[1]); print(len(r.pages))', f]).toString().trim();
      assert(out === '2', 'pages ' + out);
      return `${d.suggestedFilename()} · ${out} pages · ${Math.round(fs.statSync(f).size / 1024)} KB`;
    });
    await step('Open → scanned pages appear in the viewer; nothing was sent to AI while scanning', async () => {
      await page.click('#sc-open');
      await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.scan && window.__mas.viewer.pages.length === 2, null, { timeout: 30000 });
      await page.waitForTimeout(600);
      assert(page.__api.length === 0 && mock().length === mock0, `AI requests ${page.__api.length}`);
      assert(page.__external.length === 0, 'external requests: ' + page.__external.join(','));
      assert(await page.isHidden('#scanner'), 'scanner closed');
      return `viewer: ${await page.evaluate(() => window.__mas.viewer.kind)} · 2 pages · 0 AI / 0 external requests`;
    });
    await step('Scan → circle a paragraph with one finger → AI explanation (cropped region sent)', async () => {
      const b = await page.evaluate(() => { const r = document.getElementById('viewer').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
      await page.evaluate((b) => {
        const el = document.getElementById('viewer');
        const ev = (t, x, y, bt) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'touch', pointerId: 4, isPrimary: true, clientX: x, clientY: y, buttons: bt, width: 40, height: 40, bubbles: true, cancelable: true }));
        const cx = b.x + b.w / 2, cy = b.y + b.h * 0.3;
        ev('pointerdown', cx - b.w * 0.35, cy, 1);
        for (let i = 1; i <= 48; i++) { const a = Math.PI + i / 48 * 1.92 * Math.PI; ev('pointermove', cx + b.w * 0.35 * Math.cos(a), cy + 30 * Math.sin(a), 1); }
        ev('pointerup', cx - b.w * 0.35, cy - 5, 0);
      }, b);
      await page.waitForFunction(() => document.querySelector('.card.current .card-foot:not([hidden]), .card.current .card-error'), null, { timeout: 30000 });
      await page.waitForTimeout(300);
      const req = mock().pop();
      const imgs = req.body.messages[0].content.filter((x) => x.type === 'image').length;
      await page.screenshot({ path: path.join(SHOTS, 'v14-scan-answer.png') });
      assert(imgs >= 1 && page.__api.length === 1, `images ${imgs}, requests ${page.__api.length}`);
      return `1 request with ${imgs} image(s) of the circled area`;
    });
    await step('Note Pen, meeting notes and zoom work on the scanned document', async () => {
      await page.click('#btn-note');
      const b = await page.evaluate(() => { const r = document.getElementById('viewer').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
      await page.evaluate((b) => { const el = document.getElementById('viewer'); const ev = (t, x, y, bt) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'touch', pointerId: 5, isPrimary: true, clientX: x, clientY: y, buttons: bt, width: 30, height: 30, bubbles: true, cancelable: true })); ev('pointerdown', b.x + 60, b.y + 200, 1); for (let i = 1; i < 20; i++) ev('pointermove', b.x + 60 + i * 10, b.y + 200 + i * 3, 1); ev('pointerup', b.x + 260, b.y + 260, 0); }, b);
      await page.waitForTimeout(800);
      const ann = await page.evaluate(() => window.__mas.annotations.count);
      await page.click('#btn-pen');
      await page.click('.card.current button[data-a="note"]');
      await page.click('#tab-notes');
      const notesTxt = await page.innerText('#notes-editor');
      await page.click('#tab-answers');
      const z0 = await page.evaluate(() => window.__mas.viewer.scale);
      await page.evaluate(() => window.__mas.viewer.zoomBy(2));
      const z1 = await page.evaluate(() => window.__mas.viewer.scale);
      await page.evaluate(() => window.__mas.viewer.fit('width'));
      assert(ann === 1 && /ទំព័រ/.test(notesTxt) && z1 > z0 * 1.8, JSON.stringify({ ann, z0, z1 }));
      return 'annotation ✓, answer added to notes ✓, zoom ✓';
    });
    await step('Add more pages later: Scan again opens the review with the existing pages; reopening asks first', async () => {
      await page.click('#btn-scan');
      await page.waitForSelector('#sc-review:not([hidden])');
      assert((await page.locator('.sc-item').count()) === 2, 'existing pages shown');
      await page.click('#sc-add');
      await capture(page);
      await page.click('#sc-confirm-open');
      await page.waitForSelector('#dialog:not([hidden])');   // marks/answers exist → confirmation
      await page.click('#dialog-ok');
      await page.waitForFunction(() => window.__mas.viewer.pages.length === 3, null, { timeout: 30000 });
      assert(await tracksLive(page) === 0, 'camera off');
      return '3 pages after adding one';
    });
    await step('Scanned pages are temporary: cleared with the document (New document)', async () => {
      await page.evaluate(() => document.getElementById('btn-new').click()); await page.click('#dialog-ok');
      const st = await page.evaluate(() => ({ pages: window.__mas.state.scanPages, doc: window.__mas.state.doc, scanner: window.__mas.scanner.pages.length }));
      if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-cancel');
      assert(st.pages === null && st.doc === null && st.scanner === 0, JSON.stringify(st));
      return 'scan pages released';
    });
    await step('Closing the scanner / locking the app always switches the camera off', async () => {
      await page.click('#btn-scan'); await waitVideo(page);
      await page.click('#sc-close');
      const a = await tracksLive(page);
      await page.click('#btn-scan'); await waitVideo(page);
      // simulate the app going to the background
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
      const b = await tracksLive(page);
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
      await waitVideo(page);
      const c = await tracksLive(page);
      // the idle lock fires while scanning (same code path as "Lock now")
      await page.evaluate(() => document.getElementById('btn-lock-now').click());
      await page.waitForSelector('#lock:not([hidden])');
      const d = await tracksLive(page);
      const hidden = await page.isHidden('#scanner');
      assert(a === 0 && b === 0 && c >= 1 && d === 0 && hidden, JSON.stringify({ a, b, c, d, hidden }));
      return 'close ✓, background ✓ (resumes when back), lock ✓';
    });
    allErrors.push(...page.__errors);
    await ctx.close();

    // ================================================================== Samsung tablet, torch + several lenses
    {
      const { ctx, page } = await newPage(browser, { ...devices['Galaxy Tab S4 landscape'], userAgent: SAMSUNG_UA }, { torch: true, lenses: true });
      await step('[Galaxy Tab · Samsung Internet UA] Ultra-wide lens given by default → switches to the main rear camera (camera2 0)', async () => {
        await page.click('#btn-scan');
        await waitVideo(page);
        const g = await page.evaluate(() => window.__gum);
        const last = g[g.length - 1];
        const label = await page.evaluate(() => window.__mas.scanner.stream.getVideoTracks()[0].label);
        assert(last.video.deviceId && last.video.deviceId.exact === 'main' && /camera2 0/.test(label), JSON.stringify(g));
        assert(await page.isVisible('#sc-switch'), 'lens switch button for several rear cameras');
        return `requests: ${g.map((x) => (x.video.deviceId ? x.video.deviceId.exact : 'facingMode')).join(' → ')}; front camera excluded`;
      });
      await step('Flashlight button appears when the camera supports a torch and toggles it', async () => {
        assert(await page.isVisible('#sc-torch'), 'torch visible');
        await page.click('#sc-torch');
        const on = await page.getAttribute('#sc-torch', 'aria-pressed');
        await page.click('#sc-torch');
        const t = await page.evaluate(() => window.__torch);
        assert(on === 'true' && JSON.stringify(t) === '[true,false]', JSON.stringify(t));
        return 'torch on → off';
      });
      await step('Tablet landscape layout: capture and result screen with side controls', async () => {
        await page.waitForFunction(() => window.__mas.scanner.liveQuad, null, { timeout: 10000 });
        await capture(page);
        await page.screenshot({ path: path.join(SHOTS, 'v14-scan-tablet.png') });
        const box = await page.locator('#sc-result').boundingBox();
        const vh = await page.evaluate(() => innerHeight);
        assert(box && box.height > 400 && box.y >= 0 && box.y + box.height <= vh, 'large preview that fits the screen ' + JSON.stringify(box));
        await page.click('#sc-confirm-open');
        await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.scan, null, { timeout: 30000 });
        return `preview ${Math.round(box.width)}×${Math.round(box.height)}`;
      });
      allErrors.push(...page.__errors);
      await ctx.close();
    }
    // ================================================================== no torch on the plain fake camera
    {
      const { ctx, page } = await newPage(browser, devices['Galaxy S9+']);
      await step('[Galaxy S9+] No torch capability → flashlight button hidden; single lens → no switch button', async () => {
        await page.click('#btn-scan'); await waitVideo(page);
        assert(await page.isHidden('#sc-torch') && await page.isHidden('#sc-switch'), 'hidden');
        await page.click('#sc-close');
        return 'ok';
      });
      await step('[Galaxy S9+] Screen locks in the middle of a scan → the scanned page is kept and the review returns after unlocking (v1.5)', async () => {
        await page.click('#btn-scan');
        await capture(page);
        await page.click('#sc-confirm');
        await page.waitForSelector('#sc-cam:not([hidden])');
        await waitVideo(page);
        await page.evaluate(() => document.getElementById('btn-lock-now').click());
        await page.waitForSelector('#lock:not([hidden])');
        const live = await tracksLive(page);
        await page.fill('#lock-password', PW); await page.click('#lock-submit');
        await page.waitForSelector('#lock', { state: 'hidden' });
        await page.waitForSelector('#sc-review:not([hidden])');
        const n = await page.locator('.sc-item').count();
        assert(live === 0 && n === 1, JSON.stringify({ live, n }));
        await page.click('#sc-open');
        await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.scan && window.__mas.viewer.pages.length === 1, null, { timeout: 30000 });
        return 'camera off while locked; 1 scanned page still there; opened';
      });
      allErrors.push(...page.__errors);
      await ctx.close();
    }
    // ================================================================== permission denied → native camera fallback
    {
      const { ctx, page } = await newPage(browser, devices['Pixel 7'], { deny: true });
      await step('Camera permission denied → clear Khmer help + native camera fallback (capture="environment")', async () => {
        await page.click('#btn-scan');
        await page.waitForSelector('#sc-nocam:not([hidden])');
        const msg = await page.innerText('#sc-nocam-msg');
        const cap = await page.getAttribute('#sc-native', 'capture');
        const acc = await page.getAttribute('#sc-native', 'accept');
        assert(/អនុញ្ញាត/.test(msg) && cap === 'environment' && acc === 'image/*' && await page.isHidden('#sc-shutter'), msg);
        await page.screenshot({ path: path.join(SHOTS, 'v14-scan-denied.png') });
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#sc-native-btn')]);
        await chooser.setFiles(path.join(SCAN, 'scan-light-desk.jpg'));
        await page.waitForSelector('#sc-edit:not([hidden])', { timeout: 30000 });
        await page.waitForSelector('#sc-busy', { state: 'hidden' });
        const c = await cur(page);
        const err = Math.max(...truth['scan-light-desk.jpg'].map((t, i) => Math.hypot(c.quad[i][0] - t[0], c.quad[i][1] - t[1]))) / 1600;
        assert(c.auto && err < 0.02, `err ${err}`);
        await page.click('#sc-confirm-open');
        await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.scan, null, { timeout: 30000 });
        return `native-camera photo auto-cropped (corner error ${(err * 100).toFixed(2)}%) and opened`;
      });
      allErrors.push(...page.__errors);
      await ctx.close();
    }
  }

  // ================================================================== plain http (no HTTPS) → native camera fallback
  if (ENGINE !== 'webkit') {
    const b2 = await chromium.launch({ args: ['--host-resolver-rules=MAP insecure-site.test 127.0.0.1', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
    const ctx = await b2.newContext({ ...devices['Pixel 7'] });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await step('Site opened over plain http (not HTTPS) → live camera not offered; Khmer explanation + native camera', async () => {
      await page.goto('http://insecure-site.test:' + new URL(BASE).port + '/');
      await page.fill('#lock-password', PW); await page.click('#lock-submit');
      await page.waitForSelector('#app:not([hidden])');
      const secure = await page.evaluate(() => window.isSecureContext);
      await page.click('#btn-scan');
      await page.waitForSelector('#sc-nocam:not([hidden])');
      const msg = await page.innerText('#sc-nocam-msg');
      assert(secure === false && /HTTPS/.test(msg) && await page.isVisible('#sc-native-btn'), msg);
      return 'isSecureContext=false → fallback (on GoDaddy keep HTTPS on)';
    });
    allErrors.push(...errs);
    await b2.close();
  }

  // ================================================================== fallback + processing (also WebKit / iPhone engine)
  {
    const dev = ENGINE === 'webkit' ? devices['iPhone 15'] : devices['Pixel 7'];
    const tag = ENGINE === 'webkit' ? 'iPhone 15 · WebKit' : 'Pixel 7 · Chrome';
    const { ctx, page } = await newPage(browser, dev, ENGINE === 'webkit' ? {} : { deny: true });
    await step(`[${tag}] Photos chosen in the scanner (several at once) are auto-cropped into pages`, async () => {
      await page.click('#btn-scan');
      await page.waitForSelector('#sc-nocam:not([hidden]), #sc-video', { timeout: 15000 });
      await page.waitForTimeout(1500);
      await page.setInputFiles('#sc-pick', [path.join(SCAN, 'scan-tilted.jpg'), path.join(SCAN, 'scan-sideways.jpg')]);
      await page.waitForSelector('#sc-edit:not([hidden])', { timeout: 40000 });
      await page.waitForSelector('#sc-busy', { state: 'hidden' });
      const c = await cur(page);
      const err = Math.max(...truth['scan-sideways.jpg'].map((t) => Math.min(...c.quad.map((q) => Math.hypot(q[0] - t[0], q[1] - t[1]))))) / 1600;
      assert(await page.evaluate(() => window.__mas.scanner.pages.length) === 1, 'first photo added directly');
      assert(err < 0.02, `sideways corner error ${err}`);
      // sideways photo: the page is landscape until rotated
      assert(c.outW > c.outH, 'sideways page is landscape');
      await page.click('#sc-rotate');
      await page.waitForFunction(() => window.__mas.scanner.cur.rot === 90 && document.getElementById('sc-busy').hidden);
      const r = await cur(page);
      assert(r.outH > r.outW, 'rotated upright');
      await page.click('#sc-confirm-open');
      await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.scan && window.__mas.viewer.pages.length === 2, null, { timeout: 40000 });
      await page.screenshot({ path: path.join(SHOTS, `v14-scan-photos-${ENGINE}.png`) });
      return `2 pages; sideways corner error ${(err * 100).toFixed(2)}%; rotated to portrait`;
    });
    await step(`[${tag}] Page without visible edges → whole photo kept, text straightened; corners editable`, async () => {
      await page.evaluate(() => document.getElementById('btn-new').click()); await page.click('#dialog-ok');
      if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-cancel');
      await page.click('#btn-scan');
      await page.waitForTimeout(1500);
      const flat = path.join(require('os').tmpdir(), 'flat-tilted.jpg');
      execFileSync('convert', [path.join(SCAN, 'source-page.png'), '-background', 'white', '-rotate', '3', '-gravity', 'center', '-crop', '850x1200+0+0', '+repage', '-quality', '90', flat]);
      await page.setInputFiles('#sc-pick', flat);
      await page.waitForSelector('#sc-edit:not([hidden])', { timeout: 30000 });
      await page.waitForSelector('#sc-busy', { state: 'hidden' });
      const info = await page.evaluate(() => ({ auto: window.__mas.scanner.cur.auto, skew: window.__mas.scanner.cur.skew, msg: document.getElementById('sc-auto-msg').textContent }));
      assert(!info.auto && Math.abs(info.skew - 3) < 1 && /កែជ្រុង/.test(info.msg), JSON.stringify(info));
      await page.click('#sc-close');      // no confirmed pages → the scanner simply closes
      assert(await page.isHidden('#scanner'), 'closed');
      return `skew estimated ${info.skew}° (true 3°)`;
    });
    allErrors.push(...page.__errors);
    await ctx.close();
  }

  console.log('\nPage errors:', allErrors.length ? allErrors : 'none');
  fs.writeFileSync(path.join(__dirname, `e2e-scan-${ENGINE}-results.json`), JSON.stringify({ when: new Date().toISOString(), simulatedCamera: true, results, pageErrors: allErrors }, null, 1));
  await browser.close();
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures || allErrors.length ? 1 : 0);
})();
