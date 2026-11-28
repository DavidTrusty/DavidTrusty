// Application controller: authentication & lock, document lifecycle,
// gesture → selection → Claude answer pipeline, settings, offline handling.

import { Viewer, pdfjsLib } from './viewer.js';
import { InputController, isIOS } from './input.js';
import { classifyGroup, selectFromGesture } from './gestures.js';
import { buildTextModel, headingBefore } from './textmodel.js';
import { askStream, postJson, getJson, setCsrf, ApiError } from './ai.js';
import { Panel } from './panel.js';
import { Indexer } from './indexer.js';
import { Nav } from './nav.js';
import { t, setLang, getLang, num } from './i18n.js';

const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ settings
const store = {
  get(k, d) { try { const v = localStorage.getItem('mas.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('mas.' + k, JSON.stringify(v)); } catch (_) { /* ignore */ } },
};
const settings = {
  lang: store.get('lang', 'km'),
  theme: store.get('theme', 'light'),
  size: store.get('size', 'm'),
  finger: store.get('finger2', 'auto'),
  panelW: store.get('panelW', null),   // default depends on device (see applySettingsUI)
  panelH: store.get('panelH', 38),
  collapsed: store.get('collapsed', false),
};

const state = {
  session: null,
  locked: true,
  lockedAt: 0,
  lastActivity: Date.now(),
  doc: null,              // {name, title, docId}
  models: new Map(),      // page index -> Promise<model|null>
  selections: [],         // {id, page, gesture, strokes, rectsN, regionN, text, current, key, cardId}
  requests: new Map(),    // cardId -> {abort}
  queued: null,           // card waiting for network
  wipeTimer: 0,
};

const viewer = new Viewer($('viewer'), $('pages'));
const input = new InputController(viewer);
input.selectionsProvider = () => state.selections;

const panel = new Panel($('cards'), $('panel-hint'), {
  onMore: (card) => requestAnswer(card, 'detail'),
  onRetry: (card) => (card.sel.kind === 'overview' ? (removeSelection(card.id), nav.overview()) : requestAnswer(card, card.retryPart || 'brief')),
  onCancel: (card) => cancelCard(card),
  onShow: (card) => showSelection(card.id),
  onRemove: (card) => removeSelection(card.id),
});

// v1.2: background indexing + search / navigation drawer (created further below).
let indexer = null, nav = null;

// ------------------------------------------------------------------ helpers
function shortHeading(h) {
  const m = h.match(/^\s*((?:មាត្រា|ជំពូក|ផ្នែក|Article|Chapter|Section)\s*[0-9០-៩]+)/i);
  return m ? m[1] : h.slice(0, 30);
}

/** Dice similarity of character bigrams (0..1) — catches near-identical re-selections. */
function similar(a, b) {
  if (a === b) return 1;
  const grams = (s) => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
  const A = grams(a), B = grams(b);
  let inter = 0, na = 0, nb = 0;
  for (const v of A.values()) na += v;
  for (const v of B.values()) nb += v;
  for (const [g, v] of A) if (B.has(g)) inter += Math.min(v, B.get(g));
  return na + nb ? (2 * inter) / (na + nb) : 0;
}

function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const a = new Uint8Array(16); crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
}

function applyTheme() {
  let th = settings.theme;
  if (th === 'auto') th = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = th;
  document.querySelector('meta[name="theme-color"]').content = th === 'dark' ? '#0d1424' : '#14284b';
}

function applySettingsUI() {
  setLang(settings.lang);
  applyTheme();
  const sizes = { m: '18px', l: '20px', xl: '23px' };
  document.documentElement.style.setProperty('--answer-size', sizes[settings.size] || '18px');
  if (settings.panelW == null) settings.panelW = input.isPhone ? 38 : 30;
  document.documentElement.style.setProperty('--panel-w', settings.panelW + '%');
  document.documentElement.style.setProperty('--panel-h', settings.panelH + '%');
  $('workspace').classList.toggle('panel-collapsed', !!settings.collapsed);
  input.fingerSetting = settings.finger;
  document.documentElement.classList.toggle('is-phone', input.isPhone);
  for (const [id, key] of [['set-lang', 'lang'], ['set-theme', 'theme'], ['set-size', 'size'], ['set-finger', 'finger']]) {
    $(id).querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === settings[key]));
  }
  $('lock-lang').textContent = getLang() === 'km' ? 'English' : 'ខ្មែរ';
  updatePageIndicator();
  updateModeUI(false);
}

