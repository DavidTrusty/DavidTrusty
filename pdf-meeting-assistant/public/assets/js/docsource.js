// Universal document support (v1.3). Everything here runs on the device:
// no conversion service, no upload. Each format is turned into one of
//   {type:'pdf',   data}                         → PDF.js (existing viewer path)
//   {type:'html',  pages:[{el, w, h}], cleanup}  → paginated HTML pages (Word, ODT, RTF, TXT, DOC)
//   {type:'image', pages:[{bitmap, w, h, name}]} → photographs / scans as pages
// so that drawing, AI answers, search and navigation work the same for all.

import { load, decodeHeic } from './doclibs.js';

export const ACCEPT = '.pdf,.docx,.doc,.odt,.rtf,.txt,.text,.md,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/vnd.oasis.opendocument.text,application/rtf,text/rtf,text/plain,image/*';
export const A4_W = 794;    // CSS px at 96 dpi (21 cm)
export const A4_H = 1123;   // 29.7 cm

const head = async (file, n = 64) => new Uint8Array(await file.slice(0, n).arrayBuffer());
const startsWith = (b, sig, off = 0) => sig.every((v, i) => b[off + i] === v);
const ascii = (b, from, to) => String.fromCharCode(...b.slice(from, to));

/** Detect the real file type from its bytes (falls back to the extension). */
export async function detect(file) {
  const b = await head(file, 4096);
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ascii(b, 0, 1024).includes('%PDF-')) return 'pdf';
  if (startsWith(b, [0xFF, 0xD8, 0xFF])) return 'image';
  if (startsWith(b, [0x89, 0x50, 0x4E, 0x47])) return 'image';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'image';
  if (ascii(b, 4, 8) === 'ftyp' && /heic|heix|hevc|heim|heis|hevm|mif1|msf1|avif/.test(ascii(b, 8, 32))) return /avif/.test(ascii(b, 8, 12)) ? 'image' : 'heic';
  if (startsWith(b, [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])) return 'doc';
  if (ascii(b, 0, 5) === '{\\rtf') return 'rtf';
  if (startsWith(b, [0x50, 0x4B, 0x03, 0x04])) {
    const s = ascii(b, 0, 4096);
    if (s.includes('mimetypeapplication/vnd.oasis.opendocument.text')) return 'odt';
    if (s.includes('word/') || s.includes('[Content_Types].xml') || ext === 'docx') return 'docx';
    if (ext === 'odt') return 'odt';
    return 'zip';
  }
  if (['heic', 'heif'].includes(ext)) return 'heic';
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return 'image';
  // Plain text: UTF-8/UTF-16 without binary bytes
  const hasNull = b.slice(0, 1024).some((v, i) => v === 0 && !(b[0] === 0xFF && b[1] === 0xFE) && !(b[0] === 0xFE && b[1] === 0xFF));
  if (!hasNull || ['txt', 'text', 'md'].includes(ext)) return 'txt';
  return 'unknown';
}

// ------------------------------------------------------------------ measuring host & pagination
function host() {
  const h = document.createElement('div');
  h.className = 'doc-measure';
  document.body.appendChild(h);
  return h;
}

function cssPx(v) {
  if (!v) return 0;
  const m = String(v).match(/^([\d.]+)(px|pt|cm|mm|in)?$/);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  return { px: n, pt: n * 96 / 72, cm: n * 96 / 2.54, mm: n * 96 / 25.4, in: n * 96 }[m[2] || 'px'];
}

async function settle(el) {
  try { await document.fonts.load('16px "Noto Sans Khmer"', 'កខគ'); } catch (_) { /* ignore */ }
  try { await document.fonts.ready; } catch (_) { /* ignore */ }
  await Promise.all([...el.querySelectorAll('img')].map((i) => (i.complete ? null : (i.decode ? i.decode().catch(() => {}) : null))));
}

/**
 * Split each <section> (one per page size / explicit break) into A4-like pages
 * of the section's height, moving block elements; tables split by rows.
 */
