// v4.0: first, so the Android app's speech, share and download helpers are in place before any module needs them
import './nativebridge.js';
// Application controller: authentication & lock, document lifecycle,
// gesture → selection → Claude answer pipeline, settings, offline handling.

import { Viewer, pdfjsLib, pdfWorker } from './viewer.js';
import { InputController, isIOS } from './input.js';
import { classifyGroup, selectFromGesture, selectLines } from './gestures.js';
import { PenUI } from './penui.js';
import { Chat } from './chat.js';
import { buildTextModel, headingBefore } from './textmodel.js';
import { askStream, postJson, getJson, setCsrf, ApiError, setAiGuard } from './ai.js';
import { aiPermission, normFolder } from './docmeta.js';
import { blobSha256 } from './docintel.js';
import { ImportQueue, TextQueue, pdfText, folderFor, titleOf } from './bulkimport.js';
import { Panel } from './panel.js';
import { Indexer } from './indexer.js';
import { Nav } from './nav.js';
import { Annotations } from './annotations.js';
import { Notes } from './notes.js';
import { Scanner } from './scanner.js';
import { Library } from './library.js';
import { Compare } from './compare.js';
import { Calendar } from './calendar.js';
import { Knowledge } from './knowledge.js';
import { NewsCentre } from './news.js';
import { Work } from './work.js';
import { Writer } from './write.js';
import { searchDrafts } from './writecore.js';
import { Redactor } from './redact.js';
import { MeetingRecorder } from './recorder.js';
import { RefPane } from './refpane.js';
import { strictest, dueTaskReminders } from './workcore.js';
import { zonedEpoch } from './calcore.js';
import { ScheduleReader } from './schedule.js';
import { SyncUI } from './syncui.js';
import { TotpUI } from './totpui.js';
import { SecUI } from './secui.js';
import { Bio } from './biometric.js';
import { detect, prepareDocument, prepareImage, thumbnail, decodeText, decodeImage, ACCEPT } from './docsource.js';
import { renderMarkdown } from './panel.js';
import { t, setLang, getLang, num } from './i18n.js';
import * as SP from './speak.js';
import { ClaudeBridge } from './claudebridge.js';
import { Assistant } from './assistant.js';
// v4.0 Chandy AI Anywhere: index.php?assistant=1 is the compact assistant window (Android "Ask Chandy AI")
const ASSISTANT = /[?&]assistant=1(?:&|$)/.test(location.search);
let assistant = null;

const $ = (id) => document.getElementById(id);
// The previous version's page (kept by a browser without a service worker) running this version's script:
// the elements of this version are missing. Stop here quietly and let the update keeper load the fresh page,
// instead of failing on the first missing element.
if (!$('appnav') || !$('calview') || !$('kview') || !$('wview') || !$('nview')) {
  window.dispatchEvent(new Event('mas-stale-page'));
  await new Promise(() => {});
}

// ------------------------------------------------------------------ v2.2: AI processing by classification
// restricted → never sent; confidential → asks, naming the document (the answer is remembered 15 minutes for it).
// Questions in the "general" Ask AI scope carry no document content and are not affected.
const aiConfirmed = new Map();
// Every document whose content a request carries is checked — the open one, both sides of a comparison (they may
// come from different documents), and any documents a library-wide question draws on (aiDocs, set by the caller).
// v2.4: a project may carry its own rule; the stricter of the project's rule and the document's label applies
const aiPerm = (m) => strictest(aiPermission(m), work ? work.projects : [], m.id);
let aiDocs = null;                 // ids of library documents the next AI request(s) carry, besides the open one
async function withAiDocs(ids, fn) { const prev = aiDocs; aiDocs = ids; try { return await fn(); } finally { aiDocs = prev; } }
const aiGuardFn = async (url, body) => {
  if (work && !work.loaded && library && library.active) await work.load();      // project rules must be known first
  if (/api\/chat\.php/.test(url) && body.scope === 'general') return true;
  const ids = new Set(aiDocs || []);
  if (state.doc && state.doc.libId && !body.noOpenDoc) ids.add(state.doc.libId);
  if (/api\/compare\.php/.test(url) && compare && compare.cur) for (const k of ['a', 'b']) { const sd = compare.cur[k]; if (sd && sd.doc && sd.doc.libId) ids.add(sd.doc.libId); }
  const metas = [...ids].map((id) => library.all.find((x) => x.id === id)).filter(Boolean);
  const nameOf = (m) => escHtml(m.title || m.name || '');
  const never = metas.filter((m) => aiPerm(m) === 'never');
  if (never.length) { toast(metas.length > 1 ? t('aiRestrictedNamed', { name: never.map((m) => m.title || m.name || '').join(', ') }) : t('aiRestricted'), 7000); return false; }
  const ask = metas.filter((m) => aiPerm(m) === 'ask' && !((aiConfirmed.get(m.id) || 0) > Date.now()));
  if (!ask.length) return true;
  const r = await dialog({ title: t('aiConfirmTitle'), html: `<p>${t('aiConfirmBody', { name: ask.map(nameOf).join(', ') })}</p>`, ok: t('aiConfirmOk') });
  if (r.ok) for (const m of ask) aiConfirmed.set(m.id, Date.now() + 15 * 60_000);
  return r.ok;
};
setAiGuard(aiGuardFn);

// ------------------------------------------------------------------ v2.2: importing many documents
const fmtMB = (b) => (b / 1048576 >= 10 ? Math.round(b / 1048576) : Math.round(b / 104857.6) / 10) + ' MB';
let importQ = null, textQ = null, textTimer = 0;
const textFailed = new Set();   // documents whose text could not be read: not retried until «Try again» or the next session
async function pdfPageCount(file) {
  try { const pdf = await pdfjsLib.getDocument({ worker: pdfWorker(), data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, isImageDecoderSupported: false }).promise; const n = pdf.numPages; await pdf.destroy(); return n; } catch (_) { return 0; }
}
async function startImport(fileList, fromFolder, preset = '') {
  const files = [...(fileList || [])].filter((f) => !/^\./.test(f.name));   // hidden system files (.DS_Store …)
  if (!files.length || !library.active) return;
  if (importQ && importQ.state.running) { toast(t('bulkBusy')); return; }
  const total = files.reduce((a, f) => a + f.size, 0);
  const r = await dialog({
    title: t('bulkImport'),
    html: `<p>${t('bulkConfirm', { n: num(files.length), size: fmtMB(total) })}</p>
      <label class="dm-row"><input type="checkbox" id="bulk-keepdup"> ${escHtml(t('bulkKeepDup'))}</label>
      <p class="muted">${escHtml(t(fromFolder ? 'bulkFolderNote' : 'bulkFolderAsk'))}</p>`,
    ok: t('bulkStart'),
    input: { type: 'text', value: preset, placeholder: t('libFolderName') },
  });
  if (!r.ok) return;
  const keep = !!document.getElementById('bulk-keepdup') && document.getElementById('bulk-keepdup').checked;
  const base = normFolder(r.value || '');
  stopTextQueue();
  importQ = new ImportQueue({
    detect,
    hash: (f) => blobSha256(f),
    existingHash: (sha) => library.byHash(sha),
    save: async ({ file, kind, folder, sha }) => {
      const meta = { name: file.name, title: titleOf(file.name), kind: kind === 'heic' ? 'image' : kind, scan: false, folder, openedAt: 0, imported: Date.now(),
        pageCount: kind === 'pdf' ? await pdfPageCount(file) : (kind === 'image' || kind === 'heic') ? 1 : 0 };
      const role = kind === 'image' || kind === 'heic' ? 'out' : 'file';
      return library.addDocument(meta, [{ name: file.name, type: file.type || '', role, info: role === 'out' ? { rotate: 0 } : null, data: file }], { quiet: true });
    },
  });
  const card = $('bulk-card');
  const paint = () => {
    const s = importQ.state;
    card.hidden = false;
    $('bulk-title').textContent = t(s.running ? (s.paused ? 'bulkPaused' : 'bulkImporting') : (s.cancelled ? 'bulkStopped' : 'bulkDone'));
    $('bulk-count').textContent = ` ${num(s.done)} / ${num(s.total)}`;
    $('bulk-bar').max = Math.max(1, s.total); $('bulk-bar').value = s.done;
    $('bulk-line').textContent = [t('bulkSaved', { n: num(s.saved.length) }), s.skipped.length ? t('bulkSkipped', { n: num(s.skipped.length) }) : '', s.failed.length ? t('bulkFailed', { n: num(s.failed.length) }) : '',
      s.stoppedFull ? t('bulkFull') : '', s.running && s.current ? '· ' + s.current : ''].filter(Boolean).join(' · ');
    $('bulk-pause').hidden = $('bulk-cancel').hidden = !s.running;
    $('bulk-pause').textContent = t(s.paused ? 'bulkResume' : 'bulkPause');
    $('bulk-errors').hidden = s.running || !(s.failed.length || s.skipped.length);
    $('bulk-close').hidden = s.running;
  };
  let last = 0;
  importQ.addEventListener('progress', () => { paint(); if (Date.now() - last > 1500) { last = Date.now(); library.render(); } });
  importQ.addEventListener('done', () => { paint(); library.render(); scheduleTextQueue(800); });
  paint();
  const items = files.map((f) => ({ file: f, folder: folderFor(f, base) }));
  await importQ.run(items, { duplicates: keep ? 'keep' : 'skip' });
}
// v3.4.1: the import goes into the folder open in the library explorer (its sub-folders kept for a folder import)
let importBase = '';
async function chooseImport(base = '') {
  importBase = base;
  const folderOk = 'webkitdirectory' in document.createElement('input') && !isIOS;
  const a = folderOk ? await actionSheet(t('bulkImport'), [['files', t('bulkChooseFiles')], ['dir', t('bulkChooseFolder')]], t('bulkNote')) : 'files';
  if (a === 'files') $('bulk-files').click();
  if (a === 'dir') $('bulk-dir').click();
}
$('lib-import').addEventListener('click', () => chooseImport(library.cwd || ''));
$('bulk-files').accept = ACCEPT;
$('bulk-files').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; startImport(f, false, importBase); });
$('bulk-dir').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; startImport(f, true, importBase); });
// "Add documents here": one document opens (and is saved into the folder), several are imported into it
$('lx-files').accept = ACCEPT;
$('lx-files').addEventListener('change', (e) => {
  const f = [...e.target.files]; e.target.value = '';
  const path = $('lx-files').dataset.folder || '';
  if (!f.length) { library.pendingFolder = null; return; }
  if (f.length === 1) { library.pendingFolder = { path, at: Date.now() }; openFiles(f); }
  else { library.pendingFolder = null; startImport(f, false, path); }
});
$('lx-files').addEventListener('cancel', () => { library.pendingFolder = null; });
$('bulk-pause').addEventListener('click', () => { if (!importQ) return; if (importQ.state.paused) importQ.resume(); else importQ.pause(); });
$('bulk-cancel').addEventListener('click', () => importQ && importQ.cancel());
$('bulk-close').addEventListener('click', () => { $('bulk-card').hidden = true; });
$('bulk-errors').addEventListener('click', () => {
  const s = importQ ? importQ.state : null; if (!s) return;
  const li = (x) => `<li dir="auto">${escHtml(x)}</li>`;
  dialog({ title: t('bulkReport'), cancel: null, html:
    (s.failed.length ? `<p><b>${escHtml(t('bulkFailed', { n: num(s.failed.length) }))}</b></p><ul class="bulk-list">${s.failed.map((x) => li(`${x.name} — ${t('bulkErr_' + x.code) === 'bulkErr_' + x.code ? t('bulkErr_error') : t('bulkErr_' + x.code)}`)).join('')}</ul>` : '')
    + (s.skipped.length ? `<p><b>${escHtml(t('bulkSkipped', { n: num(s.skipped.length) }))}</b></p><ul class="bulk-list">${s.skipped.map((x) => li(`${x.name} = ${x.dupOf}`)).join('')}</ul>` : '') });
});