function dialog({ title, html = '', ok = t('ok'), cancel = t('cancel'), input: inp = null, danger = false }) {
  return new Promise((resolve) => {
    const d = $('dialog');
    $('dialog-title').textContent = title;
    $('dialog-body').innerHTML = html;
    const field = $('dialog-input');
    field.hidden = !inp;
    if (inp) { field.type = inp.type || 'text'; field.value = inp.value || ''; field.inputMode = inp.inputMode || ''; field.placeholder = inp.placeholder || ''; }
    const okB = $('dialog-ok'), cB = $('dialog-cancel');
    okB.textContent = ok; okB.className = danger ? 'btn-danger' : 'btn-primary';
    cB.textContent = cancel || ''; cB.hidden = !cancel;
    d.hidden = false;
    if (inp) setTimeout(() => field.focus(), 50);
    const done = (res) => {
      d.hidden = true;
      okB.onclick = cB.onclick = null; field.onkeydown = null;
      resolve(res);
    };
    okB.onclick = () => done({ ok: true, value: field.value });
    cB.onclick = () => done({ ok: false });
    field.onkeydown = (e) => { if (e.key === 'Enter') done({ ok: true, value: field.value }); };
  });
}

// ------------------------------------------------------------------ auth & lock
function setupInstallHint() {
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  $('ios-install').hidden = !(isIOS() && !standalone);
}

async function boot() {
  applySettingsUI();
  setupInstallHint();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => settings.theme === 'auto' && applyTheme());
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => { /* optional */ });
  }
  await refreshSession();
}

async function refreshSession() {
  try {
    const s = await getJson('api/session.php');
    state.session = s;
    setCsrf(s.csrf);
    if (s.setupRequired) { showLock(t('setupRequired'), true); return; }
    if (s.authenticated) unlockUI();
    else showLock(state.doc ? t('lockedPrompt') : t('signInPrompt'));
  } catch (_) {
    showLock(t('needInternetLogin'), true);
    window.addEventListener('online', refreshSession, { once: true });
  }
}

function showLock(message, disabled = false) {
  state.locked = true;
  if (!state.lockedAt) state.lockedAt = Date.now();
  $('lock').hidden = false;
  $('app').classList.add('locked');
  $('lock-sub').textContent = message || t('signInPrompt');
  $('lock-msg').textContent = '';
  $('lock-password').value = '';
  $('lock-password').disabled = disabled;
  $('lock-submit').disabled = disabled;
  input.cancelPending();
  // Wipe a locked document after the configured time.
  clearTimeout(state.wipeTimer);
  if (state.doc) {
    const mins = (state.session && state.session.wipeLockedAfterMinutes) || 60;
    const remaining = mins * 60_000 - (Date.now() - state.lockedAt);
    state.wipeTimer = setTimeout(() => clearDocument(), Math.max(0, remaining));
  }
  if (!disabled) setTimeout(() => $('lock-password').focus(), 100);
}

function unlockUI() {
  state.locked = false;
  state.lockedAt = 0;
  clearTimeout(state.wipeTimer);
  $('lock').hidden = true;
  $('app').hidden = false;
  $('app').classList.remove('locked');
  state.lastActivity = Date.now();
  if (state.session && state.session.usage) updateUsage(state.session.usage);
  if (!store.get('ack.v1', false)) {
    dialog({ title: t('disclosureTitle'), html: t('disclosureBody'), ok: t('understood'), cancel: null }).then(() => store.set('ack.v1', true));
  }
  if (state.queued && navigator.onLine) flushQueued();
}