export async function paginate(wrapper, measure) {
  await settle(wrapper);
  const pages = [];
  const sections = [...wrapper.children].filter((e) => e.tagName === 'SECTION');
  for (const sec of sections) {
    const W = sec.offsetWidth || A4_W;
    const H = cssPx(sec.style.minHeight) || cssPx(sec.dataset.pageHeight) || Math.round(W * 1.4142);
    const header = sec.querySelector(':scope > header');
    const footer = sec.querySelector(':scope > footer');
    const article = sec.querySelector(':scope > article') || sec;
    const blocks = [...article.childNodes].filter((n) => n.nodeType === 1 || (n.nodeType === 3 && n.nodeValue.trim()));
    const newPage = () => {
      const wrap = document.createElement('div');
      wrap.className = wrapper.className + ' page-shell';
      const s = sec.cloneNode(false);
      s.style.minHeight = H + 'px';
      s.style.height = 'auto';
      s.style.overflow = 'visible';
      s.style.display = 'block';
      if (header) s.appendChild(header.cloneNode(true));
      const art = article === sec ? document.createElement('article') : article.cloneNode(false);
      s.appendChild(art);
      if (footer) s.appendChild(footer.cloneNode(true));
      wrap.appendChild(s);
      measure.appendChild(wrap);
      return { wrap, s, art };
    };
    const over = (p) => p.s.offsetHeight > H + 1;
    let page = newPage();
    const finish = (p) => { pages.push({ el: p.wrap, w: W, h: Math.max(H, p.s.offsetHeight) }); };
    for (const b of blocks) {
      page.art.appendChild(b);
      if (!over(page)) continue;
      if (page.art.childNodes.length > 1) {
        page.art.removeChild(b);
        finish(page);
        page = newPage();
        page.art.appendChild(b);
      }
      if (over(page) && b.tagName === 'TABLE') page = splitTable(b, page, newPage, over, finish);
    }
    finish(page);
  }
  return pages;
}

function splitTable(tbl, page, newPage, over, finish) {
  const body = tbl.tBodies[0];
  if (!body || body.rows.length < 2) return page;
  const rows = [...body.rows];
  const shell = () => {
    const t = tbl.cloneNode(false);
    for (const c of tbl.children) if (c.tagName === 'COLGROUP' || c.tagName === 'THEAD' || c.tagName === 'CAPTION') t.appendChild(c.cloneNode(true));
    const tb = body.cloneNode(false);
    t.appendChild(tb);
    return { t, tb };
  };
  page.art.removeChild(tbl);
  let cur = shell();
  page.art.appendChild(cur.t);
  for (const r of rows) {
    cur.tb.appendChild(r);
    if (over(page) && cur.tb.rows.length > 1) {
      cur.tb.removeChild(r);
      finish(page);
      page = newPage();
      cur = shell();
      page.art.appendChild(cur.t);
      cur.tb.appendChild(r);
    }
  }
  return page;
}

// ------------------------------------------------------------------ simple HTML document shell
function shell(cls = 'udoc', size = {}) {
  const wrapper = document.createElement('div');
  wrapper.className = `docx-wrapper ${cls}`;
  const sec = document.createElement('section');
  sec.className = 'docx';
  const W = size.w || A4_W, H = size.h || A4_H;
  sec.style.width = W + 'px';
  sec.style.minHeight = H + 'px';
  const m = size.margin || { t: 76, r: 76, b: 76, l: 90 };
  sec.style.padding = `${m.t}px ${m.r}px ${m.b}px ${m.l}px`;
  sec.style.boxSizing = 'border-box';
  const art = document.createElement('article');
  sec.appendChild(art);
  wrapper.appendChild(sec);
  return { wrapper, art };
}

const escHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// v1.9 QA: converted documents are reference material, never active content. Whatever a converter produced,
// this removes elements that can run, load or submit anything, every on… handler, and links or sources that
// are not plain web, mail, page-internal or embedded-picture addresses. The CSP already blocks script; this
// keeps such markup out of the page altogether.
const DROP_TAGS = new Set(['SCRIPT', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'APPLET', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'LINK', 'META', 'BASE', 'NOSCRIPT', 'PORTAL']);
export function sanitizeTree(root) {
  const all = root.querySelectorAll ? [...root.querySelectorAll('*')] : [];
  for (const el of all) {
    if (DROP_TAGS.has(el.tagName.toUpperCase())) { el.remove(); continue; }
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase(), v = a.value.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
      if (n.startsWith('on') || n === 'formaction' || n === 'srcdoc' || n === 'srcset') { el.removeAttribute(a.name); continue; }
      if (n === 'href' || n === 'xlink:href') {
        // inside SVG, href points at shapes/pictures: allow page-internal and embedded pictures only
        const ok = /^(https?:|mailto:|tel:|#)/.test(v) || (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' && /^data:image\/(png|jpe?g|gif|webp|bmp);/.test(v));
        if (!ok) el.removeAttribute(a.name);
      } else if (n === 'src' || n === 'poster' || n === 'background' || n === 'action') {
        if (!/^(data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);|blob:)/.test(v)) el.removeAttribute(a.name);
      }
    }
    if (el.tagName === 'A' && el.hasAttribute('href')) { el.setAttribute('rel', 'noopener noreferrer'); el.setAttribute('target', '_blank'); }
  }
  return root;
}