// Reading the text of saved documents (on this device), while the library screen is showing
// v2.2 on-device OCR (Settings → «អានស្កេន…», off by default): pages without a text layer and photos are read by
// ocr.js in this browser. Nothing is sent anywhere; the original file is never changed.
const OCR_MAX_PAGES = 150;         // per document; pages beyond this are not read and are counted (ocrSkipped), never guessed
let ocrMod = null;
let ocrPaused = false;             // paused from the progress line, for this session
let lowBattery = false;            // below 20 % and not charging (where the browser reports it): OCR waits
const ocrOn = () => settings.ocr === 'on' && !ocrPaused && !lowBattery;
if (navigator.getBattery) navigator.getBattery().then((b) => {
  const upd = () => { const low = !b.charging && b.level < 0.2; if (low !== lowBattery) { lowBattery = low; if (!low) scheduleTextQueue(1500); } };
  upd(); b.addEventListener('levelchange', upd); b.addEventListener('chargingchange', upd);
}).catch(() => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loadOcr = () => (ocrMod = ocrMod || import('./ocr.js').catch((e) => { ocrMod = null; throw e; }));
/** The small status line above the library list; act = 'pause' | 'resume' | 'retry' shows a button. */
function textLine(msg, act = '') {
  const line = $('lib-text-line'), btn = $('lib-ocr-btn');
  if (!line) return;
  line.hidden = !msg; $('lib-text-msg').textContent = msg || '';
  btn.hidden = !act; btn.dataset.act = act;
  btn.textContent = act ? t({ pause: 'ocrPause', resume: 'ocrResume', retry: 'ocrRetry' }[act]) : '';
}
async function ocrIdleLine() {   // what to show when nothing is being read
  if (settings.ocr !== 'on' || !library.active || state.doc) return textLine('');
  if (ocrPaused || lowBattery) { const n = (await library.ocrPending()).length; return n ? textLine(t(lowBattery && !ocrPaused ? 'ocrLowBattery' : 'ocrPausedLine', { n: num(n) }), ocrPaused ? 'resume' : '') : textLine(''); }
  if (textFailed.size) return textLine(t('ocrFailedLine', { n: num(textFailed.size) }), 'retry');
  textLine('');
}
async function ocrImageFile(blob, info, stop, name) {
  const ocr = await loadOcr();
  const f = new File([blob], name || 'image', { type: blob.type || '' });   // detect() reads the name as well as the bytes
  const bmp = await decodeImage(f, await detect(f));
  const rot = ((Number(info && info.rotate) || 0) % 360 + 360) % 360;
  const c = document.createElement('canvas');
  const swap = rot === 90 || rot === 270;
  c.width = swap ? bmp.height : bmp.width; c.height = swap ? bmp.width : bmp.height;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.translate(c.width / 2, c.height / 2); x.rotate((rot * Math.PI) / 180); x.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  if (bmp.close) bmp.close();
  try { return await ocr.recognize(c, { shouldStop: stop }); } finally { c.width = c.height = 0; }
}
async function extractText(doc, file, stop) {
  const blob = file.blob || file.data;            // vault.loadFiles gives {blob}
  if (doc.kind === 'pdf') {
    const r = { ...(await pdfText(pdfjsLib, new Uint8Array(await blob.arrayBuffer()), { shouldStop: stop, worker: pdfWorker() })), source: 'pdf' };
    if (!ocrOn() || !r.empty.length || stop()) return r;
    const ocr = await loadOcr();
    const todo = r.empty.slice(0, OCR_MAX_PAGES);
    const name = doc.title || doc.name || '';
    textLine(t('ocrPreparing'));
    await ocr.ready((f) => textLine(t('ocrPreparing') + ` ${Math.round(f * 100)}%`));
    textLine(t('ocrReading', { name, n: num(0), total: num(todo.length) }), 'pause');
    let k = 0;
    const o = await ocr.ocrPdfPages(pdfjsLib, new Uint8Array(await blob.arrayBuffer()), todo, { worker: pdfWorker(),   // a fresh copy: PDF.js takes the first
      shouldStop: stop,
      onPage: async () => {
        k++; if (!stop()) textLine(t('ocrReading', { name, n: num(k), total: num(todo.length) }), 'pause');   // after Pause the line already says "paused"
        // keep the device cool and responsive: a short breath after every page, a longer rest every 10 pages
        await sleep(k % 10 === 0 ? 2500 : 120);
      },
    });
    if (stop()) return r;
    const texts = r.pageTexts.slice();
    for (const [n, s] of o.texts) if (s.replace(/\s/g, '').length >= 3) texts[n - 1] = s.replace(/\n{2,}/g, '\n');   // one blank line = a page break in the stored text
    const ocrPages = [...o.texts.keys()].filter((n) => o.texts.get(n).replace(/\s/g, '').length >= 3);
    const confs = ocrPages.map((n) => o.conf.get(n));
    return {
      text: texts.join('\n\n'), pages: r.pages, source: ocrPages.length ? 'ocr' : 'pdf',
      empty: r.empty.filter((n) => !ocrPages.includes(n)),
      ocr: { ocrAt: Date.now(), ocrPages, uncertain: o.uncertain.filter((n) => ocrPages.includes(n)), unreadable: o.unreadable, ocrConf: confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : 0,
        ocrSkipped: Math.max(0, r.empty.length - todo.length) },
    };
  }
  if (doc.kind === 'image' && ocrOn()) {
    textLine(t('ocrPreparing'));
    await (await loadOcr()).ready((f) => textLine(t('ocrPreparing') + ` ${Math.round(f * 100)}%`));
    textLine(t('ocrReading', { name: doc.title || doc.name || '', n: num(1), total: num(1) }), 'pause');
    const o = await ocrImageFile(blob, file.info, stop, file.name || doc.name);
    if (stop()) return { text: '', source: 'none', pages: 1 };
    const has = o.text.replace(/\s/g, '').length >= 3;
    return { text: o.text, source: has ? 'ocr' : 'none', pages: 1, empty: has ? [] : [1],
      ocr: { ocrAt: Date.now(), ocrPages: has ? [1] : [], uncertain: has && o.uncertain ? [1] : [], unreadable: o.unreadable ? [1] : [], ocrConf: o.conf, ocrAngle: o.angle, ocrEnlarged: o.enlarged || 0 } };
  }
  if (doc.kind === 'txt') { const text = decodeText(await blob.arrayBuffer()); return { text, source: 'doc', pages: 0 }; }
  if (['docx', 'odt', 'rtf', 'doc'].includes(doc.kind)) {
    const src = await prepareDocument(new File([blob], doc.name || 'x'), doc.kind);
    try {
      const text = src.pages.map((p) => { const b = [...p.el.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,td,th')].map((x) => x.textContent.trim()).filter(Boolean); return b.length ? b.join('\n') : p.el.textContent; }).join('\n\n');
      return { text, source: 'doc', pages: src.pages.length };
    } finally { if (src.cleanup) src.cleanup(); }
  }
  return { text: '', source: 'none', pages: doc.pageCount || 0 };
}
const textCanRun = () => library.active && !state.doc && state.locked === false && !(importQ && importQ.state.running) && !document.hidden;
document.addEventListener('visibilitychange', () => { if (!document.hidden && !state.doc) scheduleTextQueue(1500); });   // no reading in a background tab
function stopTextQueue() { clearTimeout(textTimer); if (textQ) textQ.stop(); }
function scheduleTextQueue(ms = 4000) {
  clearTimeout(textTimer);
  textTimer = setTimeout(async () => {
    if (!textCanRun()) return;
    if (textQ && textQ.state.running) { if (textQ.state.cancelled) scheduleTextQueue(1000); return; }   // a stopped queue is finishing its current document
    textQ = new TextQueue({
      pending: async () => {
        const ids = await library.textPending();
        if (ocrOn()) for (const id of await library.ocrPending()) if (!ids.includes(id)) ids.push(id);
        return ids.filter((id) => !textFailed.has(id));
      },
      load: (id) => library.vault.loadFiles(id).catch((e) => { textFailed.add(id); throw e; }),
      extract: (doc, file, stop) => extractText(doc, file, stop).catch((e) => { textFailed.add(doc.id); throw e; }),
      store: (id, text, source, info) => library.storeText(id, text, source, info), canRun: textCanRun,
    });
    const line = $('lib-text-line');
    textQ.addEventListener('progress', (e) => { const s = e.detail; if (!s.total || !s.running) line.hidden = true; else textLine(t('textReading', { n: num(s.done), total: num(s.total) })); });
    textQ.addEventListener('done', async (e) => {
      const s = e.detail;
      ocrIdleLine();
      if (ocrMod && !(s.total && !s.cancelled)) ocrMod.then((m) => m.unload()).catch(() => {});   // free the engine's memory
      if (s.ocrDocs && s.done === s.total) toast(t(s.uncertain ? 'ocrDoneUncertain' : 'ocrDone', { n: num(s.ocrDocs), u: num(s.uncertain) }), 7000);
      else if (s.total && s.done === s.total && (s.needsOcr || s.partial)) toast(t(ocrOn() ? 'ocrNothing' : 'textDoneOcr', { n: num(s.needsOcr + s.partial) }), 6000);
      if (s.total && !s.cancelled) scheduleTextQueue(2000);   // documents added meanwhile (finishes when none are left)
    });
    await textQ.run();
  }, ms);
}

$('lib-ocr-btn').addEventListener('click', () => {
  const act = $('lib-ocr-btn').dataset.act;
  if (act === 'pause') { ocrPaused = true; stopTextQueue(); ocrIdleLine(); scheduleTextQueue(1500); }   // text layers are still read; scans wait
  else if (act === 'resume') { ocrPaused = false; textLine(''); scheduleTextQueue(300); }
  else if (act === 'retry') { textFailed.clear(); textLine(''); scheduleTextQueue(300); }
});

// ------------------------------------------------------------------ settings
const store = {
  get(k, d) { try { const v = localStorage.getItem('mas.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('mas.' + k, JSON.stringify(v)); } catch (_) { /* ignore */ } },
};
const settings = {
  lang: store.get('lang', 'km'),
  theme: store.get('theme', 'light'),
  size: store.get('size', 'm'),
  finger: ({ on: 'finger', off: 'stylus' })[store.get('finger3', store.get('finger2', 'auto'))] || store.get('finger3', store.get('finger2', 'auto')),
  panelW: store.get('panelW', null),   // default depends on device (see applySettingsUI)
  panelH: store.get('panelH', 38),
  collapsed: store.get('collapsed', false),
  fx: store.get('fx', 'auto'),            // v1.9: visual effects (auto | full | lite)
  chatW: store.get('chatW', 46),          // v1.9: panel width while «សួរ AI» is open (split screen)
  chatH: store.get('chatH', 62),          // v1.9: its height on portrait tablets
  ocr: store.get('ocr', 'off'),           // v2.2: read scans and photos on this device (downloads the OCR engine once)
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
  preview: null,          // v1.7: an uncertain selection shown for confirmation (nothing sent yet)
  wipeTimer: 0,
  offline: false,         // unlocked on this device without the server (no AI until signed in online)
  restoring: null,        // a saved document is being reopened
  source: null,           // original file(s) of the open document, for saving to the library
};

const viewer = new Viewer($('viewer'), $('pages'));
const input = new InputController(viewer);
input.selectionsProvider = () => { const base = compare ? [...state.selections, ...compare.marks()] : state.selections; return state.preview ? [...base, state.preview.selection] : base; };

const panel = new Panel($('cards'), $('panel-hint'), {
  onMore: (card) => (card.sel.kind === 'compare' ? compare.request(card, 'detail') : requestAnswer(card, 'detail')),
  onRetry: (card) => (card.sel.kind === 'compare' ? compare.retry(card) : card.sel.kind === 'overview' ? (removeSelection(card.id), nav.overview()) : requestAnswer(card, card.retryPart || 'brief')),
  onCancel: (card) => (card.sel.kind === 'compare' ? compare.cancelCard(card) : cancelCard(card)),
  onShow: (card) => showSelection(card.id),
  onRemove: (card) => (card.sel.kind === 'compare' ? compare.remove(card.id) : removeSelection(card.id)),
  onNote: (card) => addCardToNotes(card),
  onShowSide: (card, k) => { if (isNarrowPanel()) { /* keep the page visible on phones */ } compare.showSide(card.id, k); },
  onCopy: (card) => copyText(compare.textOf(card)),
  onAsk: (card) => chat.askAbout(card.id),
});

// v1.2: background indexing + search / navigation drawer (created further below).
let compare = null, penui = null, chat = null, syncui = null;
let indexer = null, nav = null, annotations = null, notes = null, scanner = null, library = null, calendar = null, knowledge = null, news = null, work = null, writer = null, redactor = null, recorder = null;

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

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  let th = settings.theme;
  // evaluated fresh each time: a kept MediaQueryList's value can lag in WebKit until its change event is delivered
  if (th === 'auto') th = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = th;
  document.querySelector('meta[name="theme-color"]').content = th === 'dark' ? '#0a1022' : '#efedfb';
  if (typeof input !== 'undefined' && input && input.themeChanged) input.themeChanged();
}

/** v1.9: «សួរ AI» opens as a wider split screen (document | conversation); each keeps its own width. */
function chatSplit() { return settings.panelTab === 'chat' && !input.isPhone; }
function applyPanelWidth() {
  document.documentElement.style.setProperty('--panel-w', (chatSplit() ? settings.chatW : settings.panelW) + '%');
  document.documentElement.style.setProperty('--panel-h', (chatSplitPortrait() ? settings.chatH : settings.panelH) + '%');
  placePenBar();
}
window.addEventListener('resize', () => { if (typeof input !== 'undefined' && input) applyPanelWidth(); }, { passive: true });   // portrait ⇄ landscape, split screen
/** v1.9 QA: the floating pen bar follows the document area at once (not one resize event later). */
function placePenBar() { if (typeof penui !== 'undefined' && penui && penui._placeFloat) penui._placeFloat(); }
/** Portrait tablets: «សួរ AI» opens as a taller bottom part so the writing area fits; its height is kept separately. */
function chatSplitPortrait() { return settings.panelTab === 'chat' && !input.isPhone && window.innerWidth >= 700 && matchMedia('(orientation: portrait)').matches; }
/** v1.9: glass effects only where the device can afford them (never over the document while drawing). */
function applyFx() {
  let lite = settings.fx === 'lite';
  if (settings.fx === 'auto') {
    const weak = (navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
    const noBlur = !(window.CSS && (CSS.supports('backdrop-filter', 'blur(2px)') || CSS.supports('-webkit-backdrop-filter', 'blur(2px)')));
    lite = !!(weak || noBlur || slowFrames || matchMedia('(prefers-reduced-transparency: reduce)').matches);
  }
  document.documentElement.classList.toggle('fx-lite', lite);
}
/** v1.9 QA: "automatic" also watches how fast this device really draws: if it cannot keep ~45 frames per
 *  second while idle, the glass effects give way to solid surfaces for this session. */
let slowFrames = false;
function sampleFrameRate() {
  if (settings.fx !== 'auto' || slowFrames || document.hidden) return;
  const times = []; let last = 0;
  const tick = (now) => {
    if (last) times.push(now - last);
    last = now;
    if (times.length < 45) { requestAnimationFrame(tick); return; }
    const sorted = times.slice().sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)];
    if (median > 22) { slowFrames = true; applyFx(); }
  };
  requestAnimationFrame(tick);
}
setTimeout(sampleFrameRate, 2500);
function updateHomeDate() {
  const el = document.getElementById('home-date');
  if (!el) return;
  const d = new Date();
  if (getLang() === 'km') {
    // written out here: not every browser carries Khmer date names
    const days = ['អាទិត្យ', 'ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
    const months = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
    el.textContent = `ថ្ងៃ${days[d.getDay()]} ទី${num(d.getDate())} ខែ${months[d.getMonth()]} ឆ្នាំ${num(d.getFullYear())}`;
  } else {
    try { el.textContent = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d); } catch (_) { el.textContent = ''; }
  }
}

function applySettingsUI() {
  setLang(settings.lang);
  applyTheme();
  const sizes = { m: '18px', l: '20px', xl: '23px' };
  document.documentElement.style.setProperty('--answer-size', sizes[settings.size] || '18px');
  if (settings.panelW == null) settings.panelW = input.isPhone ? 38 : 30;
  applyPanelWidth();
  applyFx();
  updateHomeDate();
  $('workspace').classList.toggle('panel-collapsed', !!settings.collapsed);
  input.fingerSetting = settings.finger;
  document.documentElement.classList.toggle('is-phone', input.isPhone);
  for (const [id, key] of [['set-lang', 'lang'], ['set-theme', 'theme'], ['set-size', 'size'], ['set-finger', 'finger'], ['set-fx', 'fx'], ['set-ocr', 'ocr']]) {
    if (!$(id)) continue;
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

/** Simple list of choices (document menu). Resolves with the chosen key or null. */
function actionSheet(title, items, note = '') {
  return new Promise((resolve) => {
    const d = $('actions');
    $('actions-title').textContent = title;
    $('actions-list').innerHTML = (note ? `<p class="muted action-note"></p>` : '') + items.map(([k, label, cls]) => `<button type="button" class="action-item${cls ? ' ' + cls : ''}" data-k="${k}"></button>`).join('');
    if (note) $('actions-list').querySelector('.action-note').textContent = note;
    $('actions-list').querySelectorAll('.action-item').forEach((b, i) => { b.textContent = items[i][1]; });
    d.hidden = false;
    const done = (v) => { d.hidden = true; $('actions-list').onclick = null; $('actions-cancel').onclick = null; d.onclick = null; resolve(v); };
    $('actions-list').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) done(b.dataset.k); };
    $('actions-cancel').onclick = () => done(null);
    d.onclick = (e) => { if (e.target === d) done(null); };
  });
}
function busy(on, text) {
  $('loading-doc').hidden = !on;
  if (on && text) $('loading-text').textContent = text;
}

// ------------------------------------------------------------------ auth & lock
function setupInstallHint() {
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  $('ios-install').hidden = !(isIOS() && !standalone);
}

async function boot() {
  // v3.5.1: a device that stays signed in shows only the logo while it reopens (no password field flashing up)
  if (!store.get('stay', false)) $('lock').classList.remove('restoring');
  applySettingsUI();
  setupInstallHint();
  // v1.9 QA: "automatic" theme follows the device. The query is kept (not left to garbage collection), and the
  // theme is checked again whenever the app comes back to the screen: iPads switch to dark at sunset, possibly
  // while the app was in the background and missed the change event.
  darkQuery.addEventListener('change', () => settings.theme === 'auto' && applyTheme());
  document.addEventListener('visibilitychange', () => { if (!document.hidden && settings.theme === 'auto') applyTheme(); });
  // The service worker is registered and kept up to date by assets/js/update.js.
  await library.init();
  await refreshSession();
}

/** v3.4.2: how long the app may stay unused before it locks (Infinity when the device stays signed in). */
function lockMs(s) { return s && s.staySignedIn ? Infinity : ((s && s.lockAfterMinutes) || 10) * 60_000; }
function offlineSession() { return { offline: true, lockAfterMinutes: store.get('lockAfter', 10), staySignedIn: store.get('stay', false) }; }

async function refreshSession() {
  try {
    const s = await getJson('api/session.php');
    state.session = s;
    setCsrf(s.csrf);
    state.offline = false;
    store.set('lockAfter', s.lockAfterMinutes || 10); store.set('stay', !!s.staySignedIn);
    if (s.setupRequired) { showLock(t('setupRequired'), true); return; }
    if (s.authenticated) {
      // Signed in already (remembered session). Saved documents also need the device key:
      // it is kept only while the app was used within the auto-lock time, else the password is asked.
      // v3.4.2: with "stay signed in" the device key is kept until the owner signs out or locks by hand.
      if (library.exists && !library.active && !(await library.tryCached(lockMs(s)))) { showLock(t('lockedPrompt')); return; }
      unlockUI();
    } else showLock(state.doc ? t('lockedPrompt') : t('signInPrompt'));
  } catch (_) {
    // No connection to the server. Saved documents can still be opened with the password —
    // or straight away on a device that stays signed in (v3.4.2).
    if (library.exists && store.get('stay', false) && (library.active || (await library.tryCached(Infinity)))) {
      state.offline = true;
      if (!state.session) state.session = offlineSession();
      unlockUI();
      window.addEventListener('online', () => refreshSession(), { once: true });
      return;
    }
    if (library.exists) { state.offline = true; showLock(t('offlineUnlockPrompt')); }
    else showLock(t('needInternetLogin'), true);
    window.addEventListener('online', () => { if (state.locked) refreshSession(); }, { once: true });
  }
}

/** Brute-force guard for unlocking on the device without the server. */
function localThrottle(failed) {
  const k = 'lockFails', now = Date.now();
  const f = store.get(k, { n: 0, until: 0 });
  if (failed === undefined) return f.until > now ? Math.ceil((f.until - now) / 1000) : 0;
  if (!failed) { store.set(k, { n: 0, until: 0 }); return 0; }
  f.n += 1;
  if (f.n >= 5) f.until = now + Math.min(15 * 60_000, 30_000 * 2 ** (f.n - 5));
  store.set(k, f);
  return 0;
}

/**
 * v3.3: with sync switched on for this server, signing in is all that is needed: the encrypted library on this device
 * is switched on (with the password just typed — no extra question) and connected to the same cloud library as the
 * other devices. With sync off on the server nothing changes (the library stays an explicit choice).
 */
async function afterSignInSync(pw) {
  try {
    if (syncui) syncui.checkServer().catch(() => {});      // v3.4.3: the chip shows "Not syncing" if this device stays unconnected
    if (!syncui || !pw) return;
    // test-only (debug builds): the older suites drive the manual "Advanced" set-up themselves
    // test builds (debug on) keep the older manual flow unless a test opts in, so suites written for it stay meaningful
    if (localStorage.getItem('mas.debug') === 'true' && localStorage.getItem('mas.autoSync') !== 'true') return;
    if (!library.exists) {
      if (!library.prepared || !(await syncui.serverOn())) return;
      if (!(await library.enable())) return;
    }
    state.lastAutoSync = await syncui.autoConnect(pw);
  } catch (_) { /* sync retries at the next sign-in; documents on this device are untouched */ }
}

/** The app password was changed since this device's documents were protected: ask for the old one once. */
async function resolveVaultMismatch(newPw) {
  $('dialog').classList.add('over-lock');          // this question is asked while the sign-in screen is still up
  try {
    for (;;) {
      const r = await dialog({ title: t('vaultOldPwTitle'), html: `<p>${t('vaultOldPwBody')}</p>`, ok: t('unlock'), cancel: t('later'), input: { type: 'password' } });
      if (!r.ok) return false;
      if (r.value && await library.rewrap(r.value, newPw)) return true;
      $('lock-msg').textContent = t('wrongPassword');
    }
  } finally { $('dialog').classList.remove('over-lock'); $('lock-msg').textContent = ''; }
}

let lockShownBefore = false;
function showLock(message, disabled = false) {
  state.locked = true;
  if (knowledge) knowledge.drop();
  if (news) news.drop();
  if (work) work.drop();
  if (writer) writer.drop();
  if (redactor) redactor.stop();
  if (refpane) refpane.close();
  if (assistant) assistant.onLock();
  sessionTabs.length = 0;          // decrypted texts are not kept while locked
  if (!state.lockedAt) state.lockedAt = Date.now();
  $('lock').hidden = false;
  $('lock').classList.remove('restoring');
  $('app').classList.add('locked');
  $('lock-sub').textContent = message || t('signInPrompt');
  $('lock-msg').textContent = '';
  // v1.9: the first sign-in screen keeps what was typed while the app was still loading (slow devices);
  // every later lock clears the field, as before.
  if (lockShownBefore) $('lock-password').value = '';
  if ($('lock-otp')) { $('lock-otp').hidden = true; $('lock-otp').value = ''; }
  $('lock-bio').hidden = disabled || !Bio.enabled();
  lockShownBefore = true;
  $('lock-password').disabled = disabled;
  $('lock-submit').disabled = disabled;
  input.cancelPending();
  if (scanner) scanner.suspend();   // never leave the camera running behind the lock screen (scanned pages are kept)
  // Wipe a locked document after the configured time.
  clearTimeout(state.wipeTimer);
  if (state.doc) {
    const mins = (state.session && state.session.wipeLockedAfterMinutes) || 60;
    const remaining = mins * 60_000 - (Date.now() - state.lockedAt);
    // The open document is cleared from memory after a long lock. Work saved in the library
    // stays there (encrypted); typed notes are never discarded by the lock.
    state.wipeTimer = setTimeout(() => { clearDocument(); if (notes && notes.vaultMode) notes.wipeSession(); }, Math.max(0, remaining));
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
  notes.setVaultMode(library.active);
  updateDocUI();
  if (assistant) assistant.unlocked();
  else setTimeout(() => { if (typeof takeSharedFiles === 'function') takeSharedFiles(); if (typeof takeLaunch === 'function') takeLaunch(); }, 300);
  updateOnline();
  if (scanner) scanner.resume();
  if (!store.get('ack.v1', false)) {
    dialog({ title: t('disclosureTitle'), html: t('disclosureBody'), ok: t('understood'), cancel: null }).then(() => store.set('ack.v1', true));
  }
  if (state.queued && navigator.onLine) flushQueued();
  if (compare && compare.queued && navigator.onLine) compare.flush();
}

async function lockNow() {
  if (nav && nav.busy) nav.busy.cancel();
  // Abort answers in progress: nothing more is sent while locked.
  for (const [id, r] of state.requests) { r.abort(); const c = panel.cards.get(id); if (c) panel.fail(c, c.part || 'brief', 'cancelled'); }
  state.requests.clear();
  if (compare) compare.sync();
  if (chat) chat.onLock();
  state.lockedAt = Date.now();
  showLock(t('lockedPrompt'));
  $('settings').hidden = true;
  // a running recording is stopped and stored before the key leaves memory
  if (recorder && recorder.recording) { try { await recorder.stop(); } catch (_) { /* nothing more can be saved */ } }
  // Everything is written to the library first; then the key is dropped from memory.
  await library.lock();
  if (recorder) recorder.drop();
  // only after the final save: the calendar leaves memory with the key
  if (calendar) calendar.onLock();
}

$('lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  // v2.1: a password from fingerprint / face unlock (decrypted on this device) is used exactly like a typed one
  const fromBio = !!state.bioPw;
  const pw = state.bioPw || $('lock-password').value;
  state.bioPw = null;
  if (!pw) { $('lock-password').focus(); return; }
  $('lock-submit').disabled = true;
  $('lock-msg').textContent = '';
  try {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'net' });
    if (!state.session || state.offline) { const s0 = await getJson('api/session.php'); state.session = s0; setCsrf(s0.csrf); }
    // v2.1 two-step sign-in: the code field appears only when the server asks for it
    const otpEl = $('lock-otp');
    const r = await postJson('api/login.php', otpEl.hidden ? { password: pw } : { password: pw, otp: otpEl.value.trim() });
    otpEl.hidden = true; otpEl.value = '';
    setCsrf(r.csrf);
    const s = await getJson('api/session.php');
    state.session = s;
    state.offline = false;
    setCsrf(s.csrf);
    store.set('lockAfter', s.lockAfterMinutes || 10); store.set('stay', !!s.staySignedIn);
    localThrottle(false);
    if (syncui) syncui.pwSignIn = Date.now();   // v3.5.1: this sign-in connects the library with this password; no second prompt
    if ((await library.onPassword(pw)) === 'mismatch') await resolveVaultMismatch(pw);
    unlockUI();
    secui.afterLogin(r.security);   // v3.1: wrong passwords or codes since the previous sign-in
    afterSignInSync(pw);            // v3.3: sign in → everything syncs (runs in the background, never blocks reading)
  } catch (err) {
    if (err.code === 'otp_required' || err.code === 'otp_invalid') {
      const otpEl = $('lock-otp');
      const first = otpEl.hidden;
      otpEl.hidden = false; otpEl.value = '';
      $('lock-msg').textContent = err.code === 'otp_invalid' ? t('otpWrong') : t('otpPrompt');
      setTimeout(() => otpEl.focus(), 50);
      if (first || err.code === 'otp_invalid') return;
    } else if (err.code === 'locked') $('lock-msg').textContent = t('tooManyAttempts', { m: num(Math.ceil((err.extra.retry_after || 900) / 60)) });
    else if (err.code === 'net' || (err.status >= 500 && library.exists)) {
      // Server not reachable: open the saved documents on this device with the password.
      const wait = localThrottle();
      if (!library.exists) $('lock-msg').textContent = t('needInternetLogin');
      else if (wait) $('lock-msg').textContent = t('tooManyAttemptsSec', { s: num(wait) });
      else if (await library.tryLocal(pw)) {
        localThrottle(false);
        state.offline = true;
        if (!state.session) state.session = offlineSession();
        unlockUI();
        toast(t('offlineMode'), 6000);
      } else if (fromBio) { Bio.disable(); $('lock-bio').hidden = true; $('lock-msg').textContent = t('bioStale'); }
      else { localThrottle(true); $('lock-msg').textContent = t('wrongPassword'); }
    }
    else if (err.code === 'bad_csrf') { await refreshSession(); $('lock-msg').textContent = t('err_unauthorized'); }
    else if (fromBio && err.code === 'invalid') { Bio.disable(); $('lock-bio').hidden = true; $('lock-msg').textContent = t('bioStale'); }
    else $('lock-msg').textContent = t('wrongPassword');
    $('lock-password').select();
  } finally {
    $('lock-submit').disabled = false;
  }
});
$('lock-bio').addEventListener('click', async () => {
  $('lock-msg').textContent = '';
  try { state.bioPw = await Bio.unlock(); } catch (e) {
    $('lock-msg').textContent = t(e.code === 'cancelled' ? 'bioCancelled' : e.code === 'unsupported' ? 'bioUnsupported' : 'bioFailed');
    return;
  }
  // not requestSubmit(): the (empty) password field is `required`, and the browser would refuse the form
  $('lock-form').dispatchEvent(new Event('submit', { cancelable: true }));
});
$('lock-lang').addEventListener('click', () => { settings.lang = getLang() === 'km' ? 'en' : 'km'; store.set('lang', settings.lang); applySettingsUI(); });

// Idle lock + server keep-alive.
['pointerdown', 'keydown', 'wheel', 'input', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { state.lastActivity = Date.now(); }, { passive: true, capture: true }));
// keep the device key "fresh" only while the app is really being used
setInterval(() => { if (!state.locked && Date.now() - state.lastActivity < 70_000) library.touch(); }, 60_000);
setInterval(() => {
  if (state.locked || !state.session) return;
  const idle = Date.now() - state.lastActivity;
  if (idle > lockMs(state.session)) lockNow();
}, 10_000);
setInterval(async () => {
  if (state.locked || Date.now() - state.lastActivity > 5 * 60_000 || !navigator.onLine) return;
  try { await postJson('api/ping.php', {}); } catch (err) { if (err.status === 401 || err.status === 403) lockNow(); }
}, 4 * 60_000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !state.locked && state.session) {
    if (Date.now() - state.lastActivity > lockMs(state.session)) lockNow();
  }
  if (document.visibilityState === 'visible' && state.locked && state.lockedAt && state.doc) {
    const mins = (state.session && state.session.wipeLockedAfterMinutes) || 60;
    if (Date.now() - state.lockedAt > mins * 60_000) clearDocument();
  }
});

