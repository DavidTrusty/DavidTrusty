/**
 * Blocks → one self-contained HTML document: the in-app preview, and the PDF through the
 * browser's print dialog ("Save as PDF"). Same content and the same look as the Word document
 * (docx.ts): A4, 2.5 cm margins with 3 cm on the left, 12 pt body, the same headings and tables.
 *
 * Decisions (checked in headless Chromium 158 with a Khmer web font; not checked in Safari/WebKit
 * or on a phone):
 *
 *  JUSTIFY  `text-align: justify` alone only stretches the spaces, and Khmer has few of them, so a
 *           line ends up with one or two very wide gaps. With `text-justify: inter-character`
 *           Chromium shares the slack between character clusters (never inside one: subscripts
 *           and vowels stay attached), which is the same result as Word's "Thai distributed".
 *           It is applied only to paragraphs that contain Khmer (class `km`); Latin paragraphs
 *           keep ordinary word justification. A browser without `text-justify` falls back to
 *           plain `justify`: correct text, wider gaps.
 *
 *  BREAKS   Text goes through `breakKhmer` (zero-width spaces between words), so every engine
 *           wraps between words. `word-break: normal` + `overflow-wrap: break-word` leave Khmer
 *           clusters whole; nothing forces a break inside a word unless one unbroken string is
 *           wider than the line.
 *
 *  PAGE NO. `@page { @bottom-center { content: counter(page) } }` prints the page number in the
 *           bottom margin (Chromium 131+, Firefox). Where margin boxes are not supported (Safari,
 *           older Android WebView) the rule is ignored and the page prints without our number;
 *           the browser's own "headers and footers" print option can add one. There is no way to
 *           print a page counter from CSS in those browsers, so nothing is faked.
 *
 *  FONTS    'Khmer OS Siemreap' / 'Khmer OS Muol Light' when the device has them (same as Word),
 *           then the font passed as `fontUrl` (declared as 'Kantumruy Pro'), then other common
 *           Khmer fonts. Latin letters use Times New Roman as in the Word file.
 */
import type { Block } from './model';
import type { DocMeta } from './docx';
import { esc } from './escape';
import { breakKhmer, hasKhmer } from './khmerBreak';

export interface HtmlMeta extends DocMeta {
  /** URL (https:, data: or blob:) of a Khmer font to embed with @font-face, weight 400 */
  fontUrl?: string;
  /** optional bold face of the same font; without it the browser thickens the regular one */
  fontBoldUrl?: string;
}

export const KHMER_FONT_STACK = "'Khmer OS Siemreap','Kantumruy Pro','Noto Sans Khmer','Khmer OS'";

/** text → escaped HTML with Khmer word breaks; newlines become <br> */
function h(text: string): string {
  return esc(breakKhmer(text)).replace(/\n/g, '<br>');
}

/** class attribute: `km` switches on cluster justification */
function cls(base: string, text: string): string {
  return `class="${base}${hasKhmer(text) ? ' km' : ''}"`;
}