async function lockNow() {
  if (nav && nav.busy) nav.busy.cancel();
  // Abort answers in progress: nothing more is sent while locked.
  for (const [id, r] of state.requests) { r.abort(); const c = panel.cards.get(id); if (c) panel.fail(c, c.part || 'brief', 'cancelled'); }
  state.requests.clear();
  state.lockedAt = Date.now();
  showLock(t('lockedPrompt'));
  $('settings').hidden = true;
}

$('lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = $('lock-password').value;
  if (!pw) return;
  $('lock-submit').disabled = true;
  $('lock-msg').textContent = '';
  try {
    if (!state.session) await refreshSession();
    const r = await postJson('api/login.php', { password: pw });
    setCsrf(r.csrf);
    const s = await getJson('api/session.php');
    state.session = s;
    setCsrf(s.csrf);
    unlockUI();
  } catch (err) {
    if (err.code === 'locked') $('lock-msg').textContent = t('tooManyAttempts', { m: num(Math.ceil((err.extra.retry_after || 900) / 60)) });
    else if (err.code === 'net') $('lock-msg').textContent = t('needInternetLogin');
    else if (err.code === 'bad_csrf') { await refreshSession(); $('lock-msg').textContent = t('err_unauthorized'); }
    else $('lock-msg').textContent = t('wrongPassword');
    $('lock-password').select();
  } finally {
    $('lock-submit').disabled = false;
  }
});
$('lock-lang').addEventListener('click', () => { settings.lang = getLang() === 'km' ? 'en' : 'km'; store.set('lang', settings.lang); applySettingsUI(); });

// Idle lock + server keep-alive.
['pointerdown', 'keydown', 'wheel'].forEach((ev) => window.addEventListener(ev, () => { state.lastActivity = Date.now(); }, { passive: true, capture: true }));
setInterval(() => {
  if (state.locked || !state.session) return;
  const idle = Date.now() - state.lastActivity;
  if (idle > (state.session.lockAfterMinutes || 10) * 60_000) lockNow();
}, 10_000);
setInterval(async () => {
  if (state.locked || Date.now() - state.lastActivity > 5 * 60_000 || !navigator.onLine) return;
  try { await postJson('api/ping.php', {}); } catch (err) { if (err.status === 401 || err.status === 403) lockNow(); }
}, 4 * 60_000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !state.locked && state.session) {
    if (Date.now() - state.lastActivity > (state.session.lockAfterMinutes || 10) * 60_000) lockNow();
  }
  if (document.visibilityState === 'visible' && state.locked && state.lockedAt && state.doc) {
    const mins = (state.session && state.session.wipeLockedAfterMinutes) || 60;
    if (Date.now() - state.lockedAt > mins * 60_000) clearDocument();
  }
});

// ------------------------------------------------------------------ document
async function openFile(file) {
  if (!file) return;
  const maxMb = (state.session && state.session.maxPdfMb) || 150;
  if (file.size > maxMb * 1024 * 1024) { await dialog({ title: t('openFailed'), html: `<p>${t('tooBig', { mb: num(maxMb) })}</p>`, cancel: null }); return; }
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf, 0, Math.min(1024, buf.byteLength));
  const headStr = String.fromCharCode(...head);
  if (!headStr.includes('%PDF-')) { await dialog({ title: t('openFailed'), html: `<p>${t('notPdf')}</p>`, cancel: null }); return; }
  clearDocument();
  $('empty').hidden = true;
  $('loading-doc').hidden = false;
  let password;
  for (;;) {
    try {
      // PDF.js transfers the buffer to its worker; pass a copy for retries.
      const pdf = await viewer.open(new Uint8Array(buf.slice(0)), password);
      if (!pdf) return;
      let title = file.name.replace(/\.pdf$/i, '');
      try { const md = await pdf.getMetadata(); if (md && md.info && md.info.Title && md.info.Title.trim().length > 3) title = md.info.Title.trim(); } catch (_) { /* ignore */ }
      state.doc = { name: file.name, title, docId: viewer.docId };
      $('loading-doc').hidden = true;
      updatePageIndicator();
      updateModeUI(true);
      nav.onDocument(); // starts local indexing in the background
      return;
    } catch (err) {
      if (err && err.name === 'PasswordException') {
        $('loading-doc').hidden = true;
        const r = await dialog({ title: t('pdfPassword'), html: `<p>${t('pdfPasswordBody')}</p>`, input: { type: 'password' } });
        if (!r.ok) { clearDocument(); return; }
        password = r.value;
        $('loading-doc').hidden = false;
        continue;
      }
      $('loading-doc').hidden = true;
      clearDocument();
      await dialog({ title: t('openFailed'), html: `<p>${t('openFailed')}</p>`, cancel: null });
      return;
    }
  }
}