// ------------------------------------------------------------------ converters
async function fromDocx(buf, measure, styleHost) {
  const { renderAsync } = await load();
  const box = document.createElement('div');
  measure.appendChild(box);
  await renderAsync(buf, box, styleHost, {
    className: 'docx', inWrapper: true, ignoreWidth: false, ignoreHeight: false, ignoreFonts: false,
    breakPages: true, ignoreLastRenderedPageBreak: true, renderHeaders: true, renderFooters: true,
    renderFootnotes: true, renderEndnotes: true, useBase64URL: true, experimental: false, trimXmlDeclaration: true,
  });
  const wrapper = box.querySelector('.docx-wrapper');
  if (!wrapper) throw new Error('docx_render');
  sanitizeTree(wrapper);
  const pages = await paginate(wrapper, measure);
  box.remove();
  return pages;
}

export function decodeText(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (_) { return new TextDecoder('windows-1252').decode(b); }
}

export function textToHtml(text) {
  return text.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => p.trim() ? `<p>${escHtml(p).replace(/\n/g, '<br>')}</p>` : '').join('');
}

async function fromHtml(html, measure, cls, size) {
  const { wrapper, art } = shell(cls, size);
  // parsed in an inert template first (no picture loads, nothing runs), cleaned, then placed
  const tpl = document.createElement('template');
  tpl.innerHTML = html || '<p></p>';
  sanitizeTree(tpl.content);
  art.appendChild(tpl.content);
  measure.appendChild(wrapper);
  const pages = await paginate(wrapper, measure);
  wrapper.remove();
  return pages;
}

