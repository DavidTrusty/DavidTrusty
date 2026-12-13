// v4.0 Chandy AI Anywhere — the compact assistant (index.php?assistant=1).
//
// The Android app opens this page in a small floating window when the user highlights text in another app and taps
// "Ask Chandy AI" (or shares text or a picture to ChandyDocument). On other devices the same page opens with the text
// in the address fragment (#t=…, never sent to the server) — e.g. from an iPhone Shortcut.
//
// Privacy rules kept here:
//  - Nothing is sent to the AI until the user taps a quick action or Send. Opening the window sends nothing.
//  - Only the selected text is sent ("selected text only", the default). His library is searched ON THE DEVICE and a
//    few matching excerpts are added only when he switches to "search my library"; documents marked "never send to
//    AI" are left out and "ask first" documents are confirmed (the app's usual AI guard).
//  - The conversation lives in memory only. It is saved (encrypted, in the library or notes) only when he taps Save.
//  - The selected text is never changed in the other app: this window only reads what Android handed over.

import * as SP from './speak.js';
import { renderMarkdown } from './panel.js';
import * as K from './klib.js';
import { getLang } from './i18n.js';
import * as NB from './nativebridge.js';

const STR = {
  title: ['Chandy AI', 'Chandy AI'],
  fromApp: ['ពីកម្មវិធីផ្សេង', 'From another app'],
  fromShare: ['បានចែករំលែកមក', 'Shared to Chandy AI'],
  selected: ['អត្ថបទដែលបានជ្រើស', 'Selected text'],
  showAll: ['បង្ហាញទាំងអស់', 'Show all'],
  showLess: ['បង្រួម', 'Show less'],
  edit: ['កែ', 'Edit'],
  done: ['រួចរាល់', 'Done'],
  chars: ['{n} តួអក្សរ', '{n} characters'],
  noSel: ['បិទភ្ជាប់ ឬវាយអត្ថបទនៅទីនេះ ឬបន្ថែមរូបភាព', 'Paste or type the text here, or add a picture'],
  picShort: ['រូបភាព', 'Picture'],
  addPic: ['បន្ថែមរូបភាព ឬរូបថតអេក្រង់', 'Add a picture or screenshot'],
  privacy: ['មិនទាន់ផ្ញើអ្វីទេ។ អត្ថបទនឹងផ្ញើទៅ AI តែពេលអ្នកចុច «ផ្ញើ» ឬប៊ូតុងសកម្មភាព។', 'Nothing has been sent. The text goes to the AI only when you tap Send or an action.'],
  cut: ['អត្ថបទវែងពេក៖ នឹងផ្ញើតែ {n} តួអក្សរដំបូង', 'Very long text: only the first {n} characters will be sent'],
  modeSel: ['អត្ថបទដែលបានជ្រើសតែប៉ុណ្ណោះ', 'Selected text only'],
  modeLib: ['ស្វែងរកក្នុងបណ្ណាល័យរបស់ខ្ញុំផងដែរ', 'Also search my library'],
  modeLibNote: ['ឧបករណ៍នេះនឹងស្វែងរកក្នុងឯកសាររបស់អ្នក ហើយផ្ញើតែផ្នែកខ្លីៗដែលពាក់ព័ន្ធ។ ឯកសារ «មិនផ្ញើទៅ AI» មិនត្រូវបានប្រើទេ។', 'This device searches your documents and sends only a few short matching excerpts. Documents marked "never send to AI" are not used.'],
  libLocked: ['បណ្ណាល័យមិនទាន់បើកនៅលើឧបករណ៍នេះ', 'The library is not open on this device'],
  libNone: ['រកមិនឃើញផ្នែកពាក់ព័ន្ធក្នុងបណ្ណាល័យ — ឆ្លើយតាមអត្ថបទដែលបានជ្រើសតែប៉ុណ្ណោះ', 'Nothing relevant found in the library — answering from the selected text only'],
  libUsed: ['បានប្រើ {n} ផ្នែកពីបណ្ណាល័យ', 'Used {n} excerpts from your library'],
  ph: ['សួរអ្វីក៏បាន អំពីអត្ថបទនេះ…', 'Ask anything about this text…'],
  send: ['ផ្ញើ', 'Send'],
  stop: ['ឈប់', 'Stop'],
  mic: ['និយាយ', 'Speak'],
  listening: ['កំពុងស្តាប់…', 'Listening…'],
  thinking: ['កំពុងគិត…', 'Thinking…'],
  searching: ['កំពុងស្វែងរកក្នុងបណ្ណាល័យ…', 'Searching your library…'],
  you: ['សំណួរ', 'Question'],
  readAloud: ['អានឮៗ', 'Read aloud'],
  pause: ['ផ្អាក', 'Pause'],
  resume: ['បន្ត', 'Resume'],
  speed: ['ល្បឿន', 'Speed'],
  copy: ['ចម្លង', 'Copy'],
  copied: ['បានចម្លង', 'Copied'],
  save: ['រក្សាទុក', 'Save'],
  share: ['ចែករំលែក', 'Share'],
  close: ['បិទ', 'Close'],
  expand: ['ពង្រីក', 'Expand'],
  shrink: ['បង្រួម', 'Make smaller'],
  minimise: ['បង្រួមតូច', 'Minimise'],
  restore: ['បើកវិញ', 'Open again'],
  openApp: ['បើក ChandyDocument', 'Open ChandyDocument'],
  bigger: ['អក្សរធំ', 'Larger text'],
  smaller: ['អក្សរតូច', 'Smaller text'],
  newConv: ['ចាប់ផ្ដើមថ្មី', 'Start again'],
  received: ['បានទទួលអត្ថបទថ្មី', 'New text received'],
  sources: ['ប្រភព', 'Sources'],
  selSrc: ['អត្ថបទដែលបានជ្រើស', 'selected text'],
  noVoice: ['ឧបករណ៍នេះមិនទាន់មានសំឡេងខ្មែរ។ សូមដំឡើងសំឡេងខ្មែរក្នុង ការកំណត់ → អត្ថបទទៅជាសំឡេង។', 'No Khmer voice on this device yet. Install one in Settings → Text-to-speech.'],
  noSpeech: ['ឧបករណ៍នេះមិនអាចអានឮៗបានទេ', 'Read aloud is not available on this device'],
  ttsSettings: ['បើកការកំណត់សំឡេង', 'Open voice settings'],
  micNo: ['មិនអាចប្រើមីក្រូហ្វូនបានទេ', 'The microphone could not be used'],
  needText: ['សូមបញ្ចូលអត្ថបទ ឬរូបភាពជាមុនសិន', 'Add some text or a picture first'],
  // quick actions
  q_explain: ['ពន្យល់', 'Explain'],
  q_summarise: ['សង្ខេប', 'Summarise'],
  q_translate: ['បកប្រែ', 'Translate'],
  q_detail: ['ពន្យល់លម្អិត', 'Explain in detail'],
  q_examples: ['លើកឧទាហរណ៍', 'Give examples'],
  q_legal: ['វិភាគផ្នែកច្បាប់', 'Legal analysis'],
  q_meeting: ['រៀបចំចម្លើយសម្រាប់កិច្ចប្រជុំ', 'Prepare a meeting response'],
  q_improve: ['កែសម្រួលអត្ថបទ', 'Improve the writing'],
  q_terms: ['ពន្យល់ពាក្យបច្ចេកទេស', 'Explain technical terms'],
  // picture
  picTitle: ['រូបភាព', 'Picture'],
  picCrop: ['អូសម្រាមដៃលើរូប ដើម្បីជ្រើសតែផ្នែកដែលត្រូវការ', 'Drag over the picture to keep only the part you need'],
  picRead: ['អានអក្សរពីរូប', 'Read the text'],
  picWhole: ['យករូបទាំងមូល', 'Use the whole picture'],
  picReading: ['កំពុងអានអក្សរនៅលើឧបករណ៍…', 'Reading the text on this device…'],
  picReview: ['សូមពិនិត្យ និងកែអក្សរដែលបានអាន មុននឹងសួរ', 'Check and correct the text that was read before asking'],
  picUnreadable: ['អានអក្សរមិនច្បាស់។ អាចផ្ញើរូបភាពនេះទៅ AI ផ្ទាល់។', 'The text could not be read clearly. You can send the picture itself to the AI.'],
  picSend: ['ផ្ញើរូបភាពទៅ AI', 'Send the picture to the AI'],
  picRemove: ['ដករូបភាពចេញ', 'Remove the picture'],
  picAsImage: ['នឹងផ្ញើរូបភាព (មិនមែនអក្សរ)', 'The picture will be sent (not text)'],
  // saving
  saveTitle: ['រក្សាទុកការសន្ទនានេះ', 'Save this conversation'],
  saveDoc: ['ជាឯកសារក្នុងបណ្ណាល័យ', 'As a document in my library'],
  saveNote: ['បន្ថែមទៅកំណត់ចំណាំ', 'Add to my notes'],
  saveFile: ['នាំចេញជាឯកសារ .txt', 'Export as a .txt file'],
  saveCopyAll: ['ចម្លងការសន្ទនាទាំងមូល', 'Copy the whole conversation'],
  saveFolder: ['ថត', 'Folder'],
  saveProject: ['គម្រោង (ជម្រើស)', 'Project (optional)'],
  saveNoProject: ['— គ្មាន —', '— none —'],
  saveNewFolder: ['ថតថ្មី…', 'New folder…'],
  saveNewName: ['ឈ្មោះថតថ្មី', 'New folder name'],
  saveLaws: ['ច្បាប់ និងបទប្បញ្ញត្តិ', 'Laws and regulations'],
  saveDefault: ['Chandy AI', 'Chandy AI'],
  saveTitleField: ['ចំណងជើង', 'Title'],
  saved: ['បានរក្សាទុកក្នុង «{f}»', 'Saved in "{f}"'],
  savedNote: ['បានបន្ថែមទៅកំណត់ចំណាំ', 'Added to your notes'],
  saveNeedLib: ['សូមបើកបណ្ណាល័យឯកសារជាមុនសិន (ការកំណត់)', 'Turn on the document library first (Settings)'],
  saveFail: ['រក្សាទុកមិនបាន', 'Could not save'],
  nothingToSave: ['មិនទាន់មានចម្លើយដើម្បីរក្សាទុកទេ', 'There is no answer to save yet'],
  fileHead: ['Chandy AI — ការសន្ទនា', 'Chandy AI — conversation'],
  fileDate: ['កាលបរិច្ឆេទ', 'Date'],
  fileSrc: ['ប្រភព', 'Source'],
  fileSrcExt: ['អត្ថបទដែលបានជ្រើសពីកម្មវិធីផ្សេង', 'Text selected in another app'],
  fileQ: ['សំណួរ', 'Question'],
  fileA: ['ចម្លើយរបស់ AI', 'AI answer'],
  fileLib: ['ផ្នែកពីបណ្ណាល័យដែលបានប្រើ', 'Library excerpts used'],
  fileNote: ['ចម្លើយនេះបង្កើតដោយ AI ពីអត្ថបទដែលបានជ្រើសប៉ុណ្ណោះ។ សូមផ្ទៀងផ្ទាត់ជាមួយឯកសារដើម។', 'This answer was written by AI from the selected text only. Check it against the original document.'],
  confirmNew: ['ការសន្ទនានេះមិនទាន់បានរក្សាទុកទេ។ ចាប់ផ្ដើមថ្មី?', 'This conversation has not been saved. Start again?'],
  confirmClose: ['ការសន្ទនានេះមិនទាន់បានរក្សាទុកទេ។ បិទ?', 'This conversation has not been saved. Close it?'],
  closeAnyway: ['បិទ', 'Close'],
  cancel: ['បោះបង់', 'Cancel'],
};
const tr = (k, v) => {
  const e = STR[k]; let s = e ? e[getLang() === 'en' ? 1 : 0] : k;
  if (v) for (const [a, b] of Object.entries(v)) s = s.split('{' + a + '}').join(String(b));
  return s;
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ACTIONS = ['explain', 'summarise', 'translate', 'detail', 'examples', 'legal', 'meeting', 'improve', 'terms'];
export const PIECE = 2900;           // the server accepts passages of up to 3000 characters
export const MAX_SEL_PIECES = 8;     // at most 8 pieces of selected text (about 23,000 characters); 4 slots stay for the library
export const MAX_SEL = PIECE * MAX_SEL_PIECES;
const LIB_BUDGET = 7000;             // characters of library excerpts per question
const SIZES = [15, 17, 19, 21, 24, 27];

/** Split selected text into passages the server accepts, at paragraph or sentence ends where possible. Pure. */
export function chunkSelection(text, size = PIECE, max = MAX_SEL_PIECES) {
  let rest = String(text || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const out = [];
  while (rest && out.length < max) {
    if (rest.length <= size) { out.push(rest); rest = ''; break; }
    const win = rest.slice(0, size);
    let cut = Math.max(win.lastIndexOf('\n\n'), win.lastIndexOf('\n'));
    if (cut < size * 0.5) cut = Math.max(win.lastIndexOf('។'), win.lastIndexOf('. '), win.lastIndexOf('៕')) + 1;
    if (cut < size * 0.5) cut = win.lastIndexOf(' ');
    if (cut < size * 0.5) cut = size;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return { pieces: out.filter(Boolean), cut: !!rest };
}

/** Read the "#t=…" fragment (iPhone Shortcut / web link). Pure over the given hash. */
export function textFromHash(hash) {
  const m = /(?:^#|&)t=([^&]*)/.exec(String(hash || ''));
  if (!m) return '';
  try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).slice(0, 100000); } catch (_) { return ''; }
}

/** Build the plain-text record of a conversation (what Save and Export keep). Pure. */
export function conversationText(c, lang = 'km') {
  const L = (k) => STR[k][lang === 'en' ? 1 : 0];
  const when = new Date(c.at || Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())} ${pad(when.getHours())}:${pad(when.getMinutes())}`;
  const lines = [L('fileHead'), `${L('fileDate')}: ${date}`, `${L('fileSrc')}: ${L('fileSrcExt')}${c.app ? ' (' + c.app + ')' : ''}`, '', `=== ${L('selected')} ===`, c.selText || (c.image ? `[${L('picTitle')}]` : ''), ''];
  for (const m of c.msgs) {
    if (m.error) continue;
    if (m.role === 'user') lines.push(`=== ${L('fileQ')} ===`, m.text || L('q_' + m.action), '');
    else if (m.text) {
      lines.push(`=== ${L('fileA')} ===`, m.text.trim(), '');
      if (m.lib && m.lib.length) lines.push(`${L('fileLib')}:`, ...m.lib.map((s) => `[${s.n}] ${s.title}${s.page ? ' — p. ' + s.page : ''}`), '');
    }
  }
  lines.push('—', L('fileNote'));
  return lines.join('\n');
}

export class Assistant {
  /**
   * @param ctx {askStream, store, toast, dialog, actionSheet, library, knowledge, work, notes, aiPerm, withAiDocs,
   *   loadOcr, uid, locked(), lockNow(), errText(code), online(), openMain(), syncSoon()}
   */
  constructor(ctx) {
    this.c = ctx;
    this.root = null;
    this.reset({ text: '', app: '', kind: 'typed' });
    this.sizeIx = Math.max(0, Math.min(SIZES.length - 1, Number(ctx.store.get('asst.size', 2)) || 2));
    this.rate = Number(ctx.store.get('asst.rate', 0.95)) || 0.95;
    this.mode = 'sel';                  // never remembered: each new text starts with "selected text only"
    this.busy = null;
    this.expanded = false;
    this.mini = false;
    this.selOpen = false;
    this.editing = false;
    this.pending = null;               // payload that arrived while locked
    NB.on((m) => { if (m.type === 'payload' && !m.re) this.receive(m); });   // pushed by the app (a reply to getPayload is handled in start)
  }

  reset(sel) {
    SP.stop();
    this.conv = { at: Date.now(), selText: String(sel.text || ''), app: String(sel.app || '').slice(0, 80), kind: sel.kind || 'typed', image: null, imageAsPicture: false, msgs: [], saved: false };
    this.selOpen = false; this.editing = !this.conv.selText;
  }

  // ------------------------------------------------------------------ incoming text
  /** First payload: from the Android app, else from the #t= fragment. */
  async start() {
    this._build();
    let p = null;
    if (NB.hasNative) p = await NB.request('getPayload', {}, 4000);
    if (!p || (!p.text && !p.image)) {
      const t = textFromHash(location.hash);
      if (t) p = { text: t, kind: 'link' };
      if (location.hash) { try { history.replaceState(null, '', location.pathname + location.search); } catch (_) { /* ignore */ } }
    }
    if (p) await this.receive(p, true);
    else this.render();
  }

  /** A new selection or share (also while the window is already open). */
  async receive(p, first = false) {
    if (!p) return;
    if (this.busy) this._stop();
    this.reset({ text: String(p.text || '').slice(0, 100000), app: p.app || '', kind: p.kind || 'share' });
    this.mode = 'sel';                 // every new text starts with "selected text only"
    if (p.image && typeof p.image === 'string' && /^\/__native\/shared\/[A-Za-z0-9_-]{8,64}$/.test(p.image)) {
      try { const r = await fetch(p.image, { cache: 'no-store' }); if (r.ok) await this._setImage(await r.blob()); } catch (_) { /* no picture */ }
    }
    if (this.mini) this._setMini(false);
    this.render();
    if (!first) this.c.toast(tr('received'));
  }

  // ------------------------------------------------------------------ layout
  _build() {
    if (this.root) return;
    const r = document.createElement('div');
    r.id = 'asst'; r.className = 'asst'; r.setAttribute('role', 'dialog'); r.setAttribute('aria-label', 'Chandy AI');
    r.innerHTML = `
      <header class="asst-head">
        <img class="asst-logo" src="assets/icons/icon.svg" alt="" width="34" height="34">
        <div class="asst-name"><b>Chandy AI</b><small id="asst-src"></small></div>
        <button type="button" class="asst-ic" data-a="smaller" aria-label=""><span aria-hidden="true">A−</span></button>
        <button type="button" class="asst-ic" data-a="bigger" aria-label=""><span aria-hidden="true">A+</span></button>
        <button type="button" class="asst-ic" data-a="expand" aria-label=""><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
        <button type="button" class="asst-ic" data-a="mini" aria-label=""><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18h14"/></svg></button>
        <button type="button" class="asst-ic asst-x" data-a="close" aria-label=""><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </header>
      <div class="asst-body" id="asst-body">
        <section class="asst-sel" id="asst-sel"></section>
        <div class="asst-mode" id="asst-mode" role="radiogroup"></div>
        <div class="asst-chips" id="asst-chips"></div>
        <div class="asst-conv" id="asst-conv" aria-live="polite"></div>
      </div>
      <footer class="asst-foot">
        <textarea id="asst-q" rows="1" lang="km" spellcheck="false" enterkeyhint="send"></textarea>
        <button type="button" class="asst-mic" id="asst-mic" aria-label=""><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
        <button type="button" class="asst-send" id="asst-send" aria-label=""><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l16-8-6 16-2-7z"/></svg></button>
      </footer>
      <input type="file" id="asst-file" accept="image/*" hidden>`;
    document.body.appendChild(r);
    this.root = r;
    const $ = (id) => r.querySelector('#' + id);
    this.$ = $;
    r.querySelector('.asst-head').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) this._head(b.dataset.a); });
    r.querySelector('.asst-name').addEventListener('click', () => { if (this.mini) this._setMini(false); });
    $('asst-sel').addEventListener('click', (e) => this._selClick(e));
    $('asst-sel').addEventListener('input', (e) => { if (e.target.id === 'asst-seltext') { this.conv.selText = e.target.value; this._selMeta(); } });
    $('asst-mode').addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) { this.mode = b.dataset.mode; this._renderMode(); } });
    $('asst-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b) this.ask('', b.dataset.q); });
    $('asst-conv').addEventListener('click', (e) => this._convClick(e));
    const q = $('asst-q');
    q.addEventListener('input', () => this._grow());
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this._submit(); } });
    $('asst-send').addEventListener('click', () => (this.busy ? this._stop() : this._submit()));
    $('asst-mic').addEventListener('click', () => this._voice());
    $('asst-file').addEventListener('change', async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) { await this._setImage(f); this.render(); } });
    // the keyboard must never cover the question box (browsers; the Android window also resizes itself)
    if (window.visualViewport) {
      const fit = () => r.style.setProperty('--asst-vh', Math.round(window.visualViewport.height) + 'px');
      window.visualViewport.addEventListener('resize', fit); fit();
    }
    this._applySize();
  }

  show() { this._build(); if (this.c.locked()) { this.root.hidden = true; return; } this.root.hidden = false; document.documentElement.classList.add('asst-open'); }
  hide() { if (this.root) this.root.hidden = true; document.documentElement.classList.remove('asst-open'); }

  /** After sign-in or unlock: the first time, read the text handed over; later, show the window again. */
  unlocked() {
    if (!this._started) { this._started = true; this.start(); return; }
    this.render();
  }
  /** When the app locks: answers and read aloud stop, and the answers are dropped from memory (they may quote his
   *  library). The selected text came from the other app and stays, so he can ask again after unlocking. */
  onLock() {
    this._stop(); SP.stop(); this.hide();
    if (this.conv.msgs.length) { this.conv.msgs = []; this.conv.saved = false; }
  }

  render() {
    if (!this.root) return;
    this.show();
    const L = (k) => tr(k);
    const head = this.root.querySelector('.asst-head');
    head.querySelector('[data-a="smaller"]').setAttribute('aria-label', L('smaller'));
    head.querySelector('[data-a="bigger"]').setAttribute('aria-label', L('bigger'));
    head.querySelector('[data-a="expand"]').setAttribute('aria-label', L(this.expanded ? 'shrink' : 'expand'));
    head.querySelector('[data-a="mini"]').setAttribute('aria-label', L(this.mini ? 'restore' : 'minimise'));
    head.querySelector('[data-a="close"]').setAttribute('aria-label', L('close'));
    this.$('asst-src').textContent = this.conv.app ? `${L(this.conv.kind === 'process_text' ? 'fromApp' : 'fromShare')} · ${this.conv.app}` : (this.conv.kind === 'process_text' ? L('fromApp') : '');
    this.$('asst-q').placeholder = L('ph');
    this.$('asst-mic').setAttribute('aria-label', L('mic'));
    this.$('asst-mic').hidden = !this._voiceOK();
    this._renderSel();
    this._renderMode();
    this.$('asst-chips').innerHTML = ACTIONS.map((a) => `<button type="button" class="asst-chip" data-q="${a}">${esc(L('q_' + a))}</button>`).join('');
    this._renderConv();
    this._renderSend();
  }

  _renderSel() {
    const c = this.conv, L = (k, v) => tr(k, v), el = this.$('asst-sel');
    let h = `<div class="asst-sel-h"><span>${esc(L('selected'))}</span>`;
    if (c.selText && !this.editing) h += `<button type="button" class="asst-link" data-s="edit">${esc(L('edit'))}</button>`;
    if (this.editing && c.selText) h += `<button type="button" class="asst-link" data-s="done">${esc(L('done'))}</button>`;
    h += `<button type="button" class="asst-link" data-s="pic" aria-label="${esc(L('addPic'))}">＋ ${esc(L('picShort'))}</button></div>`;
    if (c.image) {
      h += `<div class="asst-pic"><canvas id="asst-canvas"></canvas><div class="asst-crop" id="asst-crop" hidden></div></div>
        <p class="asst-hint">${esc(L(c.imageAsPicture ? 'picAsImage' : 'picCrop'))}</p>
        <div class="asst-row">${c.imageAsPicture ? '' : `<button type="button" class="asst-btn primary" data-s="ocr">${esc(L('picRead'))}</button><button type="button" class="asst-btn" data-s="whole">${esc(L('picWhole'))}</button>`}
        <button type="button" class="asst-btn" data-s="picsend" ${c.imageAsPicture ? 'hidden' : ''}>${esc(L('picSend'))}</button>
        <button type="button" class="asst-btn" data-s="picdel">${esc(L('picRemove'))}</button></div>`;
    }
    if (this.editing || !c.selText) {
      h += `<textarea id="asst-seltext" class="asst-seltext" rows="4" lang="km" spellcheck="false" placeholder="${esc(L('noSel'))}">${esc(c.selText)}</textarea>`;
    } else {
      h += `<div class="asst-seltxt${this.selOpen ? ' open' : ''}" id="asst-seltxt" dir="auto"></div>`;
      if (c.selText.length > 280 || c.selText.split('\n').length > 4) h += `<button type="button" class="asst-link more" data-s="more">${esc(L(this.selOpen ? 'showLess' : 'showAll'))}</button>`;
    }
    h += `<p class="asst-meta" id="asst-selmeta"></p>`;
    if (!c.msgs.length) h += `<p class="asst-privacy">🔒 ${esc(L('privacy'))}</p>`;
    el.innerHTML = h;
    const box = el.querySelector('#asst-seltxt');
    if (box) box.textContent = c.selText;                         // text from another app is shown as text, never as markup
    if (c.image) this._drawImage();
    this._selMeta();
  }
  _selMeta() {
    const m = this.$('asst-selmeta'); if (!m) return;
    const n = this.conv.selText.length;
    m.textContent = n ? tr('chars', { n: n.toLocaleString() }) + (n > MAX_SEL ? ' · ' + tr('cut', { n: MAX_SEL.toLocaleString() }) : '') : '';
  }
  _renderMode() {
    const L = (k) => tr(k);
    this.$('asst-mode').innerHTML = ['sel', 'lib'].map((m) => `<button type="button" role="radio" aria-checked="${this.mode === m}" class="asst-pill${this.mode === m ? ' on' : ''}" data-mode="${m}">${esc(L(m === 'sel' ? 'modeSel' : 'modeLib'))}</button>`).join('')
      + (this.mode === 'lib' ? `<p class="asst-hint">${esc(L(this.c.library.active ? 'modeLibNote' : 'libLocked'))}</p>` : '');
  }
  _renderSend() {
    const b = this.$('asst-send');
    b.classList.toggle('stop', !!this.busy);
    b.setAttribute('aria-label', tr(this.busy ? 'stop' : 'send'));
    b.innerHTML = this.busy ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l16-8-6 16-2-7z"/></svg>';
  }

  _renderConv() {
    const el = this.$('asst-conv');
    el.innerHTML = this.conv.msgs.map((m) => this._msgHtml(m)).join('');
    this.root.classList.toggle('has-conv', this.conv.msgs.length > 0);
  }
  _msgHtml(m) {
    const L = (k, v) => tr(k, v);
    if (m.role === 'user') return `<div class="asst-msg user" data-id="${m.id}"><span class="asst-who">${esc(L('you'))}</span><p dir="auto">${esc(m.text || L('q_' + m.action))}</p></div>`;
    let body;
    if (m.error) body = `<p class="asst-err">${esc(this.c.errText(m.error))}</p>`;
    else if (!m.text) body = `<p class="asst-wait"><span class="asst-dots"><i></i><i></i><i></i></span> ${esc(L(m.stage || 'thinking'))}</p>`;
    else body = `<div class="asst-md">${this._md(m)}</div>`;
    const done = m.text && !m.streaming && !m.error;
    const playing = SP.active() === m.id;
    const tools = done ? `<div class="asst-tools">
        <button type="button" class="asst-tool" data-t="read">${esc(L(playing ? (this._paused === m.id ? 'resume' : 'pause') : 'readAloud'))}</button>
        ${playing ? `<button type="button" class="asst-tool" data-t="speed">${esc(L('speed'))} ${this.rate.toFixed(2).replace(/0$/, '')}×</button><button type="button" class="asst-tool" data-t="stopread">■</button>` : ''}
        <button type="button" class="asst-tool" data-t="copy">${esc(L('copy'))}</button>
        <button type="button" class="asst-tool" data-t="save">${esc(L('save'))}</button>
        <button type="button" class="asst-tool" data-t="share">${esc(L('share'))}</button></div>` : '';
    const libNote = m.libNote ? `<p class="asst-hint">${esc(m.libNote)}</p>` : '';
    const src = done && m.lib && m.lib.length ? `<details class="asst-srcs"><summary>${esc(L('sources'))}</summary><ol>${m.lib.map((s) => `<li value="${s.n}">${esc(s.title)}${s.page ? ' — ' + s.page : ''}</li>`).join('')}</ol></details>` : '';
    return `<div class="asst-msg ai" data-id="${m.id}">${libNote}${body}${src}${tools}</div>`;
  }
  /** Answer HTML: escaped Markdown; [n] becomes a small marker (selected text or a library source). */
  _md(m) {
    const sel = m.selCount || 0;
    return renderMarkdown(m.text).replace(/\[(\d{1,3})\]/g, (all, n) => {
      const k = Number(n);
      if (k >= 1 && k <= sel) return `<sup class="asst-ref sel" title="${esc(tr('selSrc'))}">${k}</sup>`;
      const s = (m.lib || []).find((x) => x.n === k);
      return s ? `<sup class="asst-ref lib" title="${esc(s.title)}">${k}</sup>` : '';   // a number that matches nothing sent is dropped
    });
  }
  _update(m) {
    const el = this.root && this.root.querySelector(`.asst-msg[data-id="${m.id}"]`);
    if (!el) { this._renderConv(); return; }
    const t = document.createElement('div'); t.innerHTML = this._msgHtml(m);
    el.replaceWith(t.firstElementChild);
  }
  _scroll() { const b = this.$('asst-body'); if (b) b.scrollTop = b.scrollHeight; }
  _grow() { const q = this.$('asst-q'); q.style.height = 'auto'; q.style.height = Math.min(q.scrollHeight, 160) + 'px'; }

  // ------------------------------------------------------------------ header buttons
  async _head(a) {
    if (a === 'bigger' || a === 'smaller') { this.sizeIx = Math.max(0, Math.min(SIZES.length - 1, this.sizeIx + (a === 'bigger' ? 1 : -1))); this.c.store.set('asst.size', this.sizeIx); this._applySize(); return; }
    if (a === 'expand') { this.expanded = !this.expanded; this.root.classList.toggle('full', this.expanded); NB.send('window', { op: this.expanded ? 'expand' : 'compact' }); this.render(); return; }
    if (a === 'mini') { this._setMini(!this.mini); return; }
    if (a === 'close') { await this.close(); }
  }
  _applySize() { if (this.root) this.root.style.setProperty('--asst-size', SIZES[this.sizeIx] + 'px'); }
  _setMini(on) {
    this.mini = on;
    this.root.classList.toggle('mini', on);
    NB.send('window', { op: on ? 'minimise' : 'restore' });
    const b = this.root.querySelector('[data-a="mini"]'); if (b) b.setAttribute('aria-label', tr(on ? 'restore' : 'minimise'));
  }
  /** Close: back to the app he was reading in (Android), or to ChandyDocument (browser). */
  async close() {
    if (this._unsaved()) {
      const r = await this.c.dialog({ title: tr('close'), html: `<p>${esc(tr('confirmClose'))}</p>`, ok: tr('closeAnyway'), cancel: tr('cancel') });
      if (!r.ok) return;
    }
    this._stop(); SP.stop();
    this.reset({ text: '' });
    if (NB.hasNative) { NB.send('close'); return; }
    location.href = './';
  }
  _unsaved() { return !this.conv.saved && this.conv.msgs.some((m) => m.role === 'assistant' && m.text && !m.error); }

  // ------------------------------------------------------------------ selected text and pictures
  _selClick(e) {
    const b = e.target.closest('[data-s]'); if (!b) return;
    const s = b.dataset.s;
    if (s === 'more') { this.selOpen = !this.selOpen; this._renderSel(); }
    else if (s === 'edit') { this.editing = true; this._renderSel(); const t = this.$('asst-seltext'); if (t) t.focus(); }
    else if (s === 'done') { this.editing = false; this._renderSel(); }
    else if (s === 'pic') this.$('asst-file').click();
    else if (s === 'ocr') this._ocr();
    else if (s === 'whole') { this.crop = null; this._drawImage(); }
    else if (s === 'picsend') { this.conv.imageAsPicture = true; this._renderSel(); }
    else if (s === 'picdel') { this.conv.image = null; this.conv.imageAsPicture = false; this.crop = null; this._renderSel(); }
  }
  async _setImage(blob) {
    if (!blob || !/^image\//.test(blob.type || 'image/')) return;
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      this.conv.image = bmp; this.crop = null; this.conv.imageAsPicture = false;
    } catch (_) { this.c.toast(tr('saveFail')); }
  }
  _drawImage() {
    const cv = this.$('asst-canvas'), img = this.conv.image; if (!cv || !img) return;
    const w = Math.min(img.width, 1200), k = w / img.width;
    cv.width = w; cv.height = Math.round(img.height * k);
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0, cv.width, cv.height);
    const box = this.$('asst-crop');
    const show = () => {
      if (!this.crop) { box.hidden = true; return; }
      const r = cv.getBoundingClientRect(), p = cv.parentElement.getBoundingClientRect();
      box.hidden = false;
      box.style.left = (r.left - p.left + this.crop.x * r.width) + 'px'; box.style.top = (r.top - p.top + this.crop.y * r.height) + 'px';
      box.style.width = this.crop.w * r.width + 'px'; box.style.height = this.crop.h * r.height + 'px';
    };
    show();
    if (this.conv.imageAsPicture) return;
    let start = null;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; };
    cv.onpointerdown = (e) => { start = pos(e); cv.setPointerCapture(e.pointerId); e.preventDefault(); };
    cv.onpointermove = (e) => { if (!start) return; const p = pos(e); this.crop = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; show(); };
    cv.onpointerup = () => { start = null; if (this.crop && (this.crop.w < 0.03 || this.crop.h < 0.03)) { this.crop = null; show(); } };
  }
  /** The chosen part of the picture, as a canvas at full resolution. */
  _cropCanvas(maxPx = 0) {
    const img = this.conv.image, c = this.crop || { x: 0, y: 0, w: 1, h: 1 };
    const sx = Math.round(c.x * img.width), sy = Math.round(c.y * img.height), sw = Math.max(1, Math.round(c.w * img.width)), sh = Math.max(1, Math.round(c.h * img.height));
    const k = maxPx && sw * sh > maxPx ? Math.sqrt(maxPx / (sw * sh)) : 1;
    const cv = document.createElement('canvas'); cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
    return cv;
  }
  async _ocr() {
    const hint = this.root.querySelector('.asst-hint');
    if (hint) hint.textContent = tr('picReading');
    this.root.querySelectorAll('[data-s="ocr"], [data-s="whole"]').forEach((b) => { b.disabled = true; });
    try {
      const ocr = await this.c.loadOcr();
      const r = await ocr.recognize(this._cropCanvas());
      if (!r.text || r.unreadable) { this.c.toast(tr('picUnreadable'), 6000); this._renderSel(); return; }
      this.conv.selText = (this.conv.selText ? this.conv.selText + '\n\n' : '') + r.text.trim();
      this.conv.image = null; this.crop = null; this.editing = true;      // he checks the reading before asking
      this._renderSel();
      this.c.toast(tr('picReview'), 5000);
    } catch (_) { this.c.toast(tr('picUnreadable'), 6000); this._renderSel(); }
  }
  async _pictureData() {
    const cv = this._cropCanvas(2_000_000);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.85));
    if (!blob) return null;
    const b64 = await new Promise((res) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1] || ''); f.readAsDataURL(blob); });
    return b64.length <= 2_700_000 ? b64 : null;
  }

  // ------------------------------------------------------------------ asking
  _submit() {
    const q = this.$('asst-q');
    const text = q.value.trim();
    if (!text) { q.focus(); return; }
    q.value = ''; this._grow();
    this.ask(text, '');
  }

  /** Send the question (or quick action) with the selected text — only now, after his tap. */
  async ask(question, action) {
    if (this.busy) return;
    if (this.c.locked()) return;
    const c = this.conv;
    if (this.editing && c.selText) this.editing = false;
    if (!c.selText.trim() && !(c.image && c.imageAsPicture)) { this.c.toast(tr('needText')); return; }
    if (!c.selText.trim() && c.image && !c.imageAsPicture) { this.c.toast(tr('picCrop')); return; }
    const user = { id: this.c.uid(), role: 'user', text: question.slice(0, 4000), action, at: Date.now() };
    const prior = c.msgs.slice();
    const a = { id: this.c.uid(), role: 'assistant', text: '', at: Date.now(), streaming: true, stage: this.mode === 'lib' ? 'searching' : 'thinking', lib: [], selCount: 0 };
    c.msgs.push(user, a);
    c.saved = false;
    this.busy = { id: a.id, req: null, aborted: false };
    this.render(); this._scroll();
    const fail = (code) => { a.error = code; a.streaming = false; this.busy = null; this._update(a); this._renderSend(); };
    try {
      if (!this.c.online()) { fail('offline'); return; }
      const { pieces } = chunkSelection(c.selText);
      const passages = pieces.map((t, i) => ({ id: i + 1, label: pieces.length > 1 ? `${tr('selected')} (${i + 1}/${pieces.length})` : tr('selected'), text: t }));
      a.selCount = passages.length;
      let docIds = [];
      if (this.mode === 'lib') {
        const found = await this._searchLibrary(question || c.selText.slice(0, 600), passages.length);
        if (this.busy && this.busy.aborted) return;
        a.lib = found.map((s, i) => ({ n: passages.length + i + 1, id: s.id, title: s.title, page: s.page }));
        for (let i = 0; i < found.length; i++) passages.push({ id: passages.length + 1, label: found[i].title.slice(0, 200), text: found[i].text });
        docIds = [...new Set(found.map((s) => s.id))];
        a.libNote = this.c.library.active ? (found.length ? tr('libUsed', { n: found.length }) : tr('libNone')) : tr('libLocked');
        a.stage = 'thinking'; this._update(a);
      }
      const images = [];
      if (c.image && c.imageAsPicture) { const d = await this._pictureData(); if (d) images.push({ role: 'selection', data: d }); }
      const payload = {
        requestId: this.c.uid(), scope: 'selection', origin: 'external', selCount: a.selCount, noOpenDoc: true,
        question: user.text, action: action || '', history: this._history(prior), docTitle: '', passages, images,
      };
      await this.c.withAiDocs(docIds, () => new Promise((resolve) => {
        let raf = 0;
        const paint = () => { raf = 0; this._update(a); this._keepBottom(); };
        const req = this.c.askStream(payload, {
          onDelta: (txt) => { a.text += txt; if (!raf) raf = requestAnimationFrame(paint); },
          onDone: () => { if (raf) cancelAnimationFrame(raf); a.streaming = false; delete a.stage; this.busy = null; this._update(a); this._renderSend(); this._keepBottom(); resolve(); },
          onError: (err) => {
            if (raf) cancelAnimationFrame(raf);
            if (this.busy && this.busy.aborted) { resolve(); return; }
            const code = (err && err.code) || 'api_error';
            if (code === 'unauthorized' || code === 'bad_csrf') { fail('unauthorized'); this.c.lockNow(); resolve(); return; }
            fail(!navigator.onLine ? 'offline' : code); resolve();
          },
        }, 'api/chat.php');
        if (this.busy) this.busy.req = req;
      }));
    } catch (e) {
      const code = (e && e.code) || 'internal';
      if (code === 'unauthorized' || code === 'bad_csrf') { fail('unauthorized'); this.c.lockNow(); return; }
      fail(code);
    }
  }
  _keepBottom() { const b = this.$('asst-body'); if (b && b.scrollHeight - b.scrollTop - b.clientHeight < 160) b.scrollTop = b.scrollHeight; }
  _stop() {
    const b = this.busy; if (!b) return;
    b.aborted = true;
    if (b.req) try { b.req.abort(); } catch (_) { /* already finished */ }
    const a = this.conv.msgs.find((m) => m.id === b.id);
    this.busy = null;
    if (a) { a.streaming = false; if (!a.text) a.error = 'cancelled'; this._update(a); }
    this._renderSend();
  }
  /** Earlier turns, shortened (the selected text itself is sent again as passages with every question). */
  _history(msgs) {
    const out = [];
    for (const m of msgs) {
      if (m.error || (m.role === 'assistant' && !m.text)) continue;
      const text = m.role === 'user' ? (m.text || tr('q_' + m.action)) : m.text;
      if (text) out.push({ role: m.role, text: text.replace(/\[(\d{1,2})\]/g, '').slice(0, m.role === 'user' ? 800 : 1600) });
    }
    return out.slice(-8);
  }

  /** Mode B: search the library on this device. Returns [{id, title, page, text}] — at most 12 − sel passages. */
  async _searchLibrary(query, selN) {
    const lib = this.c.library, kn = this.c.knowledge;
    if (!lib.active || !kn) return [];
    try {
      if (this.c.work && !this.c.work.loaded && this.c.work.load) await this.c.work.load();
      if (!kn.docs || !kn.docs.length) await kn.load();
      const allowed = (kn.docs || []).filter((d) => !kn._never(d));
      if (!allowed.length) return [];
      const r = K.searchLibrary(allowed, query, { limit: 30, perDoc: 2 });
      const slots = Math.max(0, 12 - selN);
      const picked = K.pickSources(r.hits, { budget: LIB_BUDGET, perDoc: 2, maxDocs: 4, max: Math.min(4, slots) });
      return picked.map((s) => { const d = allowed.find((x) => x.id === s.id) || {}; return { id: s.id, title: String(d.title || d.name || '?'), page: s.page || 0, text: s.text.slice(0, 2900) }; });
    } catch (_) { return []; }
  }

  // ------------------------------------------------------------------ answer tools
  async _convClick(e) {
    const b = e.target.closest('[data-t]'); if (!b) return;
    const el = b.closest('.asst-msg'); const m = el && this.conv.msgs.find((x) => x.id === el.dataset.id); if (!m) return;
    const t = b.dataset.t;
    if (t === 'read') this._read(m);
    else if (t === 'stopread') { SP.stop(); this._paused = null; this._update(m); }
    else if (t === 'speed') { const list = [0.75, 0.95, 1.15, 1.35]; this.rate = list[(list.indexOf(this.rate) + 1) % list.length] || 0.95; this.c.store.set('asst.rate', this.rate); const txt = m.text; SP.stop(); this._paused = null; this._startRead(m, txt); }
    else if (t === 'copy') this._copy(m.text);
    else if (t === 'share') this._share(m.text);
    else if (t === 'save') this.save();
  }
  _read(m) {
    if (SP.active() === m.id) {
      if (this._paused === m.id) { this._paused = null; SP.resume(); } else { this._paused = m.id; SP.pause(); }
      this._update(m); return;
    }
    this._startRead(m, m.text);
  }
  _startRead(m, text) {
    const plain = text.replace(/[#*_`>|]/g, ' ').replace(/\[(\d{1,2})\]/g, '');
    const r = SP.speak(plain, { id: m.id, rate: this.rate, onState: (s) => { if (s === 'done' || s === 'stopped' || s === 'error') this._paused = null; this._update(m); } });
    if (r === 'no-voice') {
      this.c.toast(tr('noVoice'), 8000);
      if (NB.hasNative) NB.send('tts', { op: 'settings' });
    } else if (r === 'unsupported') this.c.toast(tr('noSpeech'), 5000);
    this._update(m);
  }
  async _copy(text) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (_) { ok = NB.send('copy', { text }); }
    if (ok) this.c.toast(tr('copied'));
  }
  async _share(text) {
    try { if (navigator.share) { await navigator.share({ title: 'Chandy AI', text }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    this._copy(text);
  }

  // ------------------------------------------------------------------ voice input
  _voiceOK() { return NB.hasNative || !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
  async _voice() {
    const q = this.$('asst-q'), mic = this.$('asst-mic');
    const lang = getLang() === 'en' ? 'en-US' : 'km-KH';
    const put = (t) => { if (!t) return; q.value = (q.value ? q.value.trimEnd() + ' ' : '') + t; this._grow(); q.focus(); };
    if (NB.hasNative) {
      mic.classList.add('on');
      const r = await NB.request('stt', { lang }, 0);              // Android shows its own listening screen
      mic.classList.remove('on');
      if (r && r.text) put(String(r.text).slice(0, 2000)); else if (r && r.error && r.error !== 'cancelled') this.c.toast(tr('micNo'));
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    try {
      const rec = new SR(); rec.lang = lang; rec.interimResults = false; rec.maxAlternatives = 1;
      mic.classList.add('on'); q.placeholder = tr('listening');
      rec.onresult = (e) => put(e.results[0] && e.results[0][0] ? e.results[0][0].transcript : '');
      rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') this.c.toast(tr('micNo')); };
      rec.onend = () => { mic.classList.remove('on'); q.placeholder = tr('ph'); };
      rec.start();
    } catch (_) { mic.classList.remove('on'); this.c.toast(tr('micNo')); }
  }

  // ------------------------------------------------------------------ saving (only when he chooses)
  async save() {
    const c = this.conv;
    if (!c.msgs.some((m) => m.role === 'assistant' && m.text && !m.error)) { this.c.toast(tr('nothingToSave')); return; }
    const k = await this.c.actionSheet(tr('saveTitle'), [['doc', tr('saveDoc')], ['note', tr('saveNote')], ['file', tr('saveFile')], ['copy', tr('saveCopyAll')]]);
    if (!k) return;
    const text = conversationText(c, getLang());
    if (k === 'copy') { this._copy(text); return; }
    if (k === 'file') { this._download(text); return; }
    if (k === 'note') { this._saveNote(); return; }
    await this._saveDoc(text);
  }
  _title() {
    const c = this.conv;
    const u = c.msgs.find((m) => m.role === 'user');
    const q = u ? (u.text || tr('q_' + u.action)) : '';
    const s = c.selText.replace(/\s+/g, ' ').trim().slice(0, 50);
    return (`Chandy AI — ${q}${s ? ' · ' + s : ''}`).slice(0, 90);
  }
  _download(text) {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = this._fileName();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }
  _fileName() { const d = new Date(this.conv.at); const p = (n) => String(n).padStart(2, '0'); return `Chandy-AI-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.txt`; }
  _saveNote() {
    const n = this.c.notes; if (!n) return;
    const c = this.conv;
    let html = `<h3>${esc(this._title())}</h3><p><i>${esc(tr('fileSrcExt'))} · ${esc(new Date(c.at).toLocaleString())}</i></p><blockquote>${esc(c.selText.slice(0, 4000)).replace(/\n/g, '<br>')}</blockquote>`;
    for (const m of c.msgs) {
      if (m.error) continue;
      if (m.role === 'user') html += `<p><b>${esc(tr('fileQ'))}:</b> ${esc(m.text || tr('q_' + m.action))}</p>`;
      else if (m.text) html += renderMarkdown(m.text);
    }
    n.insertHtml(html);
    c.saved = true;
    this.c.toast(tr('savedNote'));
  }
  async _saveDoc(text) {
    const lib = this.c.library;
    if (!lib.active) { this.c.toast(tr('saveNeedLib'), 6000); return; }
    const folders = (lib.folders ? lib.folders() : []).filter(Boolean).sort();
    const laws = tr('saveLaws');
    const opts = [...new Set([tr('saveDefault'), laws, ...folders])];
    const projects = (this.c.work && this.c.work.loaded ? this.c.work.projects : []).filter((p) => !p.archived);
    const r = await this.c.dialog({
      title: tr('saveTitle'), ok: tr('save'), cancel: tr('cancel'),
      html: `<label class="asst-f">${esc(tr('saveTitleField'))}<input id="asst-sv-title" type="text" maxlength="120" value="${esc(this._title())}"></label>
        <label class="asst-f">${esc(tr('saveFolder'))}<select id="asst-sv-folder">${opts.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join('')}<option value="__new">${esc(tr('saveNewFolder'))}</option></select></label>
        <label class="asst-f" id="asst-sv-newrow" hidden>${esc(tr('saveNewName'))}<input id="asst-sv-new" type="text" maxlength="80"></label>
        ${projects.length ? `<label class="asst-f">${esc(tr('saveProject'))}<select id="asst-sv-proj"><option value="">${esc(tr('saveNoProject'))}</option>${projects.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>` : ''}`,
    });
    // (the dialog keeps its fields until the next dialog opens)
    if (!r.ok) return;
    const get = (id) => document.getElementById(id);
    let folder = get('asst-sv-folder') ? get('asst-sv-folder').value : tr('saveDefault');
    if (folder === '__new') folder = (get('asst-sv-new') && get('asst-sv-new').value.trim()) || tr('saveDefault');
    folder = folder.replace(/[\\/]+/g, '/').replace(/^\/+|\/+$/g, '').slice(0, 200) || tr('saveDefault');
    const title = ((get('asst-sv-title') && get('asst-sv-title').value.trim()) || this._title()).slice(0, 120);
    const pid = get('asst-sv-proj') ? get('asst-sv-proj').value : '';
    try {
      const name = this._fileName();
      const blob = new Blob([text], { type: 'text/plain' });
      const id = await lib.addDocument({ name, title, kind: 'txt', scan: false, folder, tags: ['Chandy AI'], pageCount: 0, openedAt: 0, imported: Date.now() },
        [{ name, type: 'text/plain', role: 'file', info: null, data: blob }], { quiet: true });
      if (!id) { this.c.toast(tr('saveFail')); return; }
      try { await lib.storeText(id, text, 'text', { pages: 0 }); } catch (_) { /* the text is read again later */ }
      if (pid && this.c.work && this.c.work.addDocs) { try { await this.c.work.addDocs(pid, [id]); } catch (_) { /* saved without the project */ } }
      if (this.c.syncSoon) this.c.syncSoon();
      this.conv.saved = true;
      this.c.toast(tr('saved', { f: folder }), 4000);
    } catch (_) { this.c.toast(tr('saveFail')); }
  }
}

// the "new folder" row appears when that option is chosen (the dialog's markup is plain HTML)
document.addEventListener('change', (e) => {
  if (e.target && e.target.id === 'asst-sv-folder') { const row = document.getElementById('asst-sv-newrow'); if (row) row.hidden = e.target.value !== '__new'; }
});