function clearDocument() {
  for (const r of state.requests.values()) r.abort();
  state.requests.clear();
  state.queued = null;
  input.cancelPending();
  if (nav) nav.reset();
  viewer.close();
  state.models.clear();
  state.selections = [];
  state.doc = null;
  panel.clear();
  $('file-input').value = '';
  $('empty').hidden = false;
  $('loading-doc').hidden = true;
  updatePageIndicator();
  updateBusy();
}

function getModel(index) {
  if (!state.models.has(index)) {
    const docId = viewer.docId;
    const p = (async () => {
      try {
        const page = await viewer.getPage(index);
        const tc = await page.getTextContent();
        if (docId !== viewer.docId) return null;
        return buildTextModel(tc, page.getViewport({ scale: 1 }), pdfjsLib.Util.transform);
      } catch (_) { return null; }
    })();
    state.models.set(index, p);
  }
  return state.models.get(index);
}

// ------------------------------------------------------------------ gestures
input.addEventListener('gesture', (e) => handleGesture(e.detail).catch((err) => console.warn('gesture failed', err && err.message)));

async function handleGesture({ page, strokes }) {
  if (state.locked || !state.doc) return;
  const p = viewer.pages[page];
  if (!p) return;
  const W = p.wPts, H = p.hPts;
  const group = classifyGroup(strokes.map((s) => s.pts.map((q) => ({ x: q.nx * W, y: q.ny * H }))));
  if (group.gesture === 'none') { input.redrawPage(page); return; }

  const model = await getModel(page);
  const sel = selectFromGesture(model, group, W, H);
  const reliable = !!(model && model.reliable);
  const text = reliable ? sel.text : '';
  const norm = (r) => ({ x0: r.x0 / W, y0: r.y0 / H, x1: r.x1 / W, y1: r.y1 / H });
  const regionN = norm(sel.region);
  const key = `${page}|${group.gesture}|${text || [regionN.x0, regionN.y0, regionN.x1, regionN.y1].map((v) => v.toFixed(2)).join(',')}`;

  // Same passage marked again → show the existing answer, no new API call.
  const dup = state.selections.find((s) => s.key === key || (s.page === page && text && s.text && similar(s.text, text) > 0.9));
  if (dup) {
    const card = panel.cards.get(dup.id);
    if (card && card.status !== 'error') {
      markCurrent(dup.id);
      panel.focus(dup.id);
      input.redrawPage(page);
      return;
    }
    removeSelection(dup.id);
  }

  const heading = model ? headingBefore(model, sel.lines.length ? sel.lines[0] : model.lines.length) : { article: '', chapter: '' };
  const selection = {
    id: uid(), page, gesture: group.gesture, key,
    strokes: strokes.map((s) => ({ pts: s.pts })),
    rectsN: reliable ? sel.rects.map(norm) : [],
    regionN, text, reliable, current: true,
    heading: shortHeading(heading.article || heading.chapter || ''),
    lines: sel.lines, sel,
  };
  state.selections.forEach((s) => { s.current = false; });
  state.selections.push(selection);
  nav.addPenPassage(selection);
  const pagesToRedraw = new Set(state.selections.map((s) => s.page));
  pagesToRedraw.forEach((i) => input.redrawPage(i));

  // Newer selection wins: cancel older first answers still streaming.
  for (const [id, r] of state.requests) {
    const c = panel.cards.get(id);
    if (c && c.part === 'brief') { r.abort(); state.requests.delete(id); panel.fail(c, 'brief', 'cancelled'); }
  }

  const card = panel.add({ id: selection.id, page, gesture: group.gesture, text: text, heading: selection.heading });
  expandPanelIfCollapsed();
  requestAnimationFrame(() => viewer.ensureVisible(page, regionN));

  // Build the payload (images + context) once; reused for retry/detail.
  card.payloadPromise = buildPayload(selection, model);
  requestAnswer(card, 'brief');
}