// ---- RTF → HTML (text, paragraphs, bold/italic/underline, Unicode, simple tables, PNG/JPEG pictures)
export function rtfToHtml(rtf) {
  let i = 0;
  const out = [];
  const stack = [];
  let st = { b: false, i: false, u: false, skip: false, uc: 1 };
  let para = [], row = null, cell = [];
  let inTable = false;
  const destSkip = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'fldinst', 'bkmkstart', 'bkmkend', 'object', 'filetbl', 'revtbl', 'mmathPr', 'pgdsctbl']);
  // Consecutive characters with the same formatting form one run (keeps Khmer clusters intact).
  let run = '', runFmt = '';
  const flushRun = () => {
    if (!run) return;
    let h = escHtml(run);
    const [b, it, u] = runFmt.split('');
    if (u === '1') h = `<u>${h}</u>`;
    if (it === '1') h = `<i>${h}</i>`;
    if (b === '1') h = `<b>${h}</b>`;
    (inTable ? cell : para).push(h);
    run = '';
  };
  const span = (txt) => {
    if (!txt) return;
    const f = (st.b ? '1' : '0') + (st.i ? '1' : '0') + (st.u ? '1' : '0');
    if (f !== runFmt) { flushRun(); runFmt = f; }
    run += txt;
  };
  let pict = null;
  const endPara = () => {
    flushRun();
    if (inTable) { cell.push('<br>'); return; }
    out.push(`<p>${para.join('') || '<br>'}</p>`);
    para = [];
  };
  let bytes = [];
  const flushBytes = () => { if (bytes.length) { span(new TextDecoder('windows-1252').decode(new Uint8Array(bytes))); bytes = []; } };
  while (i < rtf.length) {
    const c = rtf[i];
    if (c === '{') { flushBytes(); stack.push({ ...st, pict }); i++; continue; }
    if (c === '}') {
      flushBytes();
      if (pict && pict.hex && !(stack.length && stack[stack.length - 1].pict === pict)) {
        const hex = pict.hex.replace(/[^0-9a-f]/gi, '');
        if (hex.length > 100 && pict.type) {
          const bin = new Uint8Array(hex.length / 2);
          for (let k = 0; k < bin.length; k++) bin[k] = parseInt(hex.substr(k * 2, 2), 16);
          let b64 = '';
          for (let k = 0; k < bin.length; k += 0x8000) b64 += String.fromCharCode.apply(null, bin.subarray(k, k + 0x8000));
          flushRun();
          (inTable ? cell : para).push(`<img src="data:image/${pict.type};base64,${btoa(b64)}" style="max-width:100%">`);
        }
      }
      const prev = stack.pop() || st;
      pict = prev.pict;
      st = { b: prev.b, i: prev.i, u: prev.u, skip: prev.skip, uc: prev.uc };
      i++;
      continue;
    }
    if (c === '\\') {
      const n = rtf[i + 1];
      if (n === '\\' || n === '{' || n === '}') { flushBytes(); if (!st.skip) span(n); i += 2; continue; }
      if (n === '\'') { if (!st.skip) bytes.push(parseInt(rtf.substr(i + 2, 2), 16)); i += 4; continue; }
      if (n === '*') { st.skip = true; i += 2; continue; }
      if (n === '~') { flushBytes(); if (!st.skip) span('\u00a0'); i += 2; continue; }
      if (n === '\n' || n === '\r') { flushBytes(); if (!st.skip) endPara(); i += 2; continue; }
      const m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i + 1, i + 40));
      if (!m) { i += 2; continue; }
      i += 1 + m[0].length;
      const word = m[1], arg = m[2] !== undefined ? parseInt(m[2], 10) : null;
      flushBytes();
      if (destSkip.has(word)) { st.skip = true; continue; }
      if (word === 'pict') { pict = { type: '', hex: '' }; st.skip = true; continue; }
      if (pict && (word === 'pngblip' || word === 'jpegblip')) { pict.type = word === 'pngblip' ? 'png' : 'jpeg'; continue; }
      if (st.skip) continue;
      switch (word) {
        case 'par': endPara(); break;
        case 'line': flushRun(); (inTable ? cell : para).push('<br>'); break;
        case 'tab': span('\t'); break;
        case 'b': st.b = arg !== 0; break;
        case 'i': st.i = arg !== 0; break;
        case 'ul': st.u = arg !== 0; break;
        case 'ulnone': st.u = false; break;
        case 'plain': st.b = st.i = st.u = false; break;
        case 'uc': st.uc = arg || 0; break;
        case 'u': {
          span(String.fromCharCode(arg < 0 ? arg + 65536 : arg));
          // skip the ANSI fallback characters
          let k = st.uc;
          while (k > 0 && i < rtf.length) {
            if (rtf[i] === '\\' && rtf[i + 1] === '\'') i += 4; else if (rtf[i] === '{' || rtf[i] === '}') break; else i++;
            k--;
          }
          break;
        }
        case 'trowd': if (!inTable) { flushRun(); if (para.length) endPara(); inTable = true; row = []; out.push('<table class="udoc-table"><tbody>'); } else if (!row) row = []; break;
        case 'cell': flushRun(); row = row || []; row.push(`<td>${cell.join('')}</td>`); cell = []; break;
        case 'row': out.push(`<tr>${(row || []).join('')}</tr>`); row = null; break;
        case 'pard': if (inTable && !row) { out.push('</tbody></table>'); inTable = false; } break;
        case 'page': if (para.length) endPara(); break;
        default: break;
      }
      continue;
    }
    if (c === '\r' || c === '\n') { i++; continue; }
    if (pict && st.skip) { pict.hex += c; i++; continue; }
    flushBytes();
    if (!st.skip) span(c);
    i++;
  }
  flushBytes();
  flushRun();
  if (inTable) out.push('</tbody></table>');
  if (para.length) endPara();
  return out.join('');
}