// ------------------------------------------------------------------ document
const IMAGE_KINDS = new Set(['image', 'heic']);
const KIND_LABEL = { pdf: 'PDF', docx: 'Word', doc: 'Word (.doc)', odt: 'ODT', rtf: 'RTF', txt: 'TXT', image: '', heic: 'HEIC' };

/** Open one document, or several photographs as one multi-page document. */
async function openFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  const maxMb = (state.session && state.session.maxPdfMb) || 150;
  const total = files.reduce((a, f) => a + f.size, 0);
  if (total > maxMb * 1024 * 1024) { await dialog({ title: t('openFailed'), html: `<p>${t('tooBig', { mb: num(maxMb) })}</p>`, cancel: null }); return; }
  const kinds = await Promise.all(files.map((f) => detect(f)));
  // Already in the library (same name and size)? Open the saved copy with its marks and answers.
  if (files.length === 1 && library.active) {
    const ex = library.find(files[0].name, files[0].size);
    if (ex) { toast(t('libAlready')); return library.open(ex.id); }
  }
  if (kinds.every((k) => IMAGE_KINDS.has(k))) {
    if (files.length === 1) return openImages([{ file: files[0], rotate: 0 }]);
    return arrangeImages(files.map((f) => ({ file: f, rotate: 0 })));
  }
  const i = kinds.findIndex((k) => !IMAGE_KINDS.has(k));
  if (files.length > 1) toast(t('oneDocAtATime'));
  return openDocument(files[i], kinds[i]);
}

async function openDocument(file, kind) {
  // v1.9 QA: an empty file (e.g. a download that failed) gets a clear message instead of a blank page
  if (!file.size) { await dialog({ title: t('openFailed'), html: `<p>${t('fileEmpty')}</p>`, cancel: null }); return; }
  if (kind === 'unknown' || kind === 'zip') { await dialog({ title: t('openFailed'), html: `<p>${t('unsupportedFormat')}</p>`, cancel: null }); return; }
  await library.flush();            // the document being replaced is written to the library first
  clearDocument();
  $('empty').hidden = true;
  $('loading-doc').hidden = false;
  $('loading-text').textContent = t('preparingDoc', { kind: KIND_LABEL[kind] || '' });
  state.source = { kind, files: [{ name: file.name, type: file.type || '', role: 'file', data: file }] };
  try {
    const src = await prepareDocument(file, kind);
    if (src.type === 'pdf') return openPdf(file, src.data);
    viewer.openPages(src);
    state.doc = { name: file.name, title: file.name.replace(/\.[^.]+$/, ''), docId: viewer.docId, kind };
    $('loading-doc').hidden = true;
    afterOpen();
    if (src.note === 'doc_text_only') toast(t('docTextOnly'), 6000);
  } catch (err) {
    $('loading-doc').hidden = true;
    clearDocument();
    const key = { doc_encrypted: 'docEncrypted', doc_not_word: 'unsupportedFormat' }[err && err.message] || 'openFailedFormat';
    await dialog({ title: t('openFailed'), html: `<p>${t(key)}</p>`, cancel: null });
  }
}