async function buildPayload(selection, model) {
  const { page } = selection;
  const images = [];
  try {
    images.push({ role: 'selection', data: await viewer.renderRegion(page, selection.regionN) });
    if (!selection.reliable) {
      images.push({ role: 'page', data: await viewer.renderRegion(page, { x0: 0, y0: 0, x1: 1, y1: 1 }, { maxSide: 1300, minWidth: 0, targetPtScale: 1.7, quality: 0.72 }) });
    }
  } catch (_) { /* rendering failed; send text only */ }
  const context = selection.reliable && model ? await buildContext(selection, model) : {};
  if (!context.heading && selection.heading) context.heading = selection.heading;
  return {
    gesture: selection.gesture,
    page: page + 1,
    pageCount: viewer.pageCount,
    docTitle: state.doc ? state.doc.title : '',
    selectedText: selection.text,
    textReliable: selection.reliable,
    context,
    images,
  };
}

async function buildContext(selection, model) {
  const ctx = { heading: '', before: '', after: '', docStart: '' };
  const lines = model.lines;
  const first = selection.lines.length ? selection.lines[0] : 0;
  const last = selection.lines.length ? selection.lines[selection.lines.length - 1] : first;
  const BEFORE = 1600, AFTER = 1100;
  let before = '';
  for (let i = first - 1; i >= 0 && before.length < BEFORE; i--) before = lines[i].text + (lines[i + 1] && lines[i + 1].para !== lines[i].para ? '\n' : ' ') + before;
  let after = '';
  for (let i = last + 1; i < lines.length && after.length < AFTER; i++) after += (lines[i - 1] && lines[i - 1].para !== lines[i].para ? '\n' : ' ') + lines[i].text;
  // Pull in neighbouring pages when the selection sits near a page edge.
  if (before.length < 400 && selection.page > 0) {
    const prev = await getModel(selection.page - 1);
    if (prev && prev.reliable) before = prev.fullText.slice(-Math.min(1000, BEFORE - before.length)) + '\n' + before;
  }
  if (after.length < 300 && selection.page + 1 < viewer.pageCount) {
    const next = await getModel(selection.page + 1);
    if (next && next.reliable) after += '\n' + next.fullText.slice(0, AFTER - after.length);
  }
  ctx.before = before.trim().slice(-BEFORE);
  ctx.after = after.trim().slice(0, AFTER);
  let h = headingBefore(model, first);
  for (let pg = selection.page - 1; pg >= Math.max(0, selection.page - 4) && !h.article; pg--) {
    const m = await getModel(pg);
    if (!m) break;
    const hp = headingBefore(m, m.lines.length - 1);
    h = { article: h.article || hp.article, chapter: h.chapter || hp.chapter };
  }
  ctx.heading = [h.chapter, h.article].filter(Boolean).join(' / ');
  if (selection.page > 0) {
    const m0 = await getModel(0);
    if (m0 && m0.reliable) ctx.docStart = m0.fullText.slice(0, 600);
  }
  return ctx;
}