// ---- ODT → HTML (paragraphs, headings, lists, tables, bold/italic/underline/size/alignment, images)
const safeSize = (v) => (/^\d{1,3}(\.\d{1,3})?(pt|px|em|rem|%|cm|mm|in)$/.test(v || '') ? v : '');
const safeAlign = (v) => (['left', 'right', 'center', 'justify', 'start', 'end'].includes(v) ? v : '');
async function odtToHtml(buf) {
  const { JSZip } = await load();
  const zip = await JSZip.loadAsync(buf);
  const content = await zip.file('content.xml').async('string');
  const stylesXml = zip.file('styles.xml') ? await zip.file('styles.xml').async('string') : '';
  const P = new DOMParser();
  const cdoc = P.parseFromString(content, 'application/xml');
  const sdoc = stylesXml ? P.parseFromString(stylesXml, 'application/xml') : null;
  const NS = { style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0', fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0', text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0', table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0', draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0', xlink: 'http://www.w3.org/1999/xlink', svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0' };
  const styles = new Map();
  const readStyles = (doc) => {
    if (!doc) return;
    for (const s of doc.getElementsByTagNameNS(NS.style, 'style')) {
      const name = s.getAttributeNS(NS.style, 'name');
      const tp = s.getElementsByTagNameNS(NS.style, 'text-properties')[0];
      const pp = s.getElementsByTagNameNS(NS.style, 'paragraph-properties')[0];
      styles.set(name, {
        parent: s.getAttributeNS(NS.style, 'parent-style-name'),
        b: tp && /bold|[6-9]00/.test(tp.getAttributeNS(NS.fo, 'font-weight') || ''),
        i: tp && tp.getAttributeNS(NS.fo, 'font-style') === 'italic',
        u: tp && (tp.getAttributeNS(NS.style, 'text-underline-style') || 'none') !== 'none',
        // v1.9 QA: only well-formed values reach the generated HTML (a crafted file cannot break out of style="…")
        size: tp && safeSize(tp.getAttributeNS(NS.fo, 'font-size')),
        align: pp && safeAlign(pp.getAttributeNS(NS.fo, 'text-align')),
      });
    }
  };
  readStyles(sdoc);
  readStyles(cdoc);
  const resolve = (name) => {
    const r = {};
    let s = styles.get(name), guard = 0;
    const chain = [];
    while (s && guard++ < 10) { chain.unshift(s); s = styles.get(s.parent); }
    for (const c of chain) for (const k of ['b', 'i', 'u', 'size', 'align']) if (c[k]) r[k] = c[k];
    return r;
  };
  // page size
  let size = {};
  const pl = sdoc && sdoc.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0];
  if (pl) {
    const g = (a) => cssPx(pl.getAttributeNS(NS.fo, a));
    size = { w: Math.round(g('page-width')) || A4_W, h: Math.round(g('page-height')) || A4_H, margin: { t: g('margin-top') || 76, r: g('margin-right') || 76, b: g('margin-bottom') || 76, l: g('margin-left') || 90 } };
  }
  const images = new Map();
  for (const f of Object.keys(zip.files)) if (/^Pictures\//.test(f)) images.set(f, f);
  const imgData = async (href) => {
    const f = zip.file(href);
    if (!f) return '';
    const ext = String(href).split('.').pop().toLowerCase();
    const type = ({ jpg: 'jpeg', jpeg: 'jpeg', png: 'png', gif: 'gif', webp: 'webp', bmp: 'bmp' })[ext];
    if (!type) return '';   // v1.9 QA: unknown picture types are left out rather than written into the HTML
    return `data:image/${type};base64,${await f.async('base64')}`;
  };
  const inline = async (node) => {
    let h = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { h += escHtml(n.nodeValue); continue; }
      if (n.nodeType !== 1) continue;
      const ln = n.localName;
      if (ln === 's') { h += '\u00a0'.repeat(parseInt(n.getAttributeNS(NS.text, 'c') || '1', 10)); continue; }
      if (ln === 'tab') { h += '\u00a0\u00a0\u00a0\u00a0'; continue; }
      if (ln === 'line-break') { h += '<br>'; continue; }
      if (ln === 'span' || ln === 'a') {
        const st = resolve(n.getAttributeNS(NS.text, 'style-name'));
        let inner = await inline(n);
        if (st.u) inner = `<u>${inner}</u>`;
        if (st.i) inner = `<i>${inner}</i>`;
        if (st.b) inner = `<b>${inner}</b>`;
        if (st.size) inner = `<span style="font-size:${escHtml(st.size)}">${inner}</span>`;
        h += inner;
        continue;
      }
      if (ln === 'frame') {
        const img = n.getElementsByTagNameNS(NS.draw, 'image')[0];
        if (img) {
          const src = await imgData(img.getAttributeNS(NS.xlink, 'href'));
          const w = cssPx(n.getAttributeNS(NS.svg, 'width')), hh = cssPx(n.getAttributeNS(NS.svg, 'height'));
          if (src) h += `<img src="${src}" style="max-width:100%;${w ? `width:${Math.round(w)}px;` : ''}${hh ? `height:auto;` : ''}">`;
        }
        continue;
      }
      h += await inline(n);
    }
    return h;
  };
  const block = async (node) => {
    let h = '';
    for (const n of node.childNodes) {
      if (n.nodeType !== 1) continue;
      const ln = n.localName;
      if (ln === 'p' || ln === 'h') {
        const st = resolve(n.getAttributeNS(NS.text, 'style-name'));
        const css = [];
        if (st.align) css.push(`text-align:${({ start: 'left', end: 'right' })[st.align] || st.align}`);
        if (st.size && ln === 'p') css.push(`font-size:${st.size}`);
        let inner = await inline(n);
        if (st.b && ln === 'p') inner = `<b>${inner}</b>`;
        if (st.i) inner = `<i>${inner}</i>`;
        const tag = ln === 'h' ? `h${Math.min(6, parseInt(n.getAttributeNS(NS.text, 'outline-level') || '1', 10))}` : 'p';
        h += `<${tag}${css.length ? ` style="${css.join(';')}"` : ''}>${inner || '<br>'}</${tag}>`;
      } else if (ln === 'list') {
        const numbered = /Numbering|WWNum|L\d|Num/i.test(n.getAttributeNS(NS.text, 'style-name') || '') && !/Bullet/i.test(n.getAttributeNS(NS.text, 'style-name') || '');
        h += `<${numbered ? 'ol' : 'ul'}>`;
        for (const li of n.childNodes) if (li.nodeType === 1 && li.localName === 'list-item') h += `<li>${await block(li)}</li>`;
        h += `</${numbered ? 'ol' : 'ul'}>`;
      } else if (ln === 'table') {
        h += '<table class="udoc-table"><tbody>';
        for (const r of n.getElementsByTagNameNS(NS.table, 'table-row')) {
          h += '<tr>';
          for (const c of r.childNodes) {
            if (c.nodeType !== 1 || c.localName !== 'table-cell') continue;
            const span = c.getAttributeNS(NS.table, 'number-columns-spanned');
            h += `<td${span ? ` colspan="${+span}"` : ''}>${await block(c)}</td>`;
          }
          h += '</tr>';
        }
        h += '</tbody></table>';
      } else if (ln === 'section' || ln === 'text' || ln === 'body') {
        h += await block(n);
      }
    }
    return h;
  };
  const body = cdoc.getElementsByTagNameNS('urn:oasis:names:tc:opendocument:xmlns:office:1.0', 'text')[0];
  return { html: body ? await block(body) : '', size };
}