/** a string inside CSS double quotes */
function cssString(text: string): string {
  return text.replace(/[\\"]/g, '\\$&').replace(/[\n\r\f<>&]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `);
}

function cssUrl(url: string): string {
  return `url("${cssString(url)}")`;
}

function css(meta: HtmlMeta): string {
  const label = meta.pageLabel.trim();
  const pageContent = (label ? `"${cssString(label)} " ` : '') + 'counter(page)';
  const face = (url: string | undefined, weight: number) =>
    url ? `@font-face{font-family:'Kantumruy Pro';src:${cssUrl(url)};font-weight:${weight};font-style:normal;font-display:swap}\n` : '';
  const body = `'Times New Roman',${KHMER_FONT_STACK},serif`;
  return (
    face(meta.fontUrl, 400) +
    face(meta.fontBoldUrl, 700) +
    // Muol is a display face without a bold: declaring the local face for the whole 400–700 range
    // stops the browser from thickening it. Without Muol, headings are the body font in bold.
    `@font-face{font-family:'KL Heading';src:local('Khmer OS Muol Light'),local('KhmerOSMuolLight'),local('Khmer OS Muol');font-weight:400 700}
@page{size:A4;margin:25mm 25mm 25mm 30mm;@bottom-center{content:${pageContent};font-family:${body};font-size:10pt;color:#000}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;color:#000;background:#fff;font-family:${body};font-size:12pt;line-height:1.75;word-break:normal;overflow-wrap:break-word;line-break:auto;hyphens:manual;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@media screen{body{max-width:210mm;margin:0 auto;padding:12mm 8mm}}
p,ul,table,h1,h2{margin:0}
.just{text-align:justify}
.just.km{text-justify:inter-character}
.header{text-align:center;font-family:'KL Heading',${body};font-weight:700;line-height:1.9}
h1{font-family:'KL Heading',${body};font-size:14pt;font-weight:700;text-align:center;line-height:1.9;margin:6pt 0;page-break-after:avoid;break-after:avoid}
.badge{text-align:center;font-size:11pt;font-weight:700;color:#c00000;margin-bottom:10pt}
h2{font-family:'KL Heading',${body};font-size:12pt;font-weight:700;margin:14pt 0 4pt;page-break-after:avoid;break-after:avoid}
p.body{text-indent:12.5mm;margin-bottom:6pt}
p.note{color:#595959;margin-bottom:4pt}
ul{padding-left:12.5mm;list-style:disc}
li{margin-bottom:3pt;padding-left:0}
table{width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:6pt}
th,td{border:0.5pt solid #000;padding:3pt 5.4pt;vertical-align:top;text-align:left;font-weight:400}
th{background:#f2f2f2;font-weight:700}
thead th{text-align:center}
thead{display:table-header-group}
tr{page-break-inside:avoid;break-inside:avoid}
table.meta th{width:28%}
table.grid.c3 th:first-child{width:50%}
table.grid.c4 th:nth-child(1){width:32%}
table.grid.c4 th:nth-child(2){width:20%}
table.grid.c4 th:nth-child(3){width:18%}
.line{margin-bottom:4pt;padding-left:20mm;text-indent:-20mm;page-break-inside:avoid;break-inside:avoid}
.line .tm{display:inline-block;width:20mm;text-indent:0;font-size:10pt;color:#595959}
.line .sp{font-weight:700}
.line .sub{display:block;text-indent:0;font-size:10pt;color:#595959;line-height:1.5;margin:1pt 0 3pt}
.line .sub:not(.km){font-style:italic}
p.foot{margin-top:18pt;padding-top:6pt;border-top:0.5pt solid #808080;font-size:10pt;color:#595959}
`
  );
}

function blockHtml(b: Block, lang: 'km' | 'en'): string {
  switch (b.t) {
    case 'header':
      return `<div class="header">${h(b.text.split(/\r\n?|\n/).map((l) => l.trim()).filter(Boolean).join('\n'))}</div>`;
    case 'title':
      return `<h1>${h(b.text)}</h1>`;
    case 'badge':
      return `<p class="badge">${h(b.text)}</p>`;
    case 'meta':
      return `<table class="meta"><tbody>${b.rows.map(([k, v]) => `<tr><th scope="row">${h(k)}</th><td>${h(v)}</td></tr>`).join('')}</tbody></table>`;
    case 'h':
      return `<h2>${h(b.text)}</h2>`;
    case 'note':
      return `<p ${cls('note just', b.text)}>${h(b.text)}</p>`;
    case 'p':
      return `<p ${cls('body just', b.text)}>${h(b.text)}</p>`;
    case 'bullets':
      return `<ul>${b.items.map((i) => `<li ${cls('just', i)}>${h(i)}</li>`).join('')}</ul>`;
    case 'table': {
      const n = Math.max(1, b.head.length);
      const fit = (cells: string[]) => Array.from({ length: n }, (_, i) => cells[i] ?? '');
      return (
        `<table class="grid c${n}"><thead><tr>${fit(b.head).map((c) => `<th scope="col">${h(c)}</th>`).join('')}</tr></thead>` +
        `<tbody>${b.rows.map((r) => `<tr>${fit(r).map((c) => `<td>${h(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      );
    }
    case 'line': {
      const colon = lang === 'km' ? '\u17D6 ' : ': ';
      return (
        `<div ${cls(`line just${b.uncertain ? ' unclear' : ''}`, b.text)}><span class="tm">${h(b.time)}</span>` +
        (b.speaker ? `<span class="sp">${h(b.speaker + colon)}</span>` : '') +
        `<span class="tx">${h(b.text)}</span>` +
        (b.sub ? `<span ${cls('sub', b.sub)}>${h(b.sub)}</span>` : '') +
        `</div>`
      );
    }
    case 'footnote':
      return `<p ${cls('foot just', b.text)}>${h(b.text)}</p>`;
  }
}

/** Blocks → a complete HTML document (UTF-8). */
export function toHtml(blocks: Block[], meta: HtmlMeta): string {
  return (
    `<!DOCTYPE html>\n<html lang="${meta.lang === 'km' ? 'km' : 'en'}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(meta.title)}</title>\n` +
    `<style>\n${css(meta)}</style></head>\n<body>\n${blocks.map((b) => blockHtml(b, meta.lang)).join('\n')}\n</body></html>\n`
  );
}