async function openPdf(file, buf) {
  let password;
  for (;;) {
    try {
      // PDF.js transfers the buffer to its worker; pass a copy for retries.
      const pdf = await viewer.open(new Uint8Array(buf.slice(0)), password);
      if (!pdf) return;
      let title = file.name.replace(/\.pdf$/i, '');
      try { const md = await pdf.getMetadata(); const mt = md && md.info && md.info.Title ? String(md.info.Title).replace(/^Microsoft (Word|PowerPoint) - /, '').trim() : ''; if (mt.length > 3 && !/^(untitled|document\d*|doc\d*|ឯកសារ)(\.\w+)?$/i.test(mt)) title = mt; } catch (_) { /* ignore */ }
      state.doc = { name: file.name, title, docId: viewer.docId, kind: 'pdf' };
      $('loading-doc').hidden = true;
      afterOpen();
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

async function openImages(items, { maxSide = 2200, name: docName = '', scanPages = null, libId = null } = {}) {
  await library.flush();
  clearDocument();
  $('empty').hidden = true;
  $('loading-doc').hidden = false;
  try {
    const pages = [];
    for (let k = 0; k < items.length; k++) {
      $('loading-text').textContent = t('preparingImages', { d: num(k + 1), n: num(items.length) });
      pages.push(await prepareImage(items[k].file, items[k].rotate, maxSide));
    }
    viewer.openPages({ type: 'image', pages });
    const name = docName || (items.length === 1 ? items[0].file.name : t('photoDocName', { n: num(items.length) }));
    state.doc = { name, title: name.replace(/\.[^.]+$/, ''), docId: viewer.docId, kind: 'image' };
    if (scanPages) {
      // a scan: keep the processed page and the original photo of every page
      state.doc.scan = true; state.scanPages = scanPages; state.doc.libId = libId;
      state.source = { kind: 'image', scan: true, files: [
        ...scanPages.map((p, i) => ({ name: `scan-${i + 1}.jpg`, type: 'image/jpeg', role: 'out', info: { mode: p.mode, rot: p.rot, quad: p.quad, srcW: p.srcW, srcH: p.srcH, auto: p.auto }, data: p.outBlob })),
        ...scanPages.map((p, i) => ({ name: `photo-${i + 1}.jpg`, type: 'image/jpeg', role: 'src', info: { for: i }, data: p.srcBlob || p.outBlob })),
      ] };
    } else state.source = { kind: 'image', files: items.map((it) => ({ name: it.file.name, type: it.file.type || '', role: 'out', info: { rotate: it.rotate || 0 }, data: it.file })) };
    $('loading-doc').hidden = true;
    afterOpen();
  } catch (err) {
    $('loading-doc').hidden = true;
    clearDocument();
    await dialog({ title: t('openFailed'), html: `<p>${t('imageFailed')}</p>`, cancel: null });
  }
}

function afterOpen() {
  if (pendingSchedule && Date.now() - pendingSchedule < 15 * 60000 && !state.restoring) { pendingSchedule = 0; setTimeout(() => schedule.read(), 400); }
  else pendingSchedule = 0;
  updatePageIndicator();
  updateModeUI(true);
  nav.onDocument(); // starts local indexing in the background
  if (chat) chat.onDocument(true);
  updateDocUI();
  if (!state.restoring) saveCurrent();
}

/** Toolbar / home screen state that depends on whether a document is open. */
function updateDocUI() {
  $('app').classList.toggle('has-doc', !!state.doc);
  $('app').classList.toggle('lib-on', library.active);
  $('workspace').classList.toggle('home-min', !state.doc && settings.panelTab === 'answers');
  if (!state.doc) { library.render(); if (calendar) renderHomeSched(); scheduleTextQueue(); }
  else { stopTextQueue(); if (calendar && calendar.isOpen) calendar.close(); if (knowledge && knowledge.isOpen) knowledge.close(); if (news && news.isOpen) news.close(); if (work && work.isOpen) work.close(); }
  library.updateIndicator();
  if (penui) penui.sync();
  renderTabs();
}

/** Store the open document in the library (if the user has switched it on). */
async function saveCurrent() {
  const doc = state.doc, src = state.source;
  if (!doc || !src || !library.active) { library.updateIndicator(); return; }
  if (doc.libId) {
    // an existing scan with pages added / changed
    if (src.scan) await library.replaceFiles(doc.libId, src.files, { pageCount: viewer.pageCount, name: doc.name });
    library.markDirty(50);
    return;
  }
  const id = await library.addDocument({ name: doc.name, title: doc.title, kind: src.kind, scan: !!src.scan, pageCount: viewer.pageCount }, src.files);
  if (id && state.doc === doc) { doc.libId = id; library.markDirty(50); storeDocText(); }
  library.updateIndicator();
}

/** Reopen a document from the library with everything that was saved with it. */
async function openStored(doc, files, st) {
  state.restoring = { id: doc.id };
  try {
    const outs = files.filter((f) => f.role !== 'src');
    if (!outs.length) return false;
    if (doc.scan || doc.kind === 'image') {
      const items = outs.map((f) => ({ file: new File([f.blob], f.name, { type: f.type }), rotate: (f.info && f.info.rotate) || 0 }));
      let scanPages = null;
      if (doc.scan) {
        const srcs = files.filter((f) => f.role === 'src');
        scanPages = outs.map((f, i) => ({ ...(f.info || {}), outBlob: f.blob, srcBlob: (srcs.find((x) => x.info && x.info.for === i) || {}).blob || f.blob, flat: null, src: null }));
      }
      await openImages(items, { maxSide: doc.scan ? 2600 : 2200, name: doc.name, scanPages, libId: doc.id });
    } else {
      await openDocument(new File([outs[0].blob], outs[0].name || doc.name, { type: outs[0].type }), doc.kind);
    }
    if (!state.doc) return false;
    state.doc.libId = doc.id;
    if (doc.title) state.doc.title = doc.title;
    applyState(st);
    updateDocUI();
    return true;
  } finally { state.restoring = null; }
}

/** Everything about the open document that is worth keeping (plain data). */
function collectState() {
  if (!state.doc || state.restoring) return null;
  const r5 = (v) => Math.round(v * 1e5) / 1e5;
  const selections = [];
  for (const s of state.selections) {
    const c = panel.cards.get(s.id);
    selections.push({
      id: s.id, page: s.page, gesture: s.gesture, key: s.key, text: s.text, reliable: s.reliable, heading: s.heading,
      rectsN: s.rectsN, regionN: s.regionN, strokes: s.strokes.map((k) => ({ pts: k.pts.map((q) => ({ nx: r5(q.nx), ny: r5(q.ny) })) })),
      brief: c && c.status === 'done' ? c.brief : (c && c.saved ? c.saved.brief : ''), detail: c && c.status === 'done' ? c.detail : (c && c.saved ? c.saved.detail : ''),
    });
  }
  const overviews = [];
  for (const c of panel.cards.values()) if (c.sel.kind === 'overview' && c.status === 'done' && c.brief) overviews.push({ id: c.id, text: c.sel.text, brief: c.brief });
  return {
    v: 1, savedAt: Date.now(), pageCount: viewer.pageCount, page: viewer.currentPage, pos: viewer.getPosition(),
    annotations: annotations.serialize(), selections, overviews,
    bookmarks: nav.bookmarks, history: nav.serializeHistory(), consent: nav.consent, tocEdits: nav.tocEdits,
    comparisons: compare.serialize(),
    transcripts: indexer.serializeTranscripts(),
    chats: chat ? chat.serializeDoc() : [],                 // v1.8 (optional; older versions ignore it)
    marks: state.selections.length + annotations.count,
  };
}

/** Put a saved state back: marks, answers (no AI call), bookmarks, history, reading position. */
function applyState(st) {
  if (!st || typeof st !== 'object') return;
  const ok = (i) => Number.isInteger(i) && i >= 0 && i < viewer.pageCount;
  annotations.load((st.annotations || []).filter((a) => ok(a.page)));
  for (const s of st.selections || []) {
    if (!ok(s.page) || !s.id) continue;
    const sel = { ...s, current: false, lines: [], sel: null, restored: true };
    delete sel.brief; delete sel.detail;
    state.selections.push(sel);
    const card = panel.add({ id: s.id, page: s.page, gesture: s.gesture, text: s.text, heading: s.heading });
    if (s.brief) { panel.restore(card, s.brief, s.detail); card.saved = { brief: s.brief, detail: s.detail || '' }; }
    else panel.fail(card, 'brief', 'cancelled');
  }
  for (const o of st.overviews || []) {
    const card = panel.add({ id: o.id, kind: 'overview', page: -1, gesture: 'area', text: o.text || '' });
    panel.restore(card, o.brief, '');
  }
  compare.load(st.comparisons, ok);       // v1.6 (absent in older saves)
  if (chat) chat.loadDoc(st.chats);       // v1.8 (absent in older saves)
  if (state.selections.length) state.selections[state.selections.length - 1].current = true;
  nav.loadState(st);
  if (Array.isArray(st.transcripts) && st.transcripts.length) indexer.pendingTranscripts = st.transcripts.filter((x) => ok(x.page));
  new Set([...state.selections.map((x) => x.page)]).forEach((pg) => input.redrawPage(pg));
  if (st.pos && ok(st.pos.index)) {
    const pos = st.pos;
    const go = () => { if (pos.fitMode) viewer.fit(pos.fitMode); viewer.setPosition({ ...pos, scale: pos.fitMode ? viewer.scale : Math.max(0.3, Math.min(6, pos.scale || viewer.scale)) }); };
    go(); requestAnimationFrame(go);
  }
}

/** A restored selection has no text-model lines yet: recompute them before asking AI again. */
async function rebuildPayload(id, side = null) {
  const s = side || state.selections.find((x) => x.id === id);
  if (!s) throw new Error('selection gone');
  const p = viewer.pages[s.page];
  const model = await getModel(s.page);
  const W = p.wPts, H = p.hPts;
  const group = classifyGroup(s.strokes.map((k) => k.pts.map((q) => ({ x: q.nx * W, y: q.ny * H }))));
  const sel = selectFromGesture(model, group, W, H);
  s.lines = sel.lines; s.sel = sel;
  return buildPayload(s, model);
}

/** One side (A or B) of a comparison: the passage, a little context, and the cropped region only for scanned pages. */
async function buildCompareSide(side) {
  const base = side.restored && !side.sel ? await rebuildPayload(null, side) : await buildPayload(side, await getModel(side.page));
  const ctx = base.context || {};
  return {
    gesture: base.gesture, page: base.page, selectedText: base.selectedText, textReliable: base.textReliable,
    docTitle: side.doc && side.doc.title ? side.doc.title : base.docTitle, section: side.section || '',
    context: { heading: ctx.heading || '', before: (ctx.before || '').slice(-1200), after: (ctx.after || '').slice(0, 900), docStart: '' },
    // text pages: text only. Scanned / unreadable pages: just the marked region, never the whole page.
    images: base.textReliable ? [] : base.images.filter((i) => i.role === 'selection').slice(0, 1),
  };
}
function compareWhere(side) {
  const parts = [`${t('page')} ${num(side.page + 1)}`];
  const sec = side.section || '';
  if (side.heading && !sec.replace(/\s+/g, '').includes(side.heading.replace(/\s+/g, ''))) parts.push(side.heading);
  if (sec) parts.push(sec);
  const s = parts.join(' · ');
  return s.length > 70 ? s.slice(0, 69) + '…' : s;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t('cmpCopied')); }
  catch (_) {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (__) { /* ignore */ }
    ta.remove(); toast(t(ok ? 'cmpCopied' : 'notesCopyFailed'));
  }
}
const isNarrowPanel = () => window.innerWidth < 700;
const escHtml = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Back to the library / home screen. Saved work is written first; unsaved documents ask. */
async function goHome(skipConfirm = false) {
  if (state.doc && !state.doc.libId && !skipConfirm) {
    const r = await dialog({ title: t('newDocTitle'), html: `<p>${t(library.active ? 'closeUnsavedBody' : 'newDocBody')}</p>`, ok: t('clearConfirm'), danger: true });
    if (!r.ok) return false;
  }
  await library.flush();
  if (refpane) refpane.close();
  clearDocument();
  await library.refresh();
  return true;
}

// ---- arrange several photographs into one document
let arrangeItems = [];
async function arrangeImages(items) {
  arrangeItems = items;
  $('arrange').hidden = false;
  await renderArrange();
}
async function renderArrange() {
  const list = $('arrange-list');
  list.innerHTML = '';
  $('arrange-open').textContent = t('arrangeOpen', { n: num(arrangeItems.length) });
  $('arrange-open').disabled = !arrangeItems.length;
  for (const [k, it] of arrangeItems.entries()) {
    const li = document.createElement('li');
    li.className = 'arr-item';
    li.innerHTML = `<span class="arr-num">${num(k + 1)}</span><img class="arr-thumb" alt=""><span class="arr-name"></span>
      <span class="arr-btns"><button type="button" data-a="up" aria-label="Up">▲</button><button type="button" data-a="down" aria-label="Down">▼</button><button type="button" data-a="rot" aria-label="Rotate">⟳</button><button type="button" data-a="del" aria-label="Remove">✕</button></span>`;
    li.querySelector('.arr-name').textContent = it.file.name;
    li.dataset.k = String(k);
    list.appendChild(li);
    thumbnail(it.file, it.rotate).then((u) => { li.querySelector('.arr-thumb').src = u; }).catch(() => {});
  }
}
$('arrange-list').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]');
  if (!b) return;
  const k = +b.closest('li').dataset.k;
  const a = b.dataset.a;
  if (a === 'up' && k > 0) [arrangeItems[k - 1], arrangeItems[k]] = [arrangeItems[k], arrangeItems[k - 1]];
  if (a === 'down' && k < arrangeItems.length - 1) [arrangeItems[k + 1], arrangeItems[k]] = [arrangeItems[k], arrangeItems[k + 1]];
  if (a === 'rot') arrangeItems[k].rotate = (arrangeItems[k].rotate + 90) % 360;
  if (a === 'del') arrangeItems.splice(k, 1);
  renderArrange();
});
$('arrange-add').addEventListener('click', () => $('image-add').click());
$('image-add').addEventListener('change', (e) => { for (const f of e.target.files) arrangeItems.push({ file: f, rotate: 0 }); e.target.value = ''; renderArrange(); });
$('arrange-close').addEventListener('click', () => { $('arrange').hidden = true; arrangeItems = []; });
$('arrange-open').addEventListener('click', () => { $('arrange').hidden = true; const it = arrangeItems; arrangeItems = []; openImages(it); });

// ---- quiet status message (no sound, auto-hides)
function toast(msg, ms = 3200) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.hidden = true; }, Math.min(ms, 6000));
}

function clearDocument() {
  state.source = null;
  state.scanPages = null;           // scanned pages are temporary: gone with the document
  if (scanner) scanner.wipe();
  for (const r of state.requests.values()) r.abort();
  state.requests.clear();
  state.queued = null;
  input.cancelPending();
  if (nav) nav.reset();
  if (annotations) annotations.clear();
  viewer.close();
  $('loading-text').textContent = t('openingDoc');
  state.models.clear();
  state.selections = [];
  state.preview = null; if ($('sel-confirm')) $('sel-confirm').hidden = true;
  state.doc = null;
  if (compare) { compare.reset(); compare.render(); }
  if (chat) chat.onDocument(false);
  panel.clear();
  $('file-input').value = '';
  $('empty').hidden = false;
  $('loading-doc').hidden = true;
  updatePageIndicator();
  updateBusy();
  if (library) updateDocUI();
}

function getModel(index) {
  if (!state.models.has(index)) {
    const docId = viewer.docId;
    const p = (async () => {
      try {
        const model = await viewer.getTextModel(index);
        if (docId !== viewer.docId) return null;
        return model;
      } catch (_) { return null; }
    })();
    state.models.set(index, p);
  }
  return state.models.get(index);
}

// ------------------------------------------------------------------ gestures
input.addEventListener('gesture', (e) => handleGesture(e.detail).catch((err) => console.warn('gesture failed', err && err.message)));

/** Turn pen strokes into a passage (text, rectangles, heading). Shared by the AI Pen and Compare mode. */
async function makeSelection(page, strokes) {
  const p = viewer.pages[page];
  if (!p) return null;
  const W = p.wPts, H = p.hPts;
  const group = classifyGroup(strokes.map((s) => s.pts.map((q) => ({ x: q.nx * W, y: q.ny * H }))));
  if (group.gesture === 'none') { input.redrawPage(page); return null; }
  const model = await getModel(page);
  const sel = selectFromGesture(model, group, W, H);
  const reliable = !!(model && model.reliable);
  const text = reliable ? sel.text : '';
  const norm = (r) => ({ x0: r.x0 / W, y0: r.y0 / H, x1: r.x1 / W, y1: r.y1 / H });
  const regionN = norm(sel.region);
  const key = `${page}|${group.gesture}|${text || [regionN.x0, regionN.y0, regionN.x1, regionN.y1].map((v) => v.toFixed(2)).join(',')}`;
  const heading = model ? headingBefore(model, sel.lines.length ? sel.lines[0] : model.lines.length) : { article: '', chapter: '' };
  return {
    model,
    // how sure the recogniser is (only meaningful when the page has readable text) and the wider / narrower alternatives
    confidence: reliable ? sel.confidence : 1, options: reliable ? (sel.options || {}) : {}, doubts: sel.doubts || [],
    selection: {
      id: uid(), page, gesture: group.gesture, key,
      strokes: strokes.map((s) => ({ pts: s.pts })),
      rectsN: reliable ? sel.rects.map(norm) : [],
      regionN, text, reliable, current: true,
      heading: shortHeading(heading.article || heading.chapter || ''),
      lines: sel.lines, sel,
    },
  };
}

/** The same mark, re-pointed at a given set of complete lines (the "wider" / "narrower" correction). */
function selectionForLines(base, model, lineIdx) {
  const p = viewer.pages[base.page];
  const W = p.wPts, H = p.hPts;
  const sel = selectLines(model, lineIdx, base.gesture, W, H);
  const norm = (r) => ({ x0: r.x0 / W, y0: r.y0 / H, x1: r.x1 / W, y1: r.y1 / H });
  const regionN = norm(sel.region);
  const heading = headingBefore(model, sel.lines.length ? sel.lines[0] : model.lines.length);
  return { ...base, key: `${base.page}|${base.gesture}|${sel.text}`, rectsN: sel.rects.map(norm), regionN, text: sel.text, lines: sel.lines, sel, heading: shortHeading(heading.article || heading.chapter || '') };
}