// ---- Legacy Word .doc → plain paragraphs (text only; formatting is not preserved)
export async function docToText(buf) {
  const { CFB } = await load();
  const cfb = CFB.read(new Uint8Array(buf), { type: 'array' });
  const get = (name) => { const e = CFB.find(cfb, name); return e && e.content ? new Uint8Array(e.content) : null; };
  const wd = get('WordDocument');
  if (!wd) throw new Error('doc_not_word');
  const dv = new DataView(wd.buffer, wd.byteOffset, wd.byteLength);
  const flags = dv.getUint16(0x0A, true);
  if (flags & 0x0100) throw new Error('doc_encrypted');
  const table = get((flags & 0x0200) ? '1Table' : '0Table');
  if (!table) throw new Error('doc_no_table');
  const fcClx = dv.getUint32(0x01A2, true), lcbClx = dv.getUint32(0x01A6, true);
  const tv = new DataView(table.buffer, table.byteOffset, table.byteLength);
  let p = fcClx;
  const end = fcClx + lcbClx;
  while (p < end && table[p] === 0x01) p += 3 + tv.getUint16(p + 1, true); // skip Prc
  if (table[p] !== 0x02) throw new Error('doc_no_pieces');
  const lcb = tv.getUint32(p + 1, true);
  const plc = p + 5;
  const n = (lcb - 4) / 12;
  let text = '';
  for (let k = 0; k < n; k++) {
    const cpStart = tv.getUint32(plc + k * 4, true), cpEnd = tv.getUint32(plc + (k + 1) * 4, true);
    const pcd = plc + (n + 1) * 4 + k * 8;
    let fc = tv.getUint32(pcd + 2, true);
    const compressed = (fc & 0x40000000) !== 0;
    const len = cpEnd - cpStart;
    if (compressed) {
      fc = (fc & ~0x40000000) / 2;
      text += new TextDecoder('windows-1252').decode(wd.subarray(fc, fc + len));
    } else {
      text += new TextDecoder('utf-16le').decode(wd.subarray(fc, fc + len * 2));
    }
  }
  // Strip field codes (keep field results), map Word control characters.
  text = text.replace(/\u0013[^\u0014\u0015]*\u0014/g, '').replace(/\u0013[^\u0015]*\u0015/g, '').replace(/[\u0014\u0015]/g, '');
  text = text.replace(/\u0007/g, '\t').replace(/\u000b/g, '\n').replace(/\u000c/g, '\r').replace(/[\u0001-\u0006\u0008]/g, '');
  return text;
}

