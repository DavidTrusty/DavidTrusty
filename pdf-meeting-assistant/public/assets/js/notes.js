// Meeting notes (កំណត់ត្រាកិច្ចប្រជុំ): a local rich-text notepad. Typing never
// calls the AI or the server. Notes autosave for the current session only
// (sessionStorage) and are saved permanently on the device only after the
// user explicitly agrees. Export to TXT or DOCX is generated on the device.

import { t } from './i18n.js';

const SESSION_KEY = 'mas.notes.session.v1';
const SAVED_KEY = 'mas.notes.saved.v1';
const ALLOWED = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'SPAN', 'H3', 'BLOCKQUOTE']);

const store = {
  get(area, k) { try { return area.getItem(k); } catch (_) { return null; } },
  set(area, k, v) { try { area.setItem(k, v); return true; } catch (_) { return false; } },
  del(area, k) { try { area.removeItem(k); } catch (_) { /* ignore */ } },
};
const ss = () => { try { return window.sessionStorage; } catch (_) { return null; } };
const ls = () => { try { return window.localStorage; } catch (_) { return null; } };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Keep only simple formatting tags (no attributes, scripts, styles or links). */
export function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const out = document.createElement('div');
  const walk = (src, dst) => {
    for (const n of src.childNodes) {
      if (n.nodeType === 3) { dst.appendChild(document.createTextNode(n.nodeValue)); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toUpperCase();
      if (tag === 'SCRIPT' || tag === 'STYLE') continue;
      if (!ALLOWED.has(tag)) { walk(n, dst); continue; }
      let el = document.createElement(tag === 'SPAN' ? 'span' : tag.toLowerCase());
      // keep bold/italic/underline expressed as inline styles (Safari)
      if (tag === 'SPAN' && n.getAttribute('style')) {
        const st = n.style;
        const wrap = [];
        if (st.fontWeight === 'bold' || +st.fontWeight >= 600) wrap.push('b');
        if (st.fontStyle === 'italic') wrap.push('i');
        if ((st.textDecoration || st.textDecorationLine || '').includes('underline')) wrap.push('u');
        if (wrap.length) {
          let inner = dst;
          for (const w of wrap) { const e = document.createElement(w); inner.appendChild(e); inner = e; }
          walk(n, inner);
          continue;
        }
      }
      dst.appendChild(el);
      walk(n, el);
    }
  };
  walk(doc.body.firstChild, out);
  return out.innerHTML;
}