// ------------------------------------------------------------------ v1.7: confirm an uncertain selection before anything is sent
function clearPreview(redraw = true) {
  const pv = state.preview;
  state.preview = null;
  const box = $('sel-confirm');
  if (box) box.hidden = true;
  if (pv && redraw) input.redrawPage(pv.selection.page);
}
function showPreview(made, mode) {
  clearPreview(false);
  const variants = { base: made.selection };
  if (made.options.expand) variants.wide = selectionForLines(made.selection, made.model, made.options.expand);
  if (made.options.shrink) variants.narrow = selectionForLines(made.selection, made.model, made.options.shrink);
  state.preview = { made, mode, variants, which: 'base', selection: { ...made.selection, preview: true, current: false } };
  renderPreview();
}
function renderPreview() {
  const pv = state.preview;
  if (!pv) return;
  const page = viewer.pages[pv.selection.page];
  let box = $('sel-confirm');
  if (!box) { box = document.createElement('div'); box.id = 'sel-confirm'; box.className = 'sel-confirm'; box.setAttribute('role', 'group'); }
  if (box.parentElement !== page.el) page.el.appendChild(box);
  const v = pv.variants;
  const btn = (k, label, cls = '') => `<button type="button" data-k="${k}" class="${cls}">${label}</button>`;
  box.innerHTML = `<span class="sel-q">${escHtml(t(pv.mode === 'compare' ? 'selConfirmCompare' : 'selConfirm'))}</span>
    ${btn('ok', escHtml(t(pv.mode === 'compare' ? 'selUse' : 'selAsk')), 'primary')}
    ${v.wide && pv.which !== 'wide' ? btn('wide', escHtml(t('selWider'))) : ''}
    ${v.narrow && pv.which !== 'narrow' ? btn('narrow', escHtml(t('selNarrower'))) : ''}
    ${pv.which !== 'base' ? btn('base', escHtml(t('selOriginal'))) : ''}
    ${btn('cancel', escHtml(t('cancel')))}`;
  const r = pv.selection.regionN;
  box.style.top = `calc(${Math.min(0.94, r.y1) * 100}% + 6px)`;
  box.hidden = false;
  box.onclick = (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    const k = b.dataset.k;
    if (k === 'cancel') { clearPreview(); return; }
    if (k === 'ok') { const made = { ...pv.made, selection: { ...pv.variants[pv.which], current: true } }; const mode = pv.mode; clearPreview(false); commitSelection(made, mode).catch((err) => console.warn('selection failed', err && err.message)); return; }
    pv.which = k;
    pv.selection = { ...pv.variants[k], preview: true, current: false };
    input.redrawPage(pv.selection.page);
    renderPreview();
  };
  input.redrawPage(pv.selection.page);
  requestAnimationFrame(() => viewer.ensureVisible(pv.selection.page, { ...r, y1: Math.min(1, r.y1 + 0.06) }));
}
/** Should this selection be shown for confirmation first? */
function needsConfirm(made, byTouch) {
  if (!made.selection.reliable) return false;                      // scanned page: the marked region itself is what is sent
  if (made.confidence < (penui ? penui.confirmBelow() : 0.6)) return true;
  // a finger mark while a stylus is in use may be the resting hand: never send that without asking
  return !!byTouch && input.penSeen && settings.finger === 'auto' && performance.now() - input.lastPenTime < 60000;
}

async function handleGesture({ page, strokes, mode, byTouch }) {
  if (state.locked || !state.doc) return;
  clearPreview();
  const made = await makeSelection(page, strokes);
  if (!made) return;
  if (needsConfirm(made, byTouch)) { showPreview(made, mode); return; }   // nothing is sent until the user confirms
  await commitSelection(made, mode);
}

async function commitSelection(made, mode) {
  if (state.locked || !state.doc) return;
  const page = made.selection.page;
  // v1.6 Compare mode: the passage becomes A or B; no AI request until both are chosen.
  if (mode === 'compare') { await compare.onSelection(made.selection); return; }
  const { model } = made;
  const { text, key, regionN } = made.selection;
  const group = { gesture: made.selection.gesture };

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

  const selection = made.selection;
  state.selections.forEach((s) => { s.current = false; });
  state.selections.push(selection);
  nav.addPenPassage(selection);
  library.markDirty();
  const pagesToRedraw = new Set(state.selections.map((s) => s.page));
  pagesToRedraw.forEach((i) => input.redrawPage(i));

  // Newer selection wins: cancel older first answers still streaming.
  for (const [id, r] of state.requests) {
    const c = panel.cards.get(id);
    if (c && c.sel.kind !== 'compare' && c.part === 'brief') { r.abort(); state.requests.delete(id); panel.fail(c, 'brief', 'cancelled'); }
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
    const crop = await viewer.renderRegion(page, selection.regionN);
    if (crop) images.push({ role: 'selection', data: crop });
    if (!selection.reliable) {
      const full = await viewer.renderRegion(page, { x0: 0, y0: 0, x1: 1, y1: 1 }, { maxSide: 1300, minWidth: 0, targetPtScale: 1.7, quality: 0.72 });
      if (full) images.push({ role: 'page', data: full });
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
  if (!card.payloadPromise) card.payloadPromise = rebuildPayload(card.id);
  let base;
  try { base = await card.payloadPromise; } catch (_) { card.payloadPromise = null; panel.fail(card, part, 'internal'); return; }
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
      card.saved = { brief: card.brief, detail: card.detail };
      library.markDirty(300);       // the answer was paid for: keep it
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
  library.markDirty();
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
// v2.2: the readable text of a saved document is kept (encrypted, this device) for suggestions and related documents
function storeDocText() {
  const d = state.doc;
  if (!d || !d.libId || !library.active || !indexer.complete) return;
  const text = indexer.idx.pages.map((p) => (p && p.paras ? p.paras.map((x) => x.text).join('\n') : '')).join('\n\n');
  if (text.trim()) library.storeText(d.libId, text, 'pdf');
}
indexer.addEventListener('complete', storeDocText);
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
  changed: () => library.markDirty(),
  actionSheet: (title, items, note) => actionSheet(title, items, note),
});

// ------------------------------------------------------------------ Compare mode (v1.6)
compare = new Compare({
  viewer, input, panel, askStream,
  buildSide: (side) => buildCompareSide(side),
  docRef: () => (state.doc ? { libId: state.doc.libId || null, title: state.doc.title || '' } : null),
  pageCount: () => viewer.pageCount,
  locked: () => state.locked,
  lockNow: () => lockNow(),
  sectionOf: (side) => { const p = viewer.pages[side.page]; return p ? nav.sectionLabel(side.page, side.regionN.y0 * p.hPts + 2) : ''; },
  where: (side) => compareWhere(side),
  pushBack: () => nav.pushBack(),
  expandPanel: () => { setPanelTab('answers'); expandPanelIfCollapsed(); },
  registerRequest: (id, r) => { state.requests.set(id, r); updateBusy(); },
  unregisterRequest: (id) => { state.requests.delete(id); updateBusy(); },
  changed: (d) => library.markDirty(d),
  toast: (m) => toast(m),
  uid: () => uid(),
  leave: () => { input.setMode('pen'); updateModeUI(true); },
});

// ------------------------------------------------------------------ toolbar
$('btn-upload').addEventListener('click', () => $('file-input').click());
$('empty-upload').addEventListener('click', () => $('file-input').click());
$('file-input').accept = ACCEPT;
$('file-input').addEventListener('change', (e) => { const f = e.target.files; openFiles(f); });
$('viewer').addEventListener('dragover', (e) => e.preventDefault());
$('viewer').addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files && e.dataTransfer.files.length) openFiles(e.dataTransfer.files); });

function updateModeUI(flash) {
  const pen = input.mode === 'pen';
  $('btn-pen').setAttribute('aria-pressed', String(pen));
  $('btn-note').setAttribute('aria-pressed', String(input.mode === 'note'));
  $('btn-scroll').setAttribute('aria-pressed', String(input.mode === 'scroll'));
  $('btn-compare').setAttribute('aria-pressed', String(input.mode === 'compare'));
  if (state.preview && state.preview.mode !== input.mode) clearPreview();
  if (penui) penui.sync();
  if (compare) { if (input.mode === 'compare' && state.doc) compare.enter(); else compare.onLeave(); }
  $('note-palette').hidden = input.mode !== 'note' || !state.doc;
  input.setMode(input.mode);
  const pill = $('mode-pill');
  pill.textContent = input.mode === 'compare' ? t('modeCompare') : input.mode === 'note' ? t('modeNote') : (pen ? (input.fingerDraw ? t('modePenFinger') : t('modePen')) : t('modeScroll'));
  $('empty-finger-hint').hidden = !input.fingerDraw;
  if (flash && state.doc) {
    pill.classList.add('show');
    clearTimeout(pill._t);
    pill._t = setTimeout(() => pill.classList.remove('show'), 1600);
  }
}
$('btn-pen').addEventListener('click', () => { input.setMode('pen'); updateModeUI(true); });
$('btn-note').addEventListener('click', () => { input.setMode('note'); updateModeUI(true); });
$('btn-scroll').addEventListener('click', () => { input.setMode('scroll'); input.cancelPending(); updateModeUI(true); });
$('btn-compare').addEventListener('click', () => { input.setMode('compare'); updateModeUI(true); });

// ------------------------------------------------------------------ Note Pen (handwritten annotations, no AI)
annotations = new Annotations();
input.annotationsProvider = (page) => annotations.forPage(page);
annotations.addEventListener('change', (e) => e.detail.pages.forEach((pg) => input.redrawPage(pg)));
input.addEventListener('annotation', (e) => annotations.add(e.detail.page, e.detail.pts, e.detail.style, e.detail.token));
// v1.7: a finger stroke that turned out to be the resting hand is taken back (palm rejection)
input.addEventListener('retract', (e) => annotations.retract(e.detail.token));
// the eraser works while it moves; one drag is one undo step
input.addEventListener('erasestart', () => annotations.beginBatch());
input.addEventListener('eraseend', () => annotations.endBatch());
input.addEventListener('erase', (e) => {
  const p = viewer.pages[e.detail.page];
  const aspect = p ? p.hPts / p.wPts : 1.414;
  if (e.detail.mode === 'precise') annotations.erasePartial(e.detail.page, e.detail.pts, aspect);
  else annotations.erase(e.detail.page, e.detail.pts, aspect);
});
const NP_SIZES = [0.0022, 0.0035, 0.006];
function updatePalette() {
  const st = input.noteStyle;
  document.querySelector('#np-color .np-dot').style.background = st.color;
  const sz = document.querySelector('#np-size .np-size');
  const k = Math.max(0, NP_SIZES.indexOf(st.width));
  sz.style.width = sz.style.height = (NP_SIZES.includes(st.width) ? [6, 10, 15][k] : Math.max(5, Math.min(16, Math.round(st.width * 2600)))) + 'px';
  sz.style.background = st.color;
  $('np-hl').setAttribute('aria-pressed', String(st.highlighter));
  $('np-eraser').setAttribute('aria-pressed', String(st.eraser));
  $('np-undo').disabled = !annotations.undoStack.length;
  $('np-redo').disabled = !annotations.redoStack.length;
}
annotations.addEventListener('change', updatePalette);
annotations.addEventListener('change', () => library.markDirty());
$('np-color').addEventListener('click', () => { $('np-swatches').hidden = !$('np-swatches').hidden; });
$('np-swatches').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-c]');
  if (!b) return;
  input.noteStyle = { ...input.noteStyle, color: b.dataset.c, eraser: false };
  $('np-swatches').hidden = true;
  updatePalette();
});
$('np-size').addEventListener('click', () => {
  const k = NP_SIZES.indexOf(input.noteStyle.width);
  input.noteStyle = { ...input.noteStyle, width: NP_SIZES[(k + 1) % NP_SIZES.length], eraser: false };
  updatePalette();
});
$('np-hl').addEventListener('click', () => {
  const hl = !input.noteStyle.highlighter;
  input.noteStyle = { ...input.noteStyle, highlighter: hl, eraser: false, color: hl && input.noteStyle.color === '#14284b' ? '#f9a825' : input.noteStyle.color };
  updatePalette();
});
$('np-eraser').addEventListener('click', () => { input.noteStyle = { ...input.noteStyle, eraser: !input.noteStyle.eraser }; updatePalette(); });
$('np-undo').addEventListener('click', () => annotations.undo());
$('np-redo').addEventListener('click', () => annotations.redo());
document.querySelectorAll('#np-swatches button').forEach((b) => { b.style.background = b.dataset.c; });
updatePalette();

// ------------------------------------------------------------------ v1.7 pen settings, floating toolbar, favourite pens
penui = new PenUI({
  input, annotations, store, toast: (m) => toast(m),
  setMode: (m) => { input.setMode(m); if (m === 'scroll') input.cancelPending(); updateModeUI(true); },
  undo: () => $('btn-undo').click(),
  hasDoc: () => !!state.doc,
  getFinger: () => settings.finger,
  setFinger: (v) => { settings.finger = v; store.set('finger3', v); applySettingsUI(); },
  updatePalette: () => updatePalette(),
});
$('btn-pen-settings').addEventListener('click', () => { $('settings').hidden = true; penui.open(); });
for (const id of ['np-color', 'np-size', 'np-hl', 'np-eraser']) $(id).addEventListener('click', () => { penui.rememberStyle(); penui.sync(); });
$('np-swatches').addEventListener('click', () => { penui.rememberStyle(); penui.sync(); });
updatePalette();

// ------------------------------------------------------------------ v1.8 "សួរ AI" conversation panel
function chatPassage(id, s, prefix = '') {
  const p = viewer.pages[s.page];
  const section = s.section !== undefined ? s.section : (p ? nav.sectionLabel(s.page, s.regionN.y0 * p.hPts + 2) : '');
  const pageL = `${t('page')} ${num(s.page + 1)}`;
  const where = [pageL, s.heading && !String(section).replace(/\s+/g, '').includes(String(s.heading).replace(/\s+/g, '')) ? s.heading : '', section].filter(Boolean).join(' · ');
  return { id, label: (prefix + where).slice(0, 200), short: prefix ? prefix.trim().replace(/[—-]\s*$/, '').trim() + ' · ' + pageL : pageL, text: (s.text || '').slice(0, 2800), page: s.page, rectN: s.regionN };
}
/** What "selected passage" means right now: the card the user chose, else the current comparison, else the current mark. */
function chatSelectionContext(cardId) {
  if (!state.doc) return null;
  const cmpItem = cardId ? compare.items.get(cardId) : (input.mode === 'compare' && compare.cur.a && compare.cur.b ? compare.cur : (compare.shown ? compare.items.get(compare.shown) : null));
  if (cmpItem && cmpItem.a && cmpItem.b) {
    return { title: t('cmpTitle'), passages: [chatPassage(1, cmpItem.a, 'A — '), chatPassage(2, cmpItem.b, 'B — ')], getImage: null };
  }
  const s = cardId ? state.selections.find((x) => x.id === cardId) : (state.selections.find((x) => x.current) || state.selections[state.selections.length - 1]);
  if (!s) return null;
  const pas = chatPassage(1, s);
  return {
    title: pas.label, passages: [pas],
    getImage: s.reliable && s.text ? null : async () => { try { return await viewer.renderRegion(s.page, s.regionN); } catch (_) { return null; } },
  };
}
/** Passages for a question about the whole document, found on the device with the local index. */
function chatRetrieve(query) {
  const out = [];
  const q = String(query || '').trim();
  let found = [];
  try { found = q ? indexer.search(q, { limit: 8 }) : []; } catch (_) { found = []; }
  if (found && !Array.isArray(found)) found = found.results || [];
  let paras = found.map((r) => r.para).filter(Boolean);
  if (paras.length < 3) {
    // nothing (or little) matched: the beginning of the document gives the AI at least the subject
    const first = [...indexer.idx.paras.values()].filter((p) => p.text && p.text.length > 40).slice(0, 6 - paras.length);
    paras = [...paras, ...first.filter((p) => !paras.includes(p))];
  }
  paras.slice(0, 8).forEach((p, i) => {
    const pg = viewer.pages[p.page];
    if (!pg) return;
    const W = pg.wPts, H = pg.hPts;
    const section = nav.sectionLabel(p.page, p.y0 + 2);
    const pageL = `${t('page')} ${num(p.page + 1)}`;
    out.push({ id: i + 1, label: [pageL, section].filter(Boolean).join(' · ').slice(0, 200), short: pageL, text: p.text.slice(0, 1100), page: p.page, rectN: { x0: Math.max(0, p.x0 / W), y0: Math.max(0, p.y0 / H), x1: Math.min(1, p.x1 / W), y1: Math.min(1, p.y1 / H) } });
  });
  const outline = nav.tocEntries().filter((e) => !e.leaf).slice(0, 60).map((e) => `${'  '.repeat(Math.max(0, Math.min(3, e.level - 1)))}${e.label} ${e.title} (${t('page')} ${e.page + 1})`.trim()).join('\n').slice(0, 2400);
  return { passages: out, outline };
}
chat = new Chat({
  askStream, postJson, store, notes: null, uid: () => uid(),
  toast: (m) => toast(m), dialog: (o) => dialog(o), actionSheet: (a, b, c) => actionSheet(a, b, c),
  locked: () => state.locked, lockNow: () => lockNow(),
  doc: () => (state.doc ? { title: state.doc.title || '', libId: state.doc.libId || null } : null),
  selectionContext: (cardId) => chatSelectionContext(cardId),
  retrieve: (q) => chatRetrieve(q),
  consent: () => !!nav.consent.chat,
  giveConsent: () => { nav.consent.chat = true; library.markDirty(); },
  goToRef: (r) => {
    if (!viewer.pages[r.page]) return;
    nav.pushBack();
    const prev = input.searchHighlight;
    input.searchHighlight = { page: r.page, rectsN: [r.rectN] };
    if (prev && prev.page !== r.page) input.redrawPage(prev.page);
    if (window.innerWidth < 700 && settings.layout === 'panel') setLayout('split');
    requestAnimationFrame(() => { viewer.scrollToRect(r.page, r.rectN, 0.25); input.redrawPage(r.page); });
  },
  registerRequest: (id, r) => { if (r) state.requests.set(id, r); updateBusy(); },
  unregisterRequest: (id) => { state.requests.delete(id); updateBusy(); },
  changed: (kind) => (kind === 'general' ? library.markChatsDirty() : library.markDirty(300)),
  pen: () => input.pen, finger: () => settings.finger,
  show: () => { setPanelTab('chat'); if (settings.layout === 'doc') setLayout('split'); expandPanelIfCollapsed(); },
});