export function docTextToHtml(text) {
  return text.split('\r').map((p) => {
    const t = p.replace(/\s+$/, '');
    if (!t) return '<p><br></p>';
    if (t.includes('\t')) return `<p class="udoc-cells">${t.split('\t').filter(Boolean).map((c) => `<span>${escHtml(c)}</span>`).join('')}</p>`;
    return `<p>${escHtml(t).replace(/\n/g, '<br>')}</p>`;
  }).join('');
}

// ------------------------------------------------------------------ images
export async function decodeImage(file, kind) {
  let blob = file;
  if (kind === 'heic') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) { /* Safari may decode natively; else convert */ }
    // Android Chrome cannot decode HEIC: decode on the device with libheif (WebAssembly) in a worker.
    const r = await decodeHeic(await file.arrayBuffer());
    return await createImageBitmap(new ImageData(new Uint8ClampedArray(r.data), r.w, r.h));
  }
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (_) { /* fall back to <img> */ }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return await createImageBitmap(img);
  } finally { URL.revokeObjectURL(url); }
}

/** Decode, rotate (0/90/180/270) and cap image size to keep memory in check on phones. */
export async function prepareImage(file, rotate = 0, maxSide = 2200) {
  const kind = await detect(file);
  const bmp = await decodeImage(file, kind);
  const rot = ((rotate % 360) + 360) % 360;
  const sw = bmp.width, sh = bmp.height;
  const k = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const c = document.createElement('canvas');
  const swap = rot === 90 || rot === 270;
  c.width = swap ? h : w;
  c.height = swap ? w : h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  bmp.close && bmp.close();
  const out = await createImageBitmap(c);
  c.width = c.height = 0;
  return { bitmap: out, w: A4_W, h: Math.round(A4_W * out.height / out.width), name: file.name };
}

/** Small thumbnail (data URL) for the arrange dialog. */
export async function thumbnail(file, rotate = 0) {
  const { bitmap } = await prepareImage(file, rotate, 360);
  const c = document.createElement('canvas');
  c.width = bitmap.width; c.height = bitmap.height;
  c.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close && bitmap.close();
  const url = c.toDataURL('image/jpeg', 0.7);
  c.width = c.height = 0;
  return url;
}

// ------------------------------------------------------------------ main entry
/**
 * Prepare a single non-image document for the viewer.
 * @returns {Promise<{type:'pdf', data} | {type:'html', pages, cleanup, note?}>}
 */
export async function prepareDocument(file, kind) {
  if (kind === 'pdf') return { type: 'pdf', data: await file.arrayBuffer() };
  const measure = host();
  const styleHost = document.createElement('div');
  styleHost.className = 'doc-styles';
  document.body.appendChild(styleHost);
  const cleanup = () => { styleHost.remove(); measure.remove(); };
  try {
    const buf = await file.arrayBuffer();
    let pages, note = '';
    if (kind === 'docx') pages = await fromDocx(buf, measure, styleHost);
    else if (kind === 'odt') { const r = await odtToHtml(buf); pages = await fromHtml(r.html, measure, 'udoc', r.size); }
    else if (kind === 'rtf') pages = await fromHtml(rtfToHtml(new TextDecoder('latin1').decode(new Uint8Array(buf))), measure, 'udoc');
    else if (kind === 'doc') { pages = await fromHtml(docTextToHtml(await docToText(buf)), measure, 'udoc'); note = 'doc_text_only'; }
    else if (kind === 'txt') pages = await fromHtml(textToHtml(decodeText(buf)), measure, 'udoc udoc-txt');
    else throw new Error('unsupported');
    if (!pages.length) throw new Error('empty');
    return { type: 'html', pages, cleanup, note };
  } catch (e) {
    cleanup();
    throw e;
  }
}