async function requestAnswer(card, part) {
  if (state.locked) return;
  const old = state.requests.get(card.id);
  if (old) { old.abort(); state.requests.delete(card.id); }
  card.part = part;
  if (part === 'detail') {
    card.more.disabled = true;
    card.detail = '';
    if (card.detailEl) { card.detailEl.remove(); card.detailEl = null; }
  } else {
    card.brief = '';
    card.body.innerHTML = '';
    card.body.hidden = true;
  }
  if (!navigator.onLine) {
    panel.setLoading(card, 'waitingNet');
    state.queued = { card, part };
    updateBusy();
    return;
  }
  panel.setLoading(card, 'thinking');
  const base = await card.payloadPromise;
  if (!panel.cards.has(card.id)) return; // removed meanwhile
  const payload = { ...base, requestId: uid(), mode: part, previousAnswer: part === 'detail' ? card.brief.slice(0, 3500) : '' };
  const t0 = performance.now();
  let first = true;
  const req = askStream(payload, {
    onDelta: (txt) => {
      if (first) { first = false; card.ttft = Math.round(performance.now() - t0); }
      panel.appendText(card, part, txt);
    },
    onDone: (meta) => {
      state.requests.delete(card.id);
      panel.finish(card, part, { ...meta, ms: Math.round(performance.now() - t0) });
      card.perf = { ttftClientMs: card.ttft, totalClientMs: Math.round(performance.now() - t0), server: meta };
      if (store.get("debug", false)) window.__lastAnswerPerf = card.perf; // test instrumentation
      updateBusy();
    },
    onError: (err) => {
      state.requests.delete(card.id);
      if (err.code === 'unauthorized' || err.code === 'bad_csrf') {
        panel.fail(card, part, 'unauthorized');
        lockNow();
      } else if (!navigator.onLine && (err.code === 'net' || err.code === 'stalled')) {
        panel.setLoading(card, 'waitingNet');
        state.queued = { card, part };
      } else {
        panel.fail(card, part, err.code === 'duplicate' ? 'duplicate' : err.code);
      }
      updateBusy();
    },
  });
  state.requests.set(card.id, req);
  updateBusy();
}

function flushQueued() {
  const q = state.queued;
  state.queued = null;
  if (q && panel.cards.has(q.card.id)) requestAnswer(q.card, q.part);
}

function cancelCard(card) {
  const r = state.requests.get(card.id);
  if (r) { r.abort(); state.requests.delete(card.id); }
  if (state.queued && state.queued.card === card) state.queued = null;
  panel.fail(card, card.part || 'brief', 'cancelled');
  updateBusy();
}

function markCurrent(id) {
  const pages = new Set();
  state.selections.forEach((s) => { if (s.current || s.id === id) pages.add(s.page); s.current = s.id === id; });
  pages.forEach((p) => input.redrawPage(p));
}

function showSelection(id) {
  const s = state.selections.find((x) => x.id === id);
  if (!s) return;
  markCurrent(id);
  panel.focus(id);
  viewer.ensureVisible(s.page, s.regionN);
}

function removeSelection(id) {
  const r = state.requests.get(id);
  if (r) { r.abort(); state.requests.delete(id); }
  if (state.queued && state.queued.card.id === id) state.queued = null;
  const i = state.selections.findIndex((x) => x.id === id);
  if (i >= 0) {
    const [s] = state.selections.splice(i, 1);
    if (s.current && state.selections.length) state.selections[state.selections.length - 1].current = true;
    new Set([s.page, ...state.selections.map((x) => x.page)]).forEach((p) => input.redrawPage(p));
  }
  panel.remove(id);
  updateBusy();
}

function updateBusy() {
  const busy = state.requests.size > 0;
  $('panel-status').innerHTML = busy ? '<span class="spinner"></span>' : '';
}

function expandPanelIfCollapsed() {
  if (settings.collapsed) { settings.collapsed = false; store.set('collapsed', false); applySettingsUI(); }
}

// ------------------------------------------------------------------ search & navigation (v1.2)
indexer = new Indexer(viewer, getModel);
indexer.paused = () => !!input.stroke || viewer.pinching;
nav = new Nav({
  viewer, input, indexer, panel, dialog, postJson, askStream,
  session: () => state.session,
  locked: () => state.locked,
  showSelection: (id) => showSelection(id),
  registerRequest: (id, r) => { state.requests.set(id, r); updateBusy(); },
  unregisterRequest: (id) => { state.requests.delete(id); updateBusy(); },
  docTitle: () => (state.doc ? state.doc.title : ''),
  expandPanel: () => expandPanelIfCollapsed(),
});