// ------------------------------------------------------------------ Meeting notes + panel layout
notes = new Notes({ dialog, toast });
chat.notes = notes;
library = new Library({
  dialog, toast, actionSheet, busy,
  quietOk: () => !(recorder && recorder.recording) && $('dialog').hidden && $('loading-doc').hidden,   // v3.2: automatic backup waits
  extractText: (doc, file) => extractText(doc, file, () => false),   // v3.0: library.ensureText (second devices)
  online: () => navigator.onLine && !state.offline,
  verifyPassword: async (pw) => { try { await postJson('api/verify-password.php', { password: pw }); return true; } catch (_) { return false; } },
  currentDoc: () => state.doc,
  // v3.1 transcript search: drafts / minutes / meeting records and recording notes appear under the document results
  extraSearch: (q) => [...(writer && writer.loaded ? searchDrafts(writer.w.drafts, q).map((x) => ({ ...x, k: 'd' })) : (writer && library && library.active && !writer._loading ? ((writer._loading = writer.load().finally(() => { writer._loading = null; if (writer.loaded) library.render(); })), []) : [])), ...(recorder && recorder.loaded ? recorder.search(q).map((x) => ({ ...x, k: 'r' })) : (recorder && library && library.active && !recorder._loading ? ((recorder._loading = recorder.load().finally(() => { recorder._loading = null; if (recorder.loaded) library.render(); })), []) : []))],
  openExtra: (key, q) => {
    const i = key.indexOf(':'), k = key.slice(0, i), id = key.slice(i + 1);
    if (k === 'd' && writer) writer.open({ draft: id });
    else if (k === 'r' && recorder) { const hit = recorder.search(q).find((x) => x.id === id); recorder.play(id, hit ? hit.ms : 0); }
  },
  collectState, openStored, saveCurrent,
  showDoc: () => { /* already open */ },
  goHome: (skip) => goHome(skip),
  relock: () => lockNow(),
  chatsGet: () => (chat ? chat.serializeGeneral() : []),
  chatsSet: (list) => (chat ? chat.loadGeneral(list) : false),
  calGet: () => (calendar ? calendar.snapshot() : null),
  calSet: (data, failed) => { if (calendar) calendar.load(data, failed); },
  notesGet: () => notes.cleanHtml,
  notesSet: (html) => notes.setHtml(html),
  onChange: () => { notes.setVaultMode(library.active); updateDocUI(); },
  readSchedule: () => setTimeout(() => schedule.read(), 200),
  readTexts: () => { textFailed.clear(); scheduleTextQueue(300); },   // «Read the text again» in Details
  // v2.1 sync
  saved: () => { if (syncui) syncui.soon(); },
  onUnlocked: () => { if (syncui) syncui.onUnlock(); if (work) work.load(); },
  fileDoc: (id) => work.fileDoc(id),
  followUp: (id) => work.addFollowUp(id),
  suggestTasks: (id) => work.suggestTasks(id),
  redact: async (id) => { await openLinkedDoc(id, 0); for (let i = 0; i < 100 && !viewer.pages.length; i++) await new Promise((r) => setTimeout(r, 100)); redactor.start(); },
  editCopy: (id) => { knowledge.close(); calendar.close(); work.close(); setNav('work'); writer.fromDocument(id); },
  projects: () => (work ? work.projects : []),
  onLocked: () => { if (syncui) syncui.onLock(); },
  download: (id) => syncui.download(id),
  release: (id) => syncui.release(id),
  syncEnabled: () => !!(syncui && syncui.engine && syncui.engine.enabled),
  // v3.4.1 folder explorer
  uploadTo: (path) => { $('lx-files').dataset.folder = path || ''; $('lx-files').click(); },
  importTo: (path) => chooseImport(path || ''),
  askFolder: (path) => { if (state.locked) return; calendar.close(); work.close(); if (writer) writer.close(); if (news) news.close(); setNav('know'); knowledge.open({ folder: path || '' }); },
  inCloud: (id) => !!(syncui && syncui.engine && syncui.engine.idx && syncui.engine.idx['doc:' + id]),
});
notes.onChange = () => library.markNotesDirty();

// ------------------------------------------------------------------ v2.0 calendar
calendar = new Calendar({
  library, dialog, toast, actionSheet,
  prep: (id) => work.showPrep(id),
  openDoc: (id, page) => openLinkedDoc(id, page),
  scanSchedule: () => startScheduleFlow('scan'),
  taskReminders: (fired, from, now) => (work && work.w ? dueTaskReminders(work.w.tasks, fired, from, now, (d, hm) => zonedEpoch(d, hm)) : []),
  showEventFromAlert: (id, date) => { if (state.doc) return toast(t('calSeeHome')); if (String(id).startsWith('task:')) { const k = work.w.tasks.find((x) => x.id === id.slice(5)); calendar.close(); work.open({ tab: 'tasks' }); setNav('work'); if (k) work.editTask(k); return; } calendar.open({ date, eventId: id }); setNav('calendar'); },
  onChange: () => renderHomeSched(),
  // v3.4.1 meeting folders: open in the library explorer; add notes or minutes into the folder
  openFolder: (path) => { if (writer) writer.close(); if (news) news.close(); work.close(); knowledge.close(); setNav('docs'); setTimeout(() => library.openFolder(path), 60); },
  uploadTo: (path) => library.c.uploadTo(path),
});
calendar.start();

// ------------------------------------------------------------------ v2.3 Knowledge Centre
knowledge = new Knowledge({
  library, postJson, dialog, toast, setNav,
  openDoc: (id, page) => openLinkedDoc(id, page),
  withAiDocs, aiPerm, ready: () => (work.loaded ? null : work.load()),
  projectName: (id) => { const p = work.loaded && work.project(id); return p ? p.name : ''; },
  projectScope: (id) => { const p = work.loaded && work.project(id); return p ? { ids: p.docs, name: p.name, pid: p.id } : null; },
  online: () => navigator.onLine && !state.offline,
  errText: (code) => { const k = 'err_' + (code || 'api_error'); const m = t(k); return m === k ? t('err_api_error') : m; },
});

// ------------------------------------------------------------------ v3.4 Global Intelligence Centre (ព័ត៌មានប្រចាំថ្ងៃ)
news = new NewsCentre({
  library, postJson, dialog, toast, actionSheet, setNav,
  importFiles: (files) => startImport(files, false),
  saved: () => { if (syncui) syncui.soon(); },
  online: () => navigator.onLine && !state.offline,
  onHome: () => { if (!state.doc && !state.locked) news.renderHome($('home-news')); },
  errText: (code) => { const k = 'err_' + (code || 'api_error'); const m = t(k); return m === k ? t('err_api_error') : m; },
});
$('home-news').addEventListener('click', (e) => {
  const b = e.target.closest('[data-news-open], [data-news-story]'); if (!b || state.locked) return;
  const id = b.dataset.newsStory;
  calendar.close(); knowledge.close(); work.close(); if (writer) writer.close();
  setNav('news');
  news.open().then(() => { if (id) { news.open1.add(id); news.render(); news._scrollTo(id); } });
});

// ------------------------------------------------------------------ v2.4 multi-document reading
// Tabs: the saved documents opened since the app was unlocked (at most 6). Tapping one switches to it (the current
// document is saved first, as with any switch). «Side by side» shows another saved document read-only next to it.
const sessionTabs = [];
let refpane = null;
function renderTabs() {
  if (redactor) redactor.check();
  const el = $('doc-tabs'); if (!el) return;
  const cur = state.doc && state.doc.libId;
  if (cur && !sessionTabs.includes(cur)) { sessionTabs.push(cur); if (sessionTabs.length > 6) sessionTabs.shift(); }
  const metas = sessionTabs.map((id) => library.all.find((d) => d.id === id)).filter((d) => d && !d.binnedAt);
  const show = !!cur && library.active && !state.locked && library.all.filter((d) => !d.binnedAt).length > 1;
  el.hidden = !show;
  $('app').classList.toggle('has-tabs', show);
  if (!show) { el.textContent = ''; return; }
  const ref = refpane && refpane.isOpen ? refpane.docId : null;
  el.innerHTML = metas.map((d) => `<button type="button" class="doc-tab${d.id === cur ? ' on' : ''}${d.id === ref ? ' beside' : ''}" data-tab="${escHtml(d.id)}"${d.id === cur ? ' aria-current="page"' : ''}>${d.id === ref ? '⧉ ' : ''}${escHtml(d.title || d.name || '?')}</button>`).join('')
    + `<button type="button" class="doc-tab doc-tab-side" id="tab-side" aria-pressed="${ref ? 'true' : 'false'}">⧉ ${escHtml(t(ref ? 'refClose' : 'refOpen'))}</button>`;
}
refpane = new RefPane({
  workspace: $('workspace'), before: $('panel'), library, toast,
  onChange: () => renderTabs(),
  // one question about both open documents: the Knowledge Centre limited to the two
  askBoth: (refId) => { const cur = state.doc && state.doc.libId; if (!cur) return; goHome(true).then((ok) => { if (!ok) return; setNav('know'); knowledge.open({ only: { ids: [cur, refId], name: t('refBothName') }, mode: 'analyse' }); }); },
});
$('doc-tabs').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b || state.locked) return;
  if (b.dataset.tab) {
    if (state.doc && state.doc.libId === b.dataset.tab) return;
    if (refpane.isOpen && refpane.docId === b.dataset.tab) refpane.close();      // it becomes the main document
    await library.open(b.dataset.tab);
    return;
  }
  if (b.id === 'tab-side') {
    if (refpane.isOpen) { refpane.close(); return; }
    const cur = state.doc && state.doc.libId;
    const recent = [...library.docs].filter((d) => d.id !== cur && !d.remote).sort((x, y) => Math.max(y.openedAt || 0, y.lastOpenedAt || 0, y.updatedAt || 0) - Math.max(x.openedAt || 0, x.lastOpenedAt || 0, x.updatedAt || 0)).slice(0, 12);
    if (!recent.length) { toast(t('refNone')); return; }
    const id = await actionSheet(t('refPick'), recent.map((d) => [d.id, d.title || d.name || '?']), t('refPickNote'));
    if (id) await refpane.open(id);
  }
});

// ------------------------------------------------------------------ v2.4 project workspaces and tasks
work = new Work({
  library, dialog, toast, actionSheet, busy, postJson, withAiDocs, aiPerm,
  errText: (code) => { const k = 'err_' + (code || 'api_error'); const m = t(k); return m === k ? t('err_api_error') : m; },
  // an AI briefing for a meeting: the Knowledge Centre limited to the documents gathered for it
  askDocs: (ids, name, question) => { work.close(); if (calendar.isOpen) calendar.close(); setNav('know'); knowledge.open({ only: { ids, name }, mode: 'summary', question }); },
  openDoc: (id) => openLinkedDoc(id, 0),
  saved: () => { if (syncui) syncui.soon(); },
  events: () => (calendar ? calendar.events : []),
  openEvent: (id, date) => { work.close(); calendar.open({ date, eventId: id }); setNav('calendar'); },
  // questions about one project: the Knowledge Centre limited to the project's documents
  askProject: (p, mode) => { work.close(); setNav('know'); knowledge.open({ only: { ids: p.docs, name: p.name, pid: p.id }, mode }); },
  openWriter: () => { work.close(); writer.open(); },
});

// ------------------------------------------------------------------ v2.6 secure redaction (a new picture-only PDF; the original is untouched)
redactor = new Redactor({ viewer, dialog, actionSheet, toast, busy, importFiles: (files) => startImport(files, false), title: () => (state.doc ? state.doc.title : ''), key: () => (state.doc ? state.doc.docId : null) });