export class Notes {
  constructor({ dialog, toast }) {
    this.dialog = dialog;
    this.toast = toast || (() => {});
    this.ed = document.getElementById('notes-editor');
    this.saveTimer = 0;
    this.ed.addEventListener('input', () => this._autosave());
    this.ed.addEventListener('paste', (e) => {
      // Paste as plain text only (no foreign formatting, scripts or images).
      e.preventDefault();
      const text = (e.clipboardData || window.clipboardData).getData('text/plain');
      document.execCommand('insertText', false, text);
    });
    this.ed.addEventListener('drop', (e) => e.preventDefault());
    document.getElementById('notes').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-cmd]');
      if (!b) return;
      this.command(b.dataset.cmd);
    });
    document.getElementById('notes-tools').addEventListener('pointerdown', (e) => {
      // keep the caret/selection in the editor when tapping a format button
      if (e.target.closest('button[data-cmd]') && ['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList', 'undo', 'redo'].includes(e.target.closest('button').dataset.cmd)) e.preventDefault();
    });
    this.load();
  }

  load() {
    const sess = ss() && store.get(ss(), SESSION_KEY);
    const saved = ls() && store.get(ls(), SAVED_KEY);
    let html = '';
    if (sess) html = sess;
    else if (saved) { try { html = JSON.parse(saved).html || ''; } catch (_) { html = ''; } }
    this.ed.innerHTML = sanitize(html);
    this._updateStatus();
  }

  get html() { return this.ed.innerHTML; }
  get isEmpty() { return !this.ed.textContent.trim(); }

  /**
   * v1.5: when the encrypted library is active the notes are saved there (see library.js);
   * otherwise they are kept for this browser session only.
   */
  setVaultMode(on) {
    this.vaultMode = !!on;
    if (on && ss()) store.del(ss(), SESSION_KEY);          // no unencrypted copy once the vault holds them
    const save = document.querySelector('#notes button[data-cmd="save"]');
    if (save) save.hidden = !!on;
    if (!on) this._updateStatus();
  }
  /** Replace the editor contents (restoring from the vault). */
  setHtml(html) { this.ed.innerHTML = sanitize(html || ''); }
  get cleanHtml() { return sanitize(this.ed.innerHTML); }

  _autosave() {
    if (this.vaultMode) { if (this.onChange) this.onChange(); return; }
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      if (ss()) store.set(ss(), SESSION_KEY, sanitize(this.ed.innerHTML));
      this._updateStatus();
    }, 400);
  }

  _updateStatus() {
    if (this.vaultMode) return;      // the library shows saving / saved / failed
    const saved = ls() && store.get(ls(), SAVED_KEY);
    let msg = t('notesSession');
    if (saved) { try { const s = JSON.parse(saved); msg = t('notesSavedAt', { time: new Date(s.at).toLocaleString() }); } catch (_) { /* ignore */ } }
    const el = document.getElementById('notes-status');
    if (el) el.textContent = msg;
    const del = document.getElementById('notes-forget');
    if (del) del.hidden = !saved;
  }

  focusEnd() {
    this.ed.focus();
    const r = document.createRange();
    r.selectNodeContents(this.ed);
    r.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }

  _selectionInEditor() {
    const sel = window.getSelection();
    return sel && sel.rangeCount && this.ed.contains(sel.getRangeAt(0).commonAncestorContainer);
  }

  /** Insert sanitized HTML at the caret (or at the end), undoably. */
  insertHtml(html) {
    if (!this._selectionInEditor()) this.focusEnd();
    const clean = sanitize(html);
    if (!document.execCommand('insertHTML', false, clean)) this.ed.insertAdjacentHTML('beforeend', clean);
    this._autosave();
  }

  /**
   * Add a document passage (and optionally an AI answer) with its reference.
   * @param {{ref:string, quote?:string, answerHtml?:string, simulated?:boolean}} item
   */
  addPassage(item) {
    let html = `<p><b>${esc(item.ref)}</b></p>`;
    if (item.quote) html += `<p>«${esc(item.quote)}»</p>`;
    if (item.answerHtml) html += item.answerHtml;
    html += '<p><br></p>';
    this.insertHtml(html);
  }

  async command(cmd) {
    if (['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList', 'undo', 'redo'].includes(cmd)) {
      if (!this._selectionInEditor() && cmd !== 'undo' && cmd !== 'redo') this.focusEnd();
      document.execCommand(cmd, false, null);
      this._autosave();
      return;
    }
    if (cmd === 'export-txt') return this.download(this.toText(), 'text/plain;charset=utf-8', 'txt');
    if (cmd === 'export-docx') return this.exportDocx();
    if (cmd === 'copy') return this.copyAll();
    if (cmd === 'save') return this.saveLocal();
    if (cmd === 'forget') return this.forgetLocal();
    if (cmd === 'clear') return this.clear();
  }

  async clear() {
    if (this.isEmpty) return;
    const r = await this.dialog({ title: t('notesClearTitle'), html: `<p>${esc(t('notesClearBody'))}</p>`, ok: t('clearConfirm'), danger: true });
    if (!r.ok) return;
    this.ed.innerHTML = '';
    if (ss()) store.del(ss(), SESSION_KEY);
    if (this.vaultMode && this.onChange) this.onChange();
    this._updateStatus();
  }

  async saveLocal() {
    if (this.onSaveRequest) return this.onSaveRequest();   // v1.5: switch on the encrypted library instead
    const r = await this.dialog({ title: t('notesSaveTitle'), html: t('notesSaveBody'), ok: t('notesSaveOk') });
    if (!r.ok) return;
    const ok = ls() && store.set(ls(), SAVED_KEY, JSON.stringify({ html: sanitize(this.ed.innerHTML), at: Date.now() }));
    this.toast(ok ? t('notesSavedOk') : t('notesSaveFailed'));
    this._updateStatus();
  }

  async forgetLocal() {
    const r = await this.dialog({ title: t('notesForgetTitle'), html: `<p>${esc(t('notesForgetBody'))}</p>`, ok: t('clearConfirm'), danger: true });
    if (!r.ok) return;
    if (ls()) store.del(ls(), SAVED_KEY);
    this._updateStatus();
  }

  /** Called on sign-out / wipe: forget the session copy (explicitly saved notes stay until deleted). */
  wipeSession() {
    if (ss()) store.del(ss(), SESSION_KEY);
    if (this.vaultMode) { this.ed.innerHTML = ''; return; }   // still safe in the vault
    const saved = ls() && store.get(ls(), SAVED_KEY);
    let html = '';
    if (saved) { try { html = JSON.parse(saved).html || ''; } catch (_) { html = ''; } }
    this.ed.innerHTML = sanitize(html);
    this._updateStatus();
  }

  async copyAll() {
    try { await navigator.clipboard.writeText(this.toText()); this.toast(t('notesCopied')); }
    catch (_) { this.toast(t('notesCopyFailed')); }
  }

  // ------------------------------------------------------------ export
  /** Structured blocks: [{type:'p'|'li', ordered, level, listId, runs:[{text,b,i,u,br}], heading}] */
  blocks() {
    const blocks = [];
    let listSeq = 0;
    const runsOf = (node, fmt, runs) => {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) { if (n.nodeValue) runs.push({ text: n.nodeValue.replace(/\u00a0/g, ' '), ...fmt }); continue; }
        if (n.nodeType !== 1) continue;
        const tag = n.tagName;
        if (tag === 'BR') { runs.push({ br: true }); continue; }
        if (tag === 'UL' || tag === 'OL') continue; // nested lists handled by caller
        const f = { ...fmt };
        if (tag === 'B' || tag === 'STRONG') f.b = true;
        if (tag === 'I' || tag === 'EM') f.i = true;
        if (tag === 'U') f.u = true;
        if (n.style) {
          if (n.style.fontWeight === 'bold' || +n.style.fontWeight >= 600) f.b = true;
          if (n.style.fontStyle === 'italic') f.i = true;
          if ((n.style.textDecoration || '').includes('underline')) f.u = true;
        }
        runsOf(n, f, runs);
      }
      return runs;
    };
    const list = (el, level) => {
      const ordered = el.tagName === 'OL';
      const listId = ++listSeq;
      for (const li of el.children) {
        if (li.tagName !== 'LI') continue;
        blocks.push({ type: 'li', ordered, level, listId, runs: runsOf(li, {}, []) });
        for (const sub of li.children) if (sub.tagName === 'UL' || sub.tagName === 'OL') list(sub, Math.min(level + 1, 2));
      }
    };
    let loose = [];
    const flush = () => { if (loose.length) { blocks.push({ type: 'p', runs: loose }); loose = []; } };
    for (const n of this.ed.childNodes) {
      if (n.nodeType === 3) { if (n.nodeValue.trim()) loose.push({ text: n.nodeValue }); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      if (tag === 'UL' || tag === 'OL') { flush(); list(n, 0); continue; }
      if (tag === 'P' || tag === 'DIV' || tag === 'H3' || tag === 'BLOCKQUOTE') {
        flush();
        const inner = n.querySelector(':scope > ul, :scope > ol');
        blocks.push({ type: 'p', heading: tag === 'H3', runs: runsOf(n, tag === 'H3' ? { b: true } : {}, []) });
        if (inner) list(inner, 0);
        continue;
      }
      if (tag === 'BR') { flush(); blocks.push({ type: 'p', runs: [] }); continue; }
      loose.push(...runsOf(n, {}, []));
    }
    flush();
    // drop trailing empty paragraphs
    while (blocks.length && !blocks[blocks.length - 1].runs.some((r) => r.text && r.text.trim())) blocks.pop();
    return blocks;
  }

  toText() {
    const counters = new Map();
    const lines = [t('notesTitle'), new Date().toLocaleString(), ''];
    for (const b of this.blocks()) {
      const text = b.runs.map((r) => (r.br ? '\n' : r.text)).join('');
      if (b.type === 'li') {
        const n = (counters.get(b.listId) || 0) + 1;
        counters.set(b.listId, n);
        lines.push('   '.repeat(b.level) + (b.ordered ? `${n}. ` : '• ') + text);
      } else {
        lines.push(text);
      }
    }
    // UTF-8 BOM + CRLF so Windows Notepad shows Khmer correctly
    return '\ufeff' + lines.join('\r\n');
  }

  async download(data, type, ext) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const d = new Date();
    const name = `${t('notesFile')}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.${ext}`;
    // Optional host save hook (used only by the standalone preview, whose viewer blocks plain downloads).
    if (typeof globalThis.__masSaveFile === 'function') {
      try { if (await globalThis.__masSaveFile(blob, name)) { this.toast(t('notesExported')); return; } } catch (_) { return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    this.toast(t('notesExported'));
  }

  async exportDocx() {
    const { JSZip } = await import('./doclibs.js').then((m) => m.load());
    const blob = await buildDocx(JSZip, this.blocks(), t('notesTitle'));
    this.download(blob, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx');
  }
}

// ------------------------------------------------------------------ DOCX writer
const x = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const KH_FONT = 'Khmer OS Siemreap';

function runXml(r, size) {
  if (r.br) return '<w:r><w:br/></w:r>';
  const pr = [`<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="${KH_FONT}"/>`];
  if (r.b) pr.push('<w:b/><w:bCs/>');
  if (r.i) pr.push('<w:i/><w:iCs/>');
  if (r.u) pr.push('<w:u w:val="single"/>');
  if (size) pr.push(`<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`);
  pr.push('<w:lang w:val="en-US" w:bidi="km-KH"/>');
  return `<w:r><w:rPr>${pr.join('')}</w:rPr><w:t xml:space="preserve">${x(r.text)}</w:t></w:r>`;
}

/** Build a .docx (Office Open XML) with Khmer-aware fonts and real Word lists. */
export async function buildDocx(JSZip, blocks, title) {
  const nums = [];        // ordered list instances (each restarts at 1)
  const numIdFor = new Map();
  const body = [];
  body.push(`<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>${runXml({ text: title, b: true }, 32)}</w:p>`);
  body.push(`<w:p>${runXml({ text: new Date().toLocaleString() }, 20)}</w:p>`);
  for (const b of blocks) {
    let ppr = '';
    if (b.type === 'li') {
      let numId = 1; // bullets share numId 1
      if (b.ordered) {
        if (!numIdFor.has(b.listId)) { numIdFor.set(b.listId, 2 + nums.length); nums.push(b.listId); }
        numId = numIdFor.get(b.listId);
      }
      ppr = `<w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${b.level}"/><w:numId w:val="${numId}"/></w:numPr></w:pPr>`;
    }
    body.push(`<w:p>${ppr}${b.runs.map((r) => runXml(r, b.heading ? 28 : 0)).join('')}</w:p>`);
  }
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const lvl = (i, fmt, text) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr>${fmt === 'bullet' ? '<w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/></w:rPr>' : ''}</w:lvl>`;
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}>
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${[0, 1, 2].map((i) => lvl(i, 'bullet', '\uF0B7')).join('')}</w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${[0, 1, 2].map((i) => lvl(i, i === 1 ? 'lowerLetter' : 'decimal', `%${i + 1}.`)).join('')}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
${nums.map((_, k) => `<w:num w:numId="${2 + k}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('\n')}
</w:numbering>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="${KH_FONT}"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="km-KH"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="14284B"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/><w:ind w:left="720"/></w:pPr></w:style>
</w:styles>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`);
  zip.file('word/document.xml', doc);
  zip.file('word/styles.xml', styles);
  zip.file('word/numbering.xml', numbering);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