// ------------------------------------------------------------------ toolbar
$('btn-upload').addEventListener('click', () => $('file-input').click());
$('empty-upload').addEventListener('click', () => $('file-input').click());
$('file-input').addEventListener('change', (e) => openFile(e.target.files && e.target.files[0]));
$('viewer').addEventListener('dragover', (e) => e.preventDefault());
$('viewer').addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) openFile(f); });

function updateModeUI(flash) {
  const pen = input.mode === 'pen';
  $('btn-pen').setAttribute('aria-pressed', String(pen));
  $('btn-scroll').setAttribute('aria-pressed', String(!pen));
  input.setMode(input.mode);
  const pill = $('mode-pill');
  pill.textContent = pen ? (input.fingerDraw ? t('modePenFinger') : t('modePen')) : t('modeScroll');
  $('empty-finger-hint').hidden = !input.fingerDraw;
  if (flash && state.doc) {
    pill.classList.add('show');
    clearTimeout(pill._t);
    pill._t = setTimeout(() => pill.classList.remove('show'), 1600);
  }
}
$('btn-pen').addEventListener('click', () => { input.mode = 'pen'; updateModeUI(true); });
$('btn-scroll').addEventListener('click', () => { input.mode = 'scroll'; input.cancelPending(); updateModeUI(true); });

$('btn-undo').addEventListener('click', () => {
  if (input.pending.length || input.stroke) { input.cancelPending(); return; }
  const last = state.selections[state.selections.length - 1];
  if (last) removeSelection(last.id);
});
$('btn-erase').addEventListener('click', () => {
  input.cancelPending();
  for (const [id, r] of state.requests) { r.abort(); const c = panel.cards.get(id); if (c) panel.fail(c, c.part || 'brief', 'cancelled'); }
  state.requests.clear();
  const pages = new Set(state.selections.map((s) => s.page));
  state.selections = [];
  pages.forEach((p) => input.redrawPage(p));
  nav.clearHighlight();
  updateBusy();
});
$('btn-new').addEventListener('click', async () => {
  if (!state.doc) { $('file-input').click(); return; }
  const r = await dialog({ title: t('newDocTitle'), html: `<p>${t('newDocBody')}</p>`, ok: t('clearConfirm'), danger: true });
  if (r.ok) { clearDocument(); $('file-input').click(); }
});

// Zoom popover
function placePopover(pop, anchor) {
  const r = anchor.getBoundingClientRect();
  pop.hidden = false;
  const pw = pop.offsetWidth;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.left + r.width / 2 - pw / 2)) + 'px';
  pop.style.top = (r.bottom + 6) + 'px';
}
$('btn-zoom').addEventListener('click', (e) => {
  e.stopPropagation();
  const pop = $('zoom-pop');
  if (!pop.hidden) { pop.hidden = true; return; }
  placePopover(pop, $('btn-zoom'));
  updateZoomLabel();
});
document.addEventListener('pointerdown', (e) => {
  const pop = $('zoom-pop');
  if (!pop.hidden && !pop.contains(e.target) && !$('btn-zoom').contains(e.target)) pop.hidden = true;
});
$('zoom-in').addEventListener('click', () => viewer.zoomBy(1.2));
$('zoom-out').addEventListener('click', () => viewer.zoomBy(1 / 1.2));
$('zoom-fitw').addEventListener('click', () => viewer.fit('width'));
$('zoom-fitp').addEventListener('click', () => viewer.fit('page'));
function updateZoomLabel() { $('zoom-val').textContent = num(viewer.zoomPercent) + '%'; }
viewer.addEventListener('scalechange', updateZoomLabel);

function updatePageIndicator() {
  const n = viewer.pageCount;
  $('page-ind').textContent = n ? `${num(viewer.currentPage + 1)} / ${num(n)}` : '– / –';
}
viewer.addEventListener('pagechange', updatePageIndicator);
$('btn-page').addEventListener('click', async () => {
  if (!viewer.pageCount) return;
  const r = await dialog({ title: t('goToPage'), html: `<p>1 – ${viewer.pageCount}</p>`, ok: t('go'), input: { type: 'number', inputMode: 'numeric', value: String(viewer.currentPage + 1) } });
  if (r.ok) {
    const v = parseInt(String(r.value).replace(/[០-៩]/g, (d) => '០១២៣៤៥៦៧៨៩'.indexOf(d)), 10);
    if (v >= 1) { nav.pushBack(); viewer.goToPage(v - 1); }
  }
});