// ------------------------------------------------------------------ v2.6 official writing, v2.7 minutes from a record
recorder = new MeetingRecorder({ library, dialog, toast, actionSheet, activity: () => { state.lastActivity = Date.now(); } });
writer = new Writer({
  // v3.1 deadlines from minutes → calendar (never replaces an existing entry; same title and date → skipped)
  addDeadline: ({ title, date, quote, info }) => {
    if (!calendar || !calendar.loaded) return false;
    if (calendar.events.some((e) => e.date === date && e.title === title)) return false;
    return !!calendar.upsert({ title, date, category: 'deadline', reminders: [1440], ai: true, uncertain: ['date'], source: { quote }, notes: info || '' }, 'h_created');
  },
  recorder, recorderOn: () => !!(state.session && state.session.recording),
  library, dialog, toast, actionSheet, busy, postJson, withAiDocs, aiPerm,
  errText: (code) => { const k = 'err_' + (code || 'api_error'); const m = t(k); return m === k ? t('err_api_error') : m; },
  saved: () => { if (syncui) syncui.soon(); },
  back: () => { setNav('work'); work.open(); },
  importFiles: (files) => startImport(files, false),
  addTask: (k) => work.saveTask({ id: 'm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...k }),
});

// ------------------------------------------------------------------ v2.0 schedule reading
const schedule = new ScheduleReader({
  viewer, getModel, postJson, calendar, library, dialog, toast, state,
  ensureSaved: () => ensureDocSaved(),
  errText: (code) => { const k = 'err_' + (code || 'api_error'); const m = t(k); return m === k ? t('err_api_error') : m; },
  goToPage: (i) => viewer.goToPage(Math.min(i, Math.max(0, viewer.pages.length - 1))),
  openCalendar: async (date) => { if (state.doc && !(await goHome(true))) return; calendar.open(date ? { date, view: 'month' } : {}); setNav('calendar'); },
});
// v2.0: hosting facts for planning cross-device sync (configuration only, no secrets)
$('btn-hosting')?.addEventListener('click', async () => {
  let h;
  try { h = await getJson('api/hosting-check.php'); } catch (e) { toast(t('err_' + (e.code || 'net')) || t('err_api_error')); return; }
  const yes = (v) => (v ? '✓' : '✗'), mb = (b) => (b == null ? '?' : b < 0 ? '∞' : (b / 1048576 >= 1024 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB'));
  const rows = [
    ['PHP', h.php], ['HTTPS', yes(h.https)], ['MySQL (pdo_mysql / mysqli)', `${yes(h.extensions.pdo_mysql)} / ${yes(h.extensions.mysqli)}`],
    ['sodium · openssl · gmp', `${yes(h.extensions.sodium)} · ${yes(h.extensions.openssl)} · ${yes(h.extensions.gmp)}`], ['Argon2id', yes(h.argon2id)],
    ['upload_max_filesize / post_max_size', `${mb(h.limits.upload_max_filesize)} / ${mb(h.limits.post_max_size)}`], ['memory_limit', mb(h.limits.memory_limit)],
    ['max_execution_time', h.limits.max_execution_time + ' s'], [t('hostingDisk'), `${mb(h.disk.free_bytes)} / ${mb(h.disk.total_bytes)}`],
    [t('hostingStorage'), `${yes(h.storage.writable)} · ${h.storage.outside_public_folder ? t('hostingOutside') : t('hostingInside')}`],
    ...(h.sqlite ? [['SQLite (pdo_sqlite · version · WAL · write/read)', `${yes(h.sqlite.pdo_sqlite)} · ${h.sqlite.version || '?'} · ${yes(h.sqlite.wal)} · ${yes(h.sqlite.write_read)}`]] : []),
    ...(h.opcache ? [['PHP JIT', h.opcache.jit ? '⚠ ' + t('hostingJitOn') : '✓ ' + t('hostingJitOff')]] : []),
    ...(h.app_files ? [[t('hostingFiles'), `${h.app_files.count == null ? '?' : h.app_files.count + (h.app_files.capped ? '+' : '')} · ${mb(h.app_files.bytes)}`]] : []),
    ...(h.ready ? [[t('hostingReady'), Object.values(h.ready).every(Boolean) ? '✓ ' + t('hostingReadyYes') : '✗ ' + Object.entries(h.ready).filter(([, v]) => !v).map(([k]) => k).join(', ')]] : []),
  ];
  await dialog({ title: t('hostingCheck'), html: `<table class="host-t">${rows.map(([k, v]) => `<tr><th>${escHtml(k)}</th><td>${escHtml(String(v))}</td></tr>`).join('')}</table><p class="muted">${escHtml(t('hostingNote'))} ${escHtml(h.not_visible_from_php.join(', '))}.</p>`, cancel: null });
});

// ------------------------------------------------------------------ v3.5 Claude connector (device side; see claudebridge.js)
const claude = new ClaudeBridge({
  postJson, dialog, toast, library, calendar, work, writer,
  ready: () => state.locked === false && library.active,
  version: () => (state.session && state.session.version) || '',
  syncState: () => { const e = syncui && syncui.engine; return e ? { on: !!e.enabled, state: e.state || 'off', last_sync: e.conf && e.conf.lastSync ? new Date(e.conf.lastSync).toISOString() : null } : { on: false }; },
  prefs: {
    get: () => ({ language: settings.lang, text_size: settings.size, theme: settings.theme }),
    set: (k, v) => { const key = { language: 'lang', text_size: 'size', theme: 'theme' }[k]; if (!key) return; settings[key] = v; store.set(key, v); applySettingsUI(); },
  },
});
claude.start();

// ------------------------------------------------------------------ v4.0 Chandy AI Anywhere (compact assistant window)
if (ASSISTANT) {
  assistant = new Assistant({
    askStream, store, toast, dialog, actionSheet, library, knowledge, work, notes, aiPerm, withAiDocs, loadOcr, uid,
    locked: () => state.locked !== false, lockNow: () => lockNow(),
    online: () => navigator.onLine && !state.offline,
    errText: (code) => { const k = 'err_' + (code || 'api_error'); const m = t(k); return m === k ? t('err_api_error') : m; },
    syncSoon: () => { if (syncui) syncui.soon(); },
  });
}

// ------------------------------------------------------------------ v2.1 sync between devices
syncui = new SyncUI({
  library, dialog, toast, actionSheet, busy,
  verifyPassword: async (pw) => { try { await postJson('api/verify-password.php', { password: pw }); return true; } catch (_) { return false; } },
  online: () => navigator.onLine,
  // never change what the user is looking at or typing: the open document, notes being typed, a calendar form
  isBusy: (k) => {
    const id = state.doc && state.doc.libId;
    if (id && (k === 'doc:' + id || k === 'state:' + id)) return true;
    const ae = document.activeElement;
    if (k === 'kv:notes') return !!library.notesDirty || !!(ae && ae.id === 'notes-editor');
    if (k === 'kv:chats') return !!library.chatsDirty || state.requests.size > 0;
    if (k === 'kv:calendar') return !!library.calDirty || !!document.querySelector('#cal-form, #cal-defrem');
    if (k === 'kv:work') return !!(work && work.busy);
    if (k === 'kv:write') return !!(writer && writer.busy);
    if (k === 'kv:news') return !!document.getElementById('nw-note-t');
    if (k === 'kv:folders') return !!(document.getElementById('dialog') && !document.getElementById('dialog').hidden && document.querySelector('#dialog-body .lx-pick, #dialog-body .lx-swatches'));
    return false;
  },
  applied: (k, v) => {
    if (!v) return;
    if (k === 'kv:notes') notes.setHtml(v.html || '');
    else if (k === 'kv:chats' && chat) chat.replaceGeneral(Array.isArray(v.list) ? v.list : []);
    else if (k === 'kv:calendar' && calendar) calendar.load(v);
    else if (k === 'kv:work' && work) work.setData(v);
    else if (k === 'kv:write' && writer) writer.setData(v);
    else if (k === 'kv:news' && news) news.setData(v);
    else if (k === 'kv:folders') library.setFolders(v);
  },
});

/** v3.1 Windows / ChromeOS companion: "Open with ChandyDocument" (manifest file_handlers) and the app-icon shortcuts
 *  (manifest shortcuts, "?go=…"). launch_handler is focus-existing, so an open window is focused and handed the files —
 *  never reloaded under the user. Files wait until after sign-in, like shared files. */
const LAUNCH_GO = new Set(['home', 'news', 'docs', 'know', 'work', 'calendar', 'scan', 'chat', 'notes']);
const pendingLaunch = { files: [], go: '' };
function takeLaunchParams(p) {
  return Promise.all([...((p && p.files) || [])].map((h) => (h && typeof h.getFile === 'function' ? h.getFile() : h)).map((x) => Promise.resolve(x).catch(() => null))).then((files) => {
    pendingLaunch.files.push(...files.filter((f) => f && typeof f.size === 'number'));
    try { const g = new URL(p.targetURL, location.href).searchParams.get('go'); if (g && LAUNCH_GO.has(g)) pendingLaunch.go = g; } catch (_) { /* ignore */ }
    if (!state.locked) return takeLaunch();
  });
}
async function takeLaunch() {
  const m = location.search.match(/[?&]go=([a-z]+)/);
  if (m) { if (LAUNCH_GO.has(m[1])) pendingLaunch.go = m[1]; try { history.replaceState(null, '', location.pathname); } catch (_) { /* ignore */ } }
  if (state.locked) return;
  const files = pendingLaunch.files.splice(0), go = pendingLaunch.go;
  pendingLaunch.go = '';
  if (files.length) { await openFiles(files.slice(0, 10)); return; }
  if (go) { const b = document.querySelector(`#appnav [data-nav="${go}"]`); if (b) b.click(); }
}
if ('launchQueue' in window) { try { window.launchQueue.setConsumer((p) => { takeLaunchParams(p); }); } catch (_) { /* ignore */ } }

/** v2.0: files shared from another app (Android "Share" → ChandyDocument) are opened after sign-in. */
async function takeSharedFiles() {
  // v4.0: the Android app hands shared documents over as /__native/shared/<token> (served by the app, never the server)
  const nat = /[?&]nativeShared=([A-Za-z0-9_,-]{16,800})/.exec(location.search);
  if (!nat && (!/[?&]shared=1/.test(location.search) || !('caches' in window))) return;
  try { history.replaceState(null, '', location.pathname); } catch (_) { /* ignore */ }
  let files = [];
  if (nat) {
    for (const tok of nat[1].split(',').slice(0, 10)) {
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(tok)) continue;
      try { const r = await fetch('__native/shared/' + tok, { cache: 'no-store' }); if (r.ok) files.push(new File([await r.blob()], decodeURIComponent(r.headers.get('X-Name') || 'document'), { type: r.headers.get('Content-Type') || '' })); } catch (_) { /* not available */ }
    }
  } else try {
    const inbox = await caches.open('mas-share-inbox');
    for (const req of await inbox.keys()) {
      const res = await inbox.match(req);
      if (res) files.push(new File([await res.blob()], decodeURIComponent(res.headers.get('X-Name') || 'document'), { type: res.headers.get('Content-Type') || '' }));
      await inbox.delete(req);
    }
    await caches.delete('mas-share-inbox');
  } catch (_) { files = []; }
  if (!files.length) return;
  await openFiles(files);
  if (!state.doc) return;
  const r = await dialog({ title: t('schedScan'), html: `<p>${escHtml(t('sharedAsk'))}</p>`, ok: t('schedRead'), cancel: t('sharedOnlyOpen') });
  if (r.ok) schedule.read();
}

/** The open document must be in the encrypted library before meetings can link to it. Returns its id. */
async function ensureDocSaved() {
  if (!state.doc) return null;
  if (!library.active && !(await library.enable())) return null;
  if (!state.doc.libId) await saveCurrent();
  await library.flush();
  return (state.doc && state.doc.libId) || null;
}
let pendingSchedule = 0;   // set when the user chose "scan a schedule": the next document that opens is read
/** "ស្កេនកាលវិភាគ": choose how the document arrives — camera, file, or one already saved. */
async function startScheduleFlow() {
  if (state.locked) return;
  const items = [['scan', t('schedFromCamera')], ['file', t('schedFromFile')]];
  if (library.active && library.docs.length) items.push(['saved', t('schedFromSaved')]);
  if (state.doc) items.unshift(['current', t('schedFromCurrent')]);
  const k = await actionSheet(t('schedScan'), items, t('schedHelp'));
  if (k === 'current') return schedule.read();
  if (k === 'scan') { pendingSchedule = Date.now(); calendar.close(); openScanner(); }
  else if (k === 'file') { pendingSchedule = Date.now(); calendar.close(); $('file-input').click(); }
  else if (k === 'saved') {
    const docs = library.docs.slice(0, 12);
    const id = await actionSheet(t('schedFromSaved'), docs.map((d) => [d.id, d.title || d.name]));
    if (id) { calendar.close(); if (await library.open(id)) setTimeout(() => schedule.read(), 200); }
  }
}
$('home-sched-scan').addEventListener('click', () => startScheduleFlow());
$('btn-sched').addEventListener('click', () => (schedule.pendingReview ? schedule.reopen() : schedule.read()));

/** Home screen: today's schedule and upcoming meetings (only with the encrypted library on). */
function renderHomeSched() {
  const box = $('home-sched');
  if (!box) return;
  box.hidden = !library.active;
  if (library.active) calendar.renderHome($('home-today'), $('home-later'));
  if (news && !state.locked) news.renderHome($('home-news'));
}
document.querySelectorAll('.hs-more').forEach((b) => b.addEventListener('click', () => { calendar.open({ view: b.dataset.cal, date: undefined }); setNav('calendar'); }));
setInterval(() => { if (!state.doc && !state.locked) renderHomeSched(); }, 60000);   // "now" marker and today's list stay current

/** Open the document an event links to, at its page. */
async function openLinkedDoc(id, page) {
  if (!library.active) return;
  const cur = state.doc;
  if (!(cur && cur.libId === id)) {
    const ok = await library.open(id);
    if (!ok) return;
  }
  if (Number.isInteger(page) && page >= 0) {
    for (let i = 0; i < 100 && !viewer.pages.length; i++) await new Promise((r) => setTimeout(r, 100));
    // the saved reading position is put back on the next frame (restoreState): go to the page after it
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (viewer.pages.length) viewer.goToPage(Math.min(page, viewer.pages.length - 1));
  }
}

// ------------------------------------------------------------------ v2.0 main navigation
function setNav(k) { document.querySelectorAll('#appnav [data-nav]').forEach((b) => { if (b.dataset.nav === k) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }); }
// The bottom bar on phones grows when a Khmer label wraps (small screens, larger text): the content keeps
// exactly that much room below it, so nothing ends up behind the bar.
if (typeof ResizeObserver === 'function') {
  new ResizeObserver(() => { const h = $('appnav').offsetHeight; if (h) document.documentElement.style.setProperty('--appnav-h', h + 'px'); }).observe($('appnav'));
}
$('appnav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-nav]');
  if (!b || state.locked) return;
  const k = b.dataset.nav;
  if (k === 'settings') { $('btn-settings').click(); return; }
  if (k === 'scan') { openScanner(); return; }
  if (writer) writer.close();
  if (k !== 'news' && news) news.close();
  if (k === 'news') { knowledge.close(); work.close(); calendar.close(); setNav('news'); news.open(); return; }
  if (k === 'calendar') { knowledge.close(); work.close(); calendar.open(); setNav('calendar'); return; }
  calendar.close();
  if (k === 'work') { if (!library.active) { toast(t('wNeedLib'), 6000); return; } knowledge.close(); setNav('work'); work.open(); return; }
  work.close();
  if (k === 'know') { if (!library.active) { toast(t('kNeedLib'), 6000); return; } setNav('know'); knowledge.open(); return; }
  knowledge.close();
  setNav(k);
  if (k === 'home') { setPanelTab('answers'); $('empty').scrollTo?.({ top: 0 }); $('viewer').scrollTop = 0; }
  else if (k === 'docs') $('home-lib').click();
  else if (k === 'chat') $('home-chat').click();
  else if (k === 'notes') $('home-notes').click();
});
notes.onSaveRequest = () => library.enable();
viewer.addEventListener('pagechange', () => library.markDirty(3000, true));
viewer.addEventListener('scalechange', () => library.markDirty(3000, true));

// ------------------------------------------------------------------ Document scanner (v1.4)
scanner = new Scanner({
  dialog, toast,
  async onOpen(pages) {
    const extending = state.doc && state.doc.scan;
    if (extending && (state.selections.length || annotations.count)) {
      const r = await dialog({ title: t('scanAddTitle'), html: `<p>${t('scanAddBody')}</p>`, ok: t('scanAddOk') });
      if (!r.ok) return;
    }
    const items = pages.map((p, i) => ({ file: new File([p.outBlob], `scan-${i + 1}.jpg`, { type: 'image/jpeg' }), rotate: 0 }));
    const prev = extending ? { libId: state.doc.libId, title: state.doc.title } : null;
    const d = new Date();
    const name = t('scanDocName', { n: num(pages.length) }) + ` ${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
    await openImages(items, { maxSide: 2600, name, scanPages: pages, libId: prev ? prev.libId : null });
    if (state.doc && prev && prev.libId) state.doc.title = prev.title;
  },
});
function openScanner() {
  if (state.locked) return;
  input.cancelPending();
  scanner.open(state.doc && state.doc.scan ? state.scanPages : null);
}
$('btn-scan').addEventListener('click', openScanner);
$('empty-scan').addEventListener('click', openScanner);
let chatAutoFull = false;
function setPanelTab(tab) {
  settings.panelTab = tab;
  store.set('panelTab', tab);
  $('tab-answers').setAttribute('aria-selected', String(tab === 'answers'));
  $('tab-notes').setAttribute('aria-selected', String(tab === 'notes'));
  $('tab-chat').setAttribute('aria-selected', String(tab === 'chat'));
  $('cards').hidden = tab !== 'answers';
  $('notes').hidden = tab !== 'notes';
  $('chat').hidden = tab !== 'chat';
  $('offline-bar').classList.toggle('in-notes', tab === 'notes');
  // on the home screen the answers tab has nothing to show; notes and "សួរ AI" work without a document
  $('workspace').classList.toggle('home-min', !state.doc && tab === 'answers');
  // phones: a conversation needs the whole screen (the half-height sheet is too small to read and write in);
  // leaving the tab gives the document back
  if (window.innerWidth < 700 || window.innerHeight < 520) {   // phones, also in landscape (short screens)
    if (tab === 'chat' && settings.layout !== 'panel') { chatAutoFull = true; setLayout('panel'); store.set('layout', 'split'); }
    else if (tab !== 'chat' && chatAutoFull) { chatAutoFull = false; if (settings.layout === 'panel') setLayout('split'); }
  }
  if (typeof input !== 'undefined' && input) applyPanelWidth();
  if (tab === 'chat' && chat) { chat.render(); requestAnimationFrame(() => chat.pad.resize()); }
  if (settings.collapsed) { settings.collapsed = false; store.set('collapsed', false); applySettingsUI(); }
}
/** layout: 'split' (document + panel) | 'doc' (full-screen document) | 'panel' (full-screen panel). */
function setLayout(layout) {
  settings.layout = layout;
  store.set('layout', layout);
  settings.collapsed = layout === 'doc';
  store.set('collapsed', settings.collapsed);
  $('workspace').classList.toggle('layout-panel', layout === 'panel');
  $('panel-expand').setAttribute('aria-pressed', String(layout === 'panel'));
  applySettingsUI();
}
$('tab-answers').addEventListener('click', () => { setPanelTab('answers'); if (settings.layout === 'doc') setLayout('split'); });
$('tab-notes').addEventListener('click', () => { setPanelTab('notes'); if (settings.layout === 'doc') setLayout('split'); });
$('home-chat').addEventListener('click', () => chat.show());
// v1.9 home shortcuts
$('home-notes')?.addEventListener('click', () => { setPanelTab('notes'); if (settings.layout === 'doc') setLayout('split'); expandPanelIfCollapsed(); });
$('home-lib')?.addEventListener('click', () => {
  const lib = $('lib');
  const target = !lib.hidden ? lib : ($('lib-consent').hidden ? $('lib-warn') : $('lib-consent'));
  if (target && !target.hidden) target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  if (!lib.hidden && !$('lib-search').hidden) setTimeout(() => $('lib-search').focus({ preventScroll: true }), 350);
});
$('tab-chat').addEventListener('click', () => { setPanelTab('chat'); if (settings.layout === 'doc') setLayout('split'); });
$('panel-expand').addEventListener('click', () => { chatAutoFull = false; setLayout(settings.layout === 'panel' ? 'split' : 'panel'); });
setPanelTab((window.innerWidth < 700 || window.innerHeight < 520) && store.get('panelTab', 'answers') === 'chat' ? 'answers' : store.get('panelTab', 'answers'));   // a phone never starts inside the full-screen conversation
setLayout(store.get('layout', 'split') === 'panel' ? 'split' : store.get('layout', 'split'));

/** Add an answer card (passage + AI answer) to the meeting notes with its reference. */
function addCardToNotes(card) {
  const sel = card.sel || {};
  if (sel.kind === 'compare') {
    const it = compare.items.get(card.id);
    if (!it) return;
    // tables become simple lines so the notes export (Word / text) stays clean
    const flat = (md) => md.split('\n').filter((l) => !/^\s*\|\s*:?-{2,}/.test(l)).map((l) => {
      if (!/^\s*\|/.test(l)) return l;
      const c = l.trim().replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((x) => x.trim());
      if (/^ចំណុច$|^ខ្លឹមសារ A$/.test(c[0]) || (c[1] && /ខ្លឹមសារ A/.test(c[1]))) return '';
      return `- ${c[0]}៖ A — ${c[1] || ''} ; B — ${c[2] || ''}`;
    }).join('\n');
    const md = flat(card.brief + (card.detail ? '\n\n' + card.detail : ''));
    const answerHtml = renderMarkdown(md).replace(/<h3>/g, '<p><b>').replace(/<\/h3>/g, '</b></p>').replace(/ class="[^"]*"/g, '');
    const q = (s) => (s.text ? `«${s.text}»` : t('selectedImage'));
    notes.addPassage({ ref: `${t('cmpTitle')}${state.doc ? ' · ' + state.doc.title : ''}`, quote: '', answerHtml: `<p><b>A — ${escHtml(it.a.where)}</b><br>${escHtml(q(it.a))}</p><p><b>B — ${escHtml(it.b.where)}</b><br>${escHtml(q(it.b))}</p>` + answerHtml });
    toast(t('addedToNotes'));
    return;
  }
  const ref = sel.kind === 'overview'
    ? `${t('docOverview')} · ${state.doc ? state.doc.title : ''}`
    : `${t('page')} ${num(sel.page + 1)}${sel.heading ? ' · ' + sel.heading : ''}${state.doc ? ' · ' + state.doc.title : ''}`;
  const md = card.brief + (card.detail ? '\n\n' + card.detail : '');
  const answerHtml = renderMarkdown(md).replace(/<h3>/g, '<p><b>').replace(/<\/h3>/g, '</b></p>').replace(/ class="[^"]*"/g, '');
  notes.addPassage({ ref, quote: sel.kind === 'overview' ? '' : (sel.text || ''), answerHtml });
  toast(t('addedToNotes'));
}

// ------------------------------------------------------------------ Google Docs / Drive
$('btn-gdocs').addEventListener('click', async () => {
  const g = state.session && state.session.google;
  if (g && g.clientId) {
    try {
      const { pickFromDrive } = await import('./gdrive.js');
      $('loading-doc').hidden = false;
      $('loading-text').textContent = t('gdriveLoading');
      const file = await pickFromDrive(g);
      $('loading-doc').hidden = true;
      if (file) openFiles([file]);
    } catch (err) {
      $('loading-doc').hidden = true;
      await dialog({ title: t('googleDocs'), html: `<p>${t('gdriveFailed')}</p>${t('gdocsHelp')}`, cancel: null });
    }
    return;
  }
  await dialog({ title: t('googleDocs'), html: t('gdocsHelp'), cancel: null });
});

$('btn-undo').addEventListener('click', () => {
  if (input.pending.length || input.stroke) { input.cancelPending(); return; }
  if (state.preview) { clearPreview(); return; }
  if (input.mode === 'note') { annotations.undo(); return; }
  if (input.mode === 'compare') { compare.undo(); return; }
  const last = state.selections[state.selections.length - 1];
  if (last) removeSelection(last.id);
});
$('btn-erase').addEventListener('click', () => {
  input.cancelPending();
  if (input.mode === 'compare') { compare._startNew(); return; }   // Compare mode: clear A and B only
  for (const [id, r] of state.requests) { r.abort(); const c = panel.cards.get(id); if (c) panel.fail(c, c.part || 'brief', 'cancelled'); }
  state.requests.clear();
  compare.sync();
  const pages = new Set(state.selections.map((s) => s.page));
  state.selections = [];
  pages.forEach((p) => input.redrawPage(p));
  nav.clearHighlight();
  updateBusy();
  library.markDirty();
});
$('btn-new').addEventListener('click', () => { if (state.doc) goHome(); });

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
$('panel-toggle').addEventListener('click', () => setLayout(settings.collapsed ? 'split' : 'doc'));
(() => {
  const sp = $('splitter');
  let drag = null;
  sp.addEventListener('pointerdown', (e) => { drag = { id: e.pointerId }; sp.setPointerCapture(e.pointerId); e.preventDefault(); });
  sp.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const ws = $('workspace').getBoundingClientRect();
    if (matchMedia('(orientation: portrait)').matches) {
      const hh = Math.round(Math.max(18, Math.min(75, ((ws.bottom - e.clientY) / ws.height) * 100)));
      if (chatSplitPortrait()) settings.chatH = Math.max(40, hh); else settings.panelH = Math.min(70, hh);
      applyPanelWidth();
    } else {
      const w = ((ws.right - e.clientX) / ws.width) * 100;
      if (chatSplit()) settings.chatW = Math.round(Math.max(28, Math.min(70, w)));
      else settings.panelW = Math.round(Math.max(20, Math.min(55, w)));
      applyPanelWidth();
    }
  });
  const end = () => { if (!drag) return; drag = null; store.set('panelW', settings.panelW); store.set('chatW', settings.chatW); store.set('chatH', settings.chatH); store.set('panelH', settings.panelH); };
  sp.addEventListener('pointerup', end);
  sp.addEventListener('pointercancel', end);
})();

// ------------------------------------------------------------------ settings
const totpui = new TotpUI({ dialog, toast, online: () => navigator.onLine && !state.offline });
const secui = new SecUI({ dialog, toast, online: () => navigator.onLine && !state.offline });
async function bioRefresh() {
  const ok = await Bio.available();
  $('set-bio').hidden = !ok && !Bio.enabled();
  const on = Bio.enabled();
  $('bio-status').textContent = t(on ? 'bioOnText' : 'bioOffText');
  $('btn-bio-on').hidden = on || !ok; $('btn-bio-off').hidden = !on;
}
$('btn-bio-on').addEventListener('click', async () => {
  const r = await dialog({ title: t('bioTitle'), html: `<p>${t('bioOffText')}</p><p>${t('otpNeedPw')}</p>`, input: { type: 'password' } });
  if (!r.ok || !r.value) return;
  // the password is checked first (on the server when online, else against this device's documents)
  let good = false;
  if (navigator.onLine && !state.offline) { try { await postJson('api/verify-password.php', { password: r.value }); good = true; } catch (_) {} }
  else if (library.exists) good = await library.vault.check(r.value);
  if (!good) { await dialog({ title: t('bioTitle'), html: `<p>${t('wrongPassword')}</p>`, cancel: null }); return; }
  try { await Bio.enable(r.value); toast(t('bioDone'), 5000); } catch (e) {
    toast(t(e.code === 'cancelled' ? 'bioCancelled' : e.code === 'unsupported' ? 'bioUnsupported' : 'bioFailed'), 6000);
  }
  bioRefresh();
});
$('btn-bio-off').addEventListener('click', () => { Bio.disable(); toast(t('bioOffDone'), 4000); bioRefresh(); });
$('btn-settings').addEventListener('click', async () => {
  $('settings').hidden = false;
  bioRefresh();
  voiceRefresh();
  claude.renderSettings($('set-claude'));
  try {
    const s = await getJson('api/session.php');
    if (s.usage) updateUsage(s.usage);
    if (s.totp) totpui.refresh(s.totp); else $('set-2fa').hidden = true;
    if (s.authenticated) secui.refresh(); else $('set-sec').hidden = true;
  } catch (_) { /* offline */ }
});
$('settings-close').addEventListener('click', () => { $('settings').hidden = true; });
$('settings').addEventListener('click', (e) => { if (e.target === $('settings')) $('settings').hidden = true; });
for (const [id, key] of [['set-lang', 'lang'], ['set-theme', 'theme'], ['set-size', 'size'], ['set-finger', 'finger'], ['set-fx', 'fx'], ['set-ocr', 'ocr']]) {
  $(id)?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    settings[key] = b.dataset.v;
    store.set(key === 'finger' ? 'finger3' : key, settings[key]);
    applySettingsUI();
    if (key === 'ocr') { if (settings.ocr === 'on') scheduleTextQueue(600); else stopTextQueue(); }   // the queue stops after the page in progress and then unloads the engine
  });
}
// v3.2 read aloud: which device voices exist (local voices only; nothing is sent to a speech service)
async function voiceRefresh() {
  const row = $('set-voice-row'); if (!row) return;
  row.hidden = !SP.supported();
  if (row.hidden) return;
  const vs = await SP.voicesReady();
  const name = (l) => { const v = SP.pickVoice(vs, l); return v ? v.name : t('speakNone'); };
  $('speak-voices').textContent = t('speakVoices', { km: name('km'), en: name('en') });
}
$('btn-speak-test')?.addEventListener('click', () => {
  const r = SP.speak('សូមស្វាគមន៍មកកាន់ ChandyDocument។', { id: 'test' });   // always Khmer: the Khmer voice is what matters
  if (r === 'no-voice') toast(t('speakNoVoice'), 7000);
});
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
  // Notes typed without the library exist only in this session: never discard them silently.
  if (!library.active && !notes.isEmpty) {
    const r = await dialog({ title: t('logout'), html: `<p>${t('logoutNotesBody')}</p>`, ok: t('logout'), danger: true });
    if (!r.ok) return;
  }
  $('settings').hidden = true;
  await library.flush();
  clearDocument();
  notes.wipeSession();
  await library.lock();
  notes.setVaultMode(false);
  try { await postJson('api/logout.php', {}); } catch (_) { /* ignore */ }
  state.session = null;
  await refreshSession();
});

// ---- Settings: AI connection test, password change, install help
$('btn-ai-test').addEventListener('click', async () => {
  const el = $('ai-status');
  if (!navigator.onLine || state.offline) { el.textContent = t('aiTestOffline'); return; }
  el.textContent = t('aiTesting');
  $('btn-ai-test').disabled = true;
  const t0 = performance.now();
  try {
    const r = await postJson('api/selftest.php', {});
    el.textContent = t('aiTestOk', { model: r.model || r.configuredModel, s: ((performance.now() - t0) / 1000).toFixed(1), usd: (r.usd || 0).toFixed(4), i: num(r.tokensIn || 0), o: num(r.tokensOut || 0) }) + (r.answer ? ` «${r.answer}»` : '');
    if (r.usage) updateUsage(r.usage);
  } catch (err) {
    let m = t('err_' + (err.code || 'api_error'));
    if (m === 'err_' + (err.code || 'api_error')) m = t('err_api_error');
    el.textContent = t('aiTestFail') + ' ' + m;
  }
  $('btn-ai-test').disabled = false;
});
$('btn-change-pw').addEventListener('click', async () => {
  if (!navigator.onLine || state.offline) { await dialog({ title: t('changePw'), html: `<p>${t('changePwOnline')}</p>`, cancel: null }); return; }
  const a = await dialog({ title: t('changePw'), html: `<p>${t('changePwCurrent')}</p>`, ok: t('next'), input: { type: 'password' } });
  if (!a.ok || !a.value) return;
  const b = await dialog({ title: t('changePw'), html: `<p>${t('changePwNew')}</p>`, ok: t('next'), input: { type: 'password' } });
  if (!b.ok) return;
  if ((b.value || '').length < 10) { await dialog({ title: t('changePw'), html: `<p>${t('changePwShort')}</p>`, cancel: null }); return; }
  const c = await dialog({ title: t('changePw'), html: `<p>${t('changePwAgain')}</p>`, ok: t('changePw'), input: { type: 'password' } });
  if (!c.ok) return;
  if (c.value !== b.value) { await dialog({ title: t('changePw'), html: `<p>${t('changePwMismatch')}</p>`, cancel: null }); return; }
  // The saved documents' key is re-protected with the new password BEFORE the server is told,
  // and put back if the server refuses — the device can never end up locked out of its data.
  await library.flush();
  if (library.exists && !(await library.vault.rewrap(a.value, b.value))) { await dialog({ title: t('changePw'), html: `<p>${t('wrongPassword')}</p>`, cancel: null }); return; }
  try {
    const r = await postJson('api/change-password.php', { current: a.value, new: b.value });
    if (r.csrf) setCsrf(r.csrf);
    if (syncui) await syncui.passwordChanged(b.value);   // v3.3: other devices sign in with the new password
    const hadBio = Bio.enabled();
    if (hadBio) Bio.disable();   // the password kept for fingerprint / face unlock is now out of date
    await dialog({ title: t('changePw'), html: `<p>${t('changePwDone')}</p>${hadBio ? `<p>${t('bioPwChanged')}</p>` : ''}`, cancel: null });
    if (hadBio) bioRefresh();
  } catch (err) {
    if (library.exists) await library.vault.rewrap(b.value, a.value);
    const msg = err.code === 'locked' ? t('tooManyAttempts', { m: num(Math.ceil(((err.extra || {}).retry_after || 900) / 60)) }) : err.code === 'invalid' ? t('wrongPassword') : t('changePwFailed');
    await dialog({ title: t('changePw'), html: `<p>${msg}</p>`, cancel: null });
  }
});
$('btn-install-help').addEventListener('click', () => dialog({ title: t('installHelp'), html: t('installHelpBody'), cancel: null }));

// ------------------------------------------------------------------ connectivity
function updateOnline() {
  const off = !navigator.onLine || state.offline;
  $('offline-bar').hidden = !off;
  const txt = $('offline-bar').querySelector('[data-i18n]') || $('offline-bar');
  if (off) txt.textContent = t(state.offline && navigator.onLine ? 'offlineSignedOut' : 'offline');
  if (navigator.onLine && state.queued && !state.locked) flushQueued();
  if (navigator.onLine && compare && compare.queued && !state.locked) compare.flush();
}
window.addEventListener('online', updateOnline);
window.addEventListener('offline', updateOnline);
updateOnline();

// Keyboard (for desktop testing / external keyboards)
window.addEventListener('keydown', (e) => {
  if (state.locked || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); $('btn-undo').click(); }
  if (e.key === 'Escape') { input.cancelPending(); if (nav.isOpen) nav.close(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 'f') { e.preventDefault(); nav.open('results'); }
});

// Test instrumentation hooks (read-only state, no document content).
if (store.get("debug", false)) window.__mas = { assistant, takeLaunchParams: (p) => takeLaunchParams(p), viewer, input, state, panel, nav, indexer, annotations, notes, scanner, library, compare, chat, calendar, schedule, knowledge, news, work, writer, redactor, recorder, refpane, claude, get syncui() { return syncui; }, lockNow: () => lockNow(), importState: () => (importQ ? importQ.state : null), textState: () => (textQ ? { ...textQ.state } : null), textCanRun: () => textCanRun(), ocrLoaded: async () => (ocrMod ? (await ocrMod).isLoaded() : false), aiGuard: (url, body, ids) => withAiDocs(ids || null, () => aiGuardFn(url, body || {})),
  /** debug/test only: the raw schedule answer for the open document (used by tests/schedule-eval.mjs) */
  async scheduleRaw(evalModel) { const { pages } = await schedule._pages(); const t0 = performance.now(); const res = await postJson('api/schedule.php', { pages, docName: state.doc.title || state.doc.name, today: new Date().toISOString().slice(0, 10), ...(evalModel ? { evalModel } : {}) }); res.clientMs = Math.round(performance.now() - t0); return res; } };

// Tells assets/js/update.js that every module loaded (no mixed versions) and whether a
// waiting update can be applied without interrupting work (lock / sign-in screen showing).
window.__masApp = { booted: true, isLocked: () => state.locked !== false };
boot();
