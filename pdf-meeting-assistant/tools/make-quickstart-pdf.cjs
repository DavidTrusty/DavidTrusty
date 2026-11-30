// Renders docs/QUICK-START-KM.md to a printable A4 PDF with the bundled Khmer font.
// Usage: node tools/make-quickstart-pdf.cjs   (needs Playwright's Chromium)
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const md = fs.readFileSync(path.join(root, 'docs', 'QUICK-START-KM.md'), 'utf8');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
let html = '', list = null, table = null;
const close = () => { if (list) { html += `</${list}>`; list = null; } if (table) { html += '</tbody></table>'; table = null; } };
for (const line of md.split('\n')) {
  let m;
  if (/^\|[-| ]+\|$/.test(line)) continue;
  if ((m = line.match(/^\|(.+)\|$/))) { const cells = m[1].split('|').map((c) => inline(c.trim())); if (!table) { if (list) close(); html += '<table><thead><tr>' + cells.map((c) => `<th>${c}</th>`).join('') + '</tr></thead><tbody>'; table = true; } else html += '<tr>' + cells.map((c) => `<td>${c}</td>`).join('') + '</tr>'; continue; }
  if ((m = line.match(/^(\d+)\. (.*)$/))) { if (list !== 'ol') { close(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[2])}</li>`; continue; }
  if ((m = line.match(/^\s*- (.*)$/))) { if (list !== 'ul' && !/^\s+-/.test(line)) { close(); html += '<ul>'; list = 'ul'; } html += /^\s+-/.test(line) ? `<div class="sub">◦ ${inline(m[1])}</div>` : `<li>${inline(m[1])}</li>`; continue; }
  close();
  if ((m = line.match(/^# (.*)$/))) html += `<h1>${inline(m[1])}</h1>`;
  else if ((m = line.match(/^## (.*)$/))) html += `<h2>${inline(m[1])}</h2>`;
  else if ((m = line.match(/^> (.*)$/))) html += `<blockquote>${inline(m[1])}</blockquote>`;
  else if (/^---$/.test(line)) html += '<hr>';
  else if (line.trim()) html += `<p>${inline(line)}</p>`;
}
close();
const font = (w) => fs.readFileSync(path.join(root, 'public/assets/fonts', `noto-sans-khmer-khmer-${w}-normal.woff2`)).toString('base64');
const page = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:K;font-weight:400;src:url(data:font/woff2;base64,${font(400)})}
@font-face{font-family:K;font-weight:700;src:url(data:font/woff2;base64,${font(700)})}
body{font-family:K,sans-serif;font-size:13.5pt;line-height:1.75;color:#1a2333;margin:0}
h1{font-size:21pt;color:#14284b;margin:0 0 6pt;border-bottom:2pt solid #14284b;padding-bottom:4pt}
h2{font-size:15.5pt;color:#14284b;margin:13pt 0 3pt;break-after:avoid}
p{margin:3pt 0} ol,ul{margin:3pt 0;padding-left:22pt} li{margin:1.5pt 0} div.sub{margin:1pt 0 1pt 14pt}
table{border-collapse:collapse;width:100%;margin:4pt 0;break-inside:avoid} th,td{border:1pt solid #c9d1de;padding:4pt 7pt;text-align:left;vertical-align:top} th{background:#e8eef8}
blockquote{margin:5pt 0;padding:5pt 9pt;background:#f3f6fb;border-left:3pt solid #2d5196} code{background:#eef1f5;padding:0 3pt;border-radius:3pt} hr{border:0;border-top:1pt solid #c9d1de;margin:10pt 0}
</style>${html}`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent(page, { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  const out = path.join(root, 'docs', 'QUICK-START-KM.pdf');
  await p.pdf({ path: out, format: 'A4', margin: { top: '14mm', bottom: '14mm', left: '15mm', right: '15mm' } });
  await p.setViewportSize({ width: 800, height: 1100 }); await p.screenshot({ path: '/tmp/claude-0/shots/quickstart.png' });
  await b.close(); console.log(out, Math.round(fs.statSync(out).size / 1024) + ' KB');
})();