// ------------------------------------------------------------------ panel sizing
$('panel-toggle').addEventListener('click', () => { settings.collapsed = !settings.collapsed; store.set('collapsed', settings.collapsed); applySettingsUI(); });
(() => {
  const sp = $('splitter');
  let drag = null;
  sp.addEventListener('pointerdown', (e) => { drag = { id: e.pointerId }; sp.setPointerCapture(e.pointerId); e.preventDefault(); });
  sp.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const ws = $('workspace').getBoundingClientRect();
    if (matchMedia('(orientation: portrait)').matches) {
      settings.panelH = Math.round(Math.max(18, Math.min(70, ((ws.bottom - e.clientY) / ws.height) * 100)));
      document.documentElement.style.setProperty('--panel-h', settings.panelH + '%');
    } else {
      settings.panelW = Math.round(Math.max(20, Math.min(55, ((ws.right - e.clientX) / ws.width) * 100)));
      if (settings.panelW == null) settings.panelW = input.isPhone ? 38 : 30;
  document.documentElement.style.setProperty('--panel-w', settings.panelW + '%');
    }
  });
  const end = () => { if (!drag) return; drag = null; store.set('panelW', settings.panelW); store.set('panelH', settings.panelH); };
  sp.addEventListener('pointerup', end);
  sp.addEventListener('pointercancel', end);
})();

// ------------------------------------------------------------------ settings
$('btn-settings').addEventListener('click', async () => {
  $('settings').hidden = false;
  try {
    const s = await getJson('api/session.php');
    if (s.usage) updateUsage(s.usage);
  } catch (_) { /* offline */ }
});
$('settings-close').addEventListener('click', () => { $('settings').hidden = true; });
$('settings').addEventListener('click', (e) => { if (e.target === $('settings')) $('settings').hidden = true; });
for (const [id, key] of [['set-lang', 'lang'], ['set-theme', 'theme'], ['set-size', 'size'], ['set-finger', 'finger']]) {
  $(id).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    settings[key] = b.dataset.v;
    store.set(key === 'finger' ? 'finger2' : key, settings[key]);
    applySettingsUI();
  });
}
function updateUsage(u) {
  const f = (v) => v.toFixed(2);
  $('usage-note').textContent = t('usage', { d: f(u.day_cost), db: f(u.daily_budget), m: f(u.month_cost), mb: f(u.monthly_budget) });
}
$('btn-lock-now').addEventListener('click', () => lockNow());
$('set-zoom').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-z]');
  if (!b) return;
  if (b.dataset.z === 'in') viewer.zoomBy(1.2); else if (b.dataset.z === 'out') viewer.zoomBy(1 / 1.2); else viewer.fit('width');
});
$('btn-logout').addEventListener('click', async () => {
  $('settings').hidden = true;
  clearDocument();
  try { await postJson('api/logout.php', {}); } catch (_) { /* ignore */ }
  state.session = null;
  await refreshSession();
});

// ------------------------------------------------------------------ connectivity
function updateOnline() {
  $('offline-bar').hidden = navigator.onLine;
  if (navigator.onLine && state.queued && !state.locked) flushQueued();
}
window.addEventListener('online', updateOnline);
window.addEventListener('offline', updateOnline);
updateOnline();

// Keyboard (for desktop testing / external keyboards)
window.addEventListener('keydown', (e) => {
  if (state.locked || e.target.tagName === 'INPUT') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); $('btn-undo').click(); }
  if (e.key === 'Escape') { input.cancelPending(); if (nav.isOpen) nav.close(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 'f') { e.preventDefault(); nav.open('results'); }
});

// Test instrumentation hooks (read-only state, no document content).
if (store.get("debug", false)) window.__mas = { viewer, input, state, panel, nav, indexer };

boot();
