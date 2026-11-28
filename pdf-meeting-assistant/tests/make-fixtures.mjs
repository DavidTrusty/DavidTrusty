// Generates TEST PDFs: Khmer Unicode text PDF, scanned (image-only) PDF and a long PDF.
// Content is an original, fictional draft used only for testing.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname);
const fontDir = path.resolve(here, '../public/assets/fonts');
const font = (w) => `data:font/woff2;base64,${fs.readFileSync(path.join(fontDir, `noto-sans-khmer-khmer-${w}-normal.woff2`)).toString('base64')}`;

const articles = [
  ['ជំពូកទី ១', 'បទប្បញ្ញត្តិទូទៅ'],
  ['មាត្រា ១.-', 'អនុក្រឹត្យនេះមានគោលបំណងកំណត់នីតិវិធី និងយន្តការសម្រាប់ការគ្រប់គ្រង ការរក្សាទុក និងការផ្លាស់ប្តូរឯកសាររដ្ឋបាលជាទម្រង់អេឡិចត្រូនិក នៅក្នុងក្រសួង ស្ថាប័ន និងរដ្ឋបាលថ្នាក់ក្រោមជាតិ ដើម្បីពង្រឹងប្រសិទ្ធភាព តម្លាភាព និងគណនេយ្យភាពនៃការផ្តល់សេវាសាធារណៈ។'],
  ['មាត្រា ២.-', 'អនុក្រឹត្យនេះមានវិសាលភាពអនុវត្តចំពោះគ្រប់ក្រសួង ស្ថាប័នសាធារណៈ និងរដ្ឋបាលថ្នាក់ក្រោមជាតិ ដែលបង្កើត ទទួល ឬរក្សាទុកឯកសាររដ្ឋបាល។ ឯកសារដែលចាត់ថ្នាក់ជាការសម្ងាត់ជាតិ ត្រូវអនុវត្តតាមបទប្បញ្ញត្តិដាច់ដោយឡែក។'],
  ['ជំពូកទី ២', 'ការគ្រប់គ្រងឯកសារអេឡិចត្រូនិក'],
  ['មាត្រា ៣.-', 'ក្រសួង ស្ថាប័ន ត្រូវរៀបចំប្រព័ន្ធគ្រប់គ្រងឯកសារអេឡិចត្រូនិក ដែលមានសុវត្ថិភាព និងអាចតាមដានបាន។ ឯកសារនីមួយៗត្រូវមានលេខសម្គាល់ កាលបរិច្ឆេទ និងឈ្មោះមន្ត្រីទទួលបន្ទុក។'],
  ['មាត្រា ៤.-', 'ឯកសារអេឡិចត្រូនិកដែលបានចុះហត្ថលេខាឌីជីថលស្របតាមច្បាប់ មានតម្លៃគតិយុត្តស្មើនឹងឯកសារក្រដាសដែលមានហត្ថលេខា និងត្រាផ្លូវការ។'],
  ['មាត្រា ៥.-', 'ក្រសួង ស្ថាប័ន ត្រូវរៀបចំរបាយការណ៍ប្រចាំឆ្នាំស្តីពីការអនុវត្តប្រព័ន្ធគ្រប់គ្រងឯកសារអេឡិចត្រូនិក ហើយដាក់ជូនទីស្តីការគណៈរដ្ឋមន្ត្រី យ៉ាងយឺតបំផុតត្រឹមថ្ងៃទី៣១ ខែមីនា នៃឆ្នាំបន្ទាប់។ របាយការណ៍ត្រូវបញ្ជាក់អំពីចំនួនឯកសារ បញ្ហាប្រឈម និងវិធានការកែលម្អ។'],
  ['មាត្រា ៦.-', 'រយៈពេលរក្សាទុកឯកសាររដ្ឋបាលអេឡិចត្រូនិក ត្រូវមានយ៉ាងតិច ១០ (ដប់) ឆ្នាំ គិតចាប់ពីថ្ងៃបញ្ចប់កិច្ចការ លើកលែងតែមានច្បាប់ដាច់ដោយឡែកកំណត់ផ្សេងពីនេះ។ ការបំផ្លាញឯកសារមុនកាលកំណត់ ត្រូវមានការអនុញ្ញាតជាលាយលក្ខណ៍អក្សរពីប្រធានស្ថាប័ន។'],
  ['ជំពូកទី ៣', 'សុវត្ថិភាព និងការការពារទិន្នន័យ'],
  ['មាត្រា ៧.-', 'មន្ត្រីរាជការដែលមានសិទ្ធិចូលប្រើប្រាស់ប្រព័ន្ធ ត្រូវរក្សាការសម្ងាត់នៃពាក្យសម្ងាត់ និងមិនត្រូវផ្តល់សិទ្ធិនេះដល់អ្នកដទៃឡើយ។ ការចូលប្រើប្រាស់ទាំងអស់ត្រូវបានកត់ត្រាទុកក្នុងបញ្ជីតាមដាន។'],
  ['មាត្រា ៨.-', 'ក្នុងករណីមានការលេចធ្លាយ ឬការចូលប្រើប្រាស់ដោយគ្មានការអនុញ្ញាត ស្ថាប័នពាក់ព័ន្ធត្រូវរាយការណ៍ទៅអាជ្ញាធរមានសមត្ថកិច្ចក្នុងរយៈពេល ៧២ (ចិតសិបពីរ) ម៉ោង គិតចាប់ពីពេលដឹងអំពីហេតុការណ៍។'],
  ['ជំពូកទី ៤', 'ទោសប្បញ្ញត្តិ'],
  ['មាត្រា ៩.-', 'មន្ត្រីរាជការណាដែលល្មើសនឹងបទប្បញ្ញត្តិនៃមាត្រា ៧ និងមាត្រា ៨ នៃអនុក្រឹត្យនេះ ត្រូវទទួលទណ្ឌកម្មវិន័យតាមលក្ខន្តិកៈមន្ត្រីរាជការស៊ីវិល ដោយមិនរាប់បញ្ចូលការទទួលខុសត្រូវព្រហ្មទណ្ឌ ប្រសិនបើមាន។'],
  ['ជំពូកទី ៥', 'អវសានប្បញ្ញត្តិ'],
  ['មាត្រា ១០.-', 'រដ្ឋមន្ត្រីទទួលបន្ទុកទីស្តីការគណៈរដ្ឋមន្ត្រី រដ្ឋមន្ត្រីក្រសួងប្រៃសណីយ៍ និងទូរគមនាគមន៍ និងប្រធានស្ថាប័នពាក់ព័ន្ធ ត្រូវទទួលបន្ទុកអនុវត្តអនុក្រឹត្យនេះ តាមភារកិច្ចរៀងៗខ្លួន ចាប់ពីថ្ងៃចុះហត្ថលេខាតទៅ។'],
];

function body(repeat = 1) {
  let html = `<div class="head">ព្រះរាជាណាចក្រកម្ពុជា<br>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
  <h1>សេចក្តីព្រាងអនុក្រឹត្យ<br>ស្តីពី ការគ្រប់គ្រងឯកសាររដ្ឋបាលអេឡិចត្រូនិក</h1>
  <p class="note">(ឯកសារសាកល្បងសម្រាប់តេស្តកម្មវិធី — មិនមែនជាឯកសារផ្លូវការ)</p>`;
  const kh = (n) => String(n).replace(/[0-9]/g, (d) => '០១២៣៤៥៦៧៨៩'[+d]);
  let art = 0, chap = 0;
  for (let r = 0; r < repeat; r++) {
    for (const [h, t] of articles) {
      if (h.startsWith('ជំពូក')) html += `<h2>ជំពូកទី ${kh(++chap)}<br>${t}</h2>`;
      else html += `<p><b>មាត្រា ${kh(++art)}.-</b> ${t}</p>`;
    }
  }
  return html;
}
const css = `@font-face{font-family:K;src:url(${font(400)})}@font-face{font-family:K;font-weight:700;src:url(${font(700)})}
body{font-family:K;font-size:15px;line-height:2.0;margin:0;color:#000}
.head{text-align:center;font-weight:700;margin-bottom:24px}
h1{text-align:center;font-size:19px;line-height:1.9}
h2{text-align:center;font-size:16px;margin:22px 0 8px}
p{text-align:justify;margin:0 0 12px;text-indent:36px}.note{text-align:center;text-indent:0;color:#555;font-size:12px}`;

const browser = await chromium.launch();
const page = await browser.newPage();
const out = path.join(here, 'fixtures');
const make = async (file, repeat) => {
  await page.setContent(`<html><head><meta charset="utf-8"><style>${css}</style></head><body>${body(repeat)}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: path.join(out, file), format: 'A4', margin: { top: '22mm', bottom: '22mm', left: '24mm', right: '20mm' } });
};
await make('khmer-draft-subdecree.pdf', 1);
await make('khmer-long.pdf', 90);
// Scanned / text-layer versions: screenshot each A4 page of the text layout and record line geometry.
async function shots(prefix, repeat) {
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.setContent(`<html><head><meta charset="utf-8"><style>${css} body{padding:80px 76px 80px 90px}</style></head><body>${body(repeat)}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  const lines = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('.head, h1, h2, p')) {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let cur = null;
      while (w.nextNode()) {
        const node = w.currentNode;
        for (let i = 0; i < node.length; i++) {
          const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1);
          const rc = r.getClientRects()[0];
          if (!rc) continue;
          const y0 = rc.top + scrollY, y1 = rc.bottom + scrollY;
          const combining = /[\u17B4-\u17D3\u17DD]/.test(node.data[i]);
        if (!cur || (y0 > cur.y1 - 4 && !combining)) { cur = { x0: rc.left, x1: rc.right, y0, y1, text: '' }; out.push(cur); }
          cur.text += node.data[i];
          cur.x0 = Math.min(cur.x0, rc.left); cur.x1 = Math.max(cur.x1, rc.right);
          cur.y0 = Math.min(cur.y0, y0); cur.y1 = Math.max(cur.y1, y1);
        }
      }
    }
    return out.filter((l) => l.text.trim());
  });
  fs.writeFileSync(path.join(out, `${prefix}-lines.json`), JSON.stringify(lines));
  let i = 0;
  for (let y = 0; y < total; y += 1123) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.screenshot({ path: path.join(out, `${prefix}-${i++}.png`), clip: { x: 0, y: 0, width: 794, height: 1123 } });
  }
  console.log(prefix, 'pages:', i);
}
await shots('scan', 1);
if (process.argv.includes('--long')) await shots('long', 90);
await browser.close();
