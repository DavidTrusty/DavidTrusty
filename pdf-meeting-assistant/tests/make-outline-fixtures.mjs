// TEST-ONLY: generates government-style Khmer documents with KNOWN headings for the v1.6
// heading-detection tests. Original fictional content. Output (tests/fixtures/outline):
//   <name>.html         source layout          <name>-lines.json  line geometry + style
//   <name>-truth.json   the expected outline   <name>-N.png       page images (for the PDF)
// Then tests/make-outline-fixtures.py turns them into PDFs with a correct text layer.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname);
const out = path.join(here, 'fixtures', 'outline');
const fontDir = path.resolve(here, '../public/assets/fonts');
const font = (w) => `data:font/woff2;base64,${fs.readFileSync(path.join(fontDir, `noto-sans-khmer-khmer-${w}-normal.woff2`)).toString('base64')}`;
const kh = (n) => String(n).replace(/[0-9]/g, (d) => '០១២៣៤៥៦៧៨៩'[+d]);

const S = [
  'ក្រសួង ស្ថាប័ន ត្រូវរៀបចំផែនការសកម្មភាពប្រចាំឆ្នាំ ដោយផ្អែកលើអាទិភាពនៃគោលនយោបាយរបស់រាជរដ្ឋាភិបាល និងធនធានដែលមាន។',
  'ការអនុវត្តត្រូវធ្វើឡើងប្រកបដោយតម្លាភាព គណនេយ្យភាព និងប្រសិទ្ធភាព ដើម្បីធានាបាននូវគុណភាពនៃសេវាសាធារណៈ។',
  'អង្គភាពជំនាញត្រូវសហការជាមួយរដ្ឋបាលថ្នាក់ក្រោមជាតិ ក្នុងការប្រមូលទិន្នន័យ វិភាគ និងរាយការណ៍ជាប្រចាំ។',
  'របាយការណ៍វឌ្ឍនភាពត្រូវដាក់ជូនថ្នាក់ដឹកនាំពិនិត្យ និងសម្រេច រៀងរាល់ត្រីមាស យ៉ាងយឺតបំផុតត្រឹមថ្ងៃទី១៥ នៃខែបន្ទាប់។',
  'មន្ត្រីទទួលបន្ទុកត្រូវរក្សាការសម្ងាត់នៃឯកសារ និងព័ត៌មានដែលខ្លួនទទួលបានក្នុងពេលបំពេញភារកិច្ច ស្របតាមច្បាប់ជាធរមាន។',
  'ថវិកាសម្រាប់ការអនុវត្តត្រូវបានបែងចែកតាមកម្មវិធី និងអនុកម្មវិធី ហើយត្រូវប្រើប្រាស់ឱ្យចំគោលដៅដែលបានកំណត់។',
  'ក្នុងករណីមានការលំបាក ឬបញ្ហាប្រឈម អង្គភាពត្រូវរាយការណ៍ជាបន្ទាន់ ព្រមទាំងស្នើវិធានការដោះស្រាយសមស្រប។',
  'ការពង្រឹងសមត្ថភាពមន្ត្រីរាជការ គឺជាកត្តាគន្លឹះក្នុងការធានានិរន្តរភាពនៃកំណែទម្រង់រដ្ឋបាលសាធារណៈ។',
];
let si = 0;
const para = (n = 3) => ({ t: 'p', text: Array.from({ length: n }, () => S[si++ % S.length]).join(' ') });
const H = (lv, num, title, cls = '') => ({ t: 'h', lv, num, title, cls });
const list = (items, style = 'kh') => ({ t: 'list', items, style });
const bullets = (items) => ({ t: 'bul', items });
const table = (rows) => ({ t: 'table', rows });

// ---------------------------------------------------------------- document A: guideline, Khmer nested numbering, bold headings
const docA = {
  name: 'guideline', header: 'ក្រសួងមុខងារសាធារណៈ — សេចក្តីណែនាំលេខ ០១២ មស.សណន', footer: true,
  css: '.h{font-weight:700} .h1{font-size:16px;margin-top:18px} .h2,.h3{margin-top:12px}',
  blocks: [
    { t: 'raw', html: '<div class="motto">ព្រះរាជាណាចក្រកម្ពុជា<br>ជាតិ សាសនា ព្រះមហាក្សត្រ</div><div class="org">ក្រសួងមុខងារសាធារណៈ<br>លេខ៖ ០១២ មស.សណន</div><div class="date">រាជធានីភ្នំពេញ ថ្ងៃទី១៥ ខែវិច្ឆិកា ឆ្នាំ២០២៦</div>' },
    H(0, '', 'សេចក្តីណែនាំ ស្តីពី នីតិវិធីនៃការរៀបចំ និងការតាមដានផែនការសកម្មភាពប្រចាំឆ្នាំ របស់ក្រសួង ស្ថាប័ន', 'title'),
    H(1, '១.', 'សេចក្តីផ្តើម'), para(3),
    H(2, '១.១.', 'គោលបំណង'), para(2),
    list(['កំណត់នីតិវិធីរួមសម្រាប់គ្រប់អង្គភាព', 'ពង្រឹងការសម្របសម្រួលរវាងក្រសួង ស្ថាប័ន', 'ធានាការប្រើប្រាស់ធនធានប្រកបដោយប្រសិទ្ធភាព']),
    H(2, '១.២.', 'សារៈសំខាន់'), para(3),
    H(1, '២.', 'វិសាលភាព'), para(2),
    H(2, '២.១.', 'តួនាទី និងភារកិច្ច'), para(2),
    H(3, '២.១.១.', 'ការអនុវត្ត'), para(3),
    list(['អង្គភាពផែនការត្រូវរៀបចំសេចក្តីព្រាងផែនការ ហើយដាក់ជូនថ្នាក់ដឹកនាំពិនិត្យ និងសម្រេច មុនដំណាច់ខែធ្នូ។', 'អង្គភាពហិរញ្ញវត្ថុត្រូវពិនិត្យលទ្ធភាពថវិកា និងផ្តល់យោបល់ជាលាយលក្ខណ៍អក្សរ។', 'អង្គភាពជំនាញនីមួយៗត្រូវចាត់តាំងមន្ត្រីបង្គោលម្នាក់ សម្រាប់ការសម្របសម្រួល។']),
    H(3, '២.១.២.', 'ការទទួលខុសត្រូវ'), para(2),
    H(2, '២.២.', 'ទំនាក់ទំនងរវាងក្រសួង ស្ថាប័ន រដ្ឋបាលថ្នាក់ក្រោមជាតិ និងដៃគូអភិវឌ្ឍន៍ ក្នុងការរៀបចំ និងអនុវត្តផែនការសកម្មភាព'), para(3),
    table([['ល.រ', 'អង្គភាព', 'ភារកិច្ច', 'កាលកំណត់'], ['១', 'នាយកដ្ឋានផែនការ', 'រៀបចំសេចក្តីព្រាង', 'ខែតុលា'], ['២', 'នាយកដ្ឋានហិរញ្ញវត្ថុ', 'ពិនិត្យថវិកា', 'ខែវិច្ឆិកា'], ['៣', 'អគ្គលេខាធិការដ្ឋាន', 'ដាក់ជូនអនុម័ត', 'ខែធ្នូ']]),
    H(1, '៣.', 'យន្តការអនុវត្ត'), para(3),
    H(2, '៣.១.', 'គណៈកម្មការដឹកនាំ'), para(3), bullets(['ប្រធាន៖ រដ្ឋលេខាធិការទទួលបន្ទុក', 'អនុប្រធាន៖ អគ្គលេខាធិការ', 'សមាជិក៖ ប្រធាននាយកដ្ឋានពាក់ព័ន្ធ']),
    H(2, '៣.២.', 'ក្រុមការងារបច្ចេកទេស'), para(4),
    H(2, '៣.៣.', 'ការរាយការណ៍'), para(2),
    list(['របាយការណ៍ប្រចាំខែ', 'របាយការណ៍ប្រចាំត្រីមាស', 'របាយការណ៍ប្រចាំឆ្នាំ']),
    H(1, '៤.', 'ការត្រួតពិនិត្យ និងវាយតម្លៃ'), para(3),
    H(2, '៤.១.', 'សូចនាករ'), para(3),
    H(2, '៤.២.', 'ការវាយតម្លៃពាក់កណ្តាលឆ្នាំ'), para(3),
    { t: 'raw', html: '<p class="fn">១ យោងតាមអនុក្រឹត្យលេខ ៨១ អនក្រ.បក ចុះថ្ងៃទី២០ ខែមិថុនា ឆ្នាំ២០២២។</p>' },
    H(1, '៥.', 'សេចក្តីសន្និដ្ឋាន'), para(3),
    { t: 'raw', html: '<div class="sign">ថ្ងៃព្រហស្បតិ៍ ៨កើត ខែមិគសិរ ឆ្នាំមមី<br>រដ្ឋមន្ត្រី</div>' },
  ],
};
// ---------------------------------------------------------------- document B: report, Roman / Arabic / Khmer letters / Latin letters; numbered headings NOT bold
const docB = {
  name: 'report', header: 'របាយការណ៍បូកសរុបការងារប្រចាំឆ្នាំ ២០២៦', footer: true,
  css: '.h0,.hr,.hu{font-weight:700} .hr{font-size:16px;margin-top:20px} .h{margin-top:14px} .hu{margin-top:16px}',
  blocks: [
    { t: 'raw', html: '<div class="motto">ព្រះរាជាណាចក្រកម្ពុជា<br>ជាតិ សាសនា ព្រះមហាក្សត្រ</div><div class="org">ក្រសួងផែនការ<br>នាយកដ្ឋានស្ថិតិ</div>' },
    H(0, '', 'របាយការណ៍ បូកសរុបលទ្ធផលការងារប្រចាំឆ្នាំ ២០២៦ និងទិសដៅការងារឆ្នាំ ២០២៧', 'title'),
    H(1, 'I.', 'សាវតារ និងបរិបទ', 'hr'), para(3),
    H(2, '1.', 'ស្ថានភាពទូទៅ'), para(3),
    H(3, '1.1', 'ធនធានមនុស្ស'), para(2),
    H(3, '1.2', 'ធនធានហិរញ្ញវត្ថុ'), para(3),
    H(2, '2.', 'បញ្ហាប្រឈម'), para(2),
    list(['កង្វះមន្ត្រីជំនាញ', 'ឧបករណ៍បច្ចេកទេសមានកម្រិត', 'ការសម្របសម្រួលនៅមិនទាន់រលូន'], 'ar'),
    H(1, 'II.', 'លទ្ធផលសម្រេចបាន', 'hr'), para(2),
    H(2, 'ក.', 'ការងាររដ្ឋបាល'), para(3),
    H(2, 'ខ.', 'ការងារបច្ចេកទេស'), para(3),
    table([['ល.រ', 'សូចនាករ', 'គោលដៅ', 'សម្រេចបាន'], ['1', 'វគ្គបណ្តុះបណ្តាល', '12', '11'], ['2', 'របាយការណ៍ស្ថិតិ', '4', '4'], ['3', 'ការចុះត្រួតពិនិត្យ', '24', '19']]),
    H(2, 'គ.', 'កិច្ចសហប្រតិបត្តិការអន្តរជាតិ'), para(3),
    H(1, 'III.', 'ការវាយតម្លៃ', 'hr'), para(3),
    H(2, 'A.', 'ចំណុចខ្លាំង'), para(2), bullets(['មានការគាំទ្រពីថ្នាក់ដឹកនាំ', 'មន្ត្រីមានឆន្ទៈខ្ពស់']),
    H(2, 'B.', 'ចំណុចខ្សោយ'), para(2),
    H(1, 'IV.', 'ទិសដៅការងារឆ្នាំ ២០២៧', 'hr'), para(2),
    list(['បន្តពង្រឹងសមត្ថភាពមន្ត្រី តាមរយៈវគ្គបណ្តុះបណ្តាលក្នុង និងក្រៅប្រទេស។', 'ធ្វើទំនើបកម្មប្រព័ន្ធគ្រប់គ្រងទិន្នន័យ ដើម្បីឆ្លើយតបនឹងតម្រូវការអ្នកប្រើប្រាស់។', 'ពង្រីកកិច្ចសហការជាមួយដៃគូអភិវឌ្ឍន៍ និងវិស័យឯកជន។'], 'ar'),
    para(2),
    H(1, '', 'សេចក្តីសន្និដ្ឋាន', 'hu'), para(3),
    H(1, '', 'អនុសាសន៍', 'hu'), para(2),
    { t: 'raw', html: '<div class="sign">រាជធានីភ្នំពេញ ថ្ងៃទី៣០ ខែធ្នូ ឆ្នាំ២០២៦<br>ប្រធាននាយកដ្ឋាន</div>' },
  ],
};
// ---------------------------------------------------------------- document C: long law-style document with chapters, articles and numbered sub-sections
function docC() {
  const blocks = [{ t: 'raw', html: '<div class="motto">ព្រះរាជាណាចក្រកម្ពុជា<br>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>' }, H(0, '', 'សេចក្តីព្រាងច្បាប់ ស្តីពី ការគ្រប់គ្រងរដ្ឋបាលសាធារណៈ', 'title')];
  const names = ['បទប្បញ្ញត្តិទូទៅ', 'អង្គការចាត់តាំង', 'សិទ្ធិ និងកាតព្វកិច្ច', 'នីតិវិធីរដ្ឋបាល', 'ការត្រួតពិនិត្យ', 'ហិរញ្ញវត្ថុ', 'វិន័យ', 'ទោសប្បញ្ញត្តិ'];
  let art = 0;
  for (let c = 1; c <= 125; c++) {
    blocks.push({ t: 'chap', lv: 1, num: `ជំពូកទី ${kh(c)}`, title: `${names[c % names.length]} (${kh(c)})` });
    for (let s = 1; s <= 2; s++) {
      blocks.push({ t: 'chap', lv: 2, num: `ផ្នែកទី ${kh(s)}`, title: s === 1 ? 'គោលការណ៍' : 'វិធានអនុវត្ត' });
      for (let a = 0; a < 5; a++) {
        art++;
        blocks.push({ t: 'art', lv: 3, num: `មាត្រា ${kh(art)}.-`, text: S[(art * 3) % S.length] + ' ' + S[(art * 5 + 1) % S.length] + ' ' + S[(art + 2) % S.length] });
        if (a === 2) blocks.push(list(['ស្នើសុំជាលាយលក្ខណ៍អក្សរ។', 'ពិនិត្យ និងផ្តល់យោបល់។', 'សម្រេច និងជូនដំណឹង។']));
      }
    }
  }
  return { name: 'law-long', header: 'សេចក្តីព្រាងច្បាប់ ស្តីពី ការគ្រប់គ្រងរដ្ឋបាលសាធារណៈ', footer: true, css: '.chap{text-align:center;font-weight:700;margin:16px 0 6px}', blocks };
}

// ---------------------------------------------------------------- document D (held-out, harder): circular with PLAIN numbered headings
// (not bold, same size), numbered paragraphs, a reference list, lettered sub-points that are NOT headings, a heading at a page end.
const docD = {
  name: 'circular', header: 'សារាចរលេខ ០៧ សរ — ទីស្តីការគណៈរដ្ឋមន្ត្រី', footer: true,
  css: '.h{margin-top:14px} .hb{font-weight:700;margin-top:16px}',
  blocks: [
    { t: 'raw', html: '<div class="motto">ព្រះរាជាណាចក្រកម្ពុជា<br>ជាតិ សាសនា ព្រះមហាក្សត្រ</div><div class="org">រាជរដ្ឋាភិបាលកម្ពុជា<br>លេខ៖ ០៧ សរ</div>' },
    H(0, '', 'សារាចរ ស្តីពី ការពង្រឹងប្រសិទ្ធភាពនៃការផ្តល់សេវាសាធារណៈ', 'title'),
    { t: 'raw', html: '<p class="li">យោង៖</p><p class="li">១. ច្បាប់ស្តីពីការរៀបចំ និងការប្រព្រឹត្តទៅនៃគណៈរដ្ឋមន្ត្រី</p><p class="li">២. អនុក្រឹត្យលេខ ១៦ អនក្រ.បក ចុះថ្ងៃទី២២ ខែកុម្ភៈ ឆ្នាំ២០១៩</p><p class="li">៣. សេចក្តីសម្រេចលេខ ៤២ សសរ ចុះថ្ងៃទី០៩ ខែឧសភា ឆ្នាំ២០២៤</p>' },
    para(2),
    H(1, '១.', 'ស្ថានភាពបច្ចុប្បន្ន'), para(3),
    { t: 'raw', html: '<p class="body">១. ' + S[0] + ' ' + S[1] + '</p><p class="body">២. ' + S[2] + ' ' + S[3] + '</p><p class="body">៣. ' + S[4] + '</p>' },
    H(1, '២.', 'គោលការណ៍ណែនាំ'), para(2),
    H(2, '២.១', 'ការសម្រួលនីតិវិធី'), para(2),
    { t: 'raw', html: '<p class="li">ក. កាត់បន្ថយចំនួនឯកសារដែលតម្រូវ។</p><p class="li">ខ. កំណត់រយៈពេលផ្តល់សេវាឱ្យបានច្បាស់លាស់។</p><p class="li">គ. ផ្សព្វផ្សាយតម្លៃសេវាជាសាធារណៈ។</p>' },
    H(2, '២.២', 'ការប្រើប្រាស់បច្ចេកវិទ្យាឌីជីថល'), para(3),
    H(2, '២.៣', 'ការទទួល និងដោះស្រាយបណ្តឹង'), para(4),
    table([['ល.រ', 'ប្រភេទសេវា', 'រយៈពេល'], ['១', 'ការចុះបញ្ជី', '៣ ថ្ងៃ'], ['២', 'ការផ្តល់អាជ្ញាបណ្ណ', '៧ ថ្ងៃ']]),
    H(1, '៣.', 'ការទទួលខុសត្រូវរបស់ក្រសួង ស្ថាប័ន'), para(4), para(3),
    H(1, '៤.', 'ការតាមដាន និងរបាយការណ៍'), para(3),
    { t: 'raw', html: '<p class="body">A. Smith បានលើកឡើងក្នុងរបាយការណ៍ឆ្នាំ ២០២៣ ថា ' + S[5] + '</p>' },
    H(1, '', 'វិធានការបន្ទាន់', 'hb'), para(3),
    H(1, '៥.', 'ការចូលជាធរមាន'), para(2),
    { t: 'raw', html: '<div class="sign">រាជធានីភ្នំពេញ ថ្ងៃទី០៥ ខែមករា ឆ្នាំ២០២៧<br>នាយករដ្ឋមន្ត្រី</div><p class="li">កន្លែងទទួល៖</p><p class="li">- ក្រសួង ស្ថាប័ន</p><p class="li">- រាជបណ្ឌិត្យសភាកម្ពុជា</p>' },
  ],
};

function render(doc) {
  const truth = [];
  let html = '';
  for (const b of doc.blocks) {
    if (b.t === 'raw') html += b.html;
    else if (b.t === 'p') html += `<p class="body">${b.text}</p>`;
    else if (b.t === 'h') {
      const cls = b.cls === 'title' ? 'title' : `h h${b.lv} ${b.cls}`;
      truth.push({ level: b.lv, label: b.num, title: b.title, ...(b.cls === 'title' ? { docTitle: true } : {}) });
      html += `<p class="${cls}" data-h="${truth.length - 1}">${b.num ? b.num + ' ' : ''}${b.title}</p>`;
    } else if (b.t === 'chap') { truth.push({ level: b.lv, label: b.num, title: b.title }); html += `<p class="chap" data-h="${truth.length - 1}">${b.num}<br>${b.title}</p>`; }
    else if (b.t === 'art') { truth.push({ level: b.lv, label: b.num.replace(/[.\-]+$/, ''), title: '', leaf: true }); html += `<p class="body" data-h="${truth.length - 1}"><b>${b.num}</b> ${b.text}</p>`; }
    else if (b.t === 'list') html += b.items.map((x, i) => `<p class="li">${b.style === 'ar' ? i + 1 : kh(i + 1)}. ${x}</p>`).join('');
    else if (b.t === 'bul') html += b.items.map((x) => `<p class="li">• ${x}</p>`).join('');
    else if (b.t === 'table') html += '<table>' + b.rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${c}</td>` : `<th>${c}</th>`)).join('')}</tr>`).join('') + '</table>';
  }
  return { html, truth };
}
const baseCss = `@font-face{font-family:K;src:url(${font(400)})}@font-face{font-family:K;font-weight:700;src:url(${font(700)})}
html,body{margin:0} body{font-family:K;font-size:14.5px;line-height:1.95;color:#000;width:794px}
.pg{position:relative;box-sizing:border-box;width:794px;height:1123px;padding:92px 76px 84px 90px;overflow:hidden}
.hdr{position:absolute;left:90px;right:76px;top:38px;font-size:11px;color:#333;border-bottom:1px solid #999;padding-bottom:2px}
.ftr{position:absolute;left:0;right:0;bottom:34px;text-align:center;font-size:11px}
p{margin:0 0 8px;text-align:justify} .body{text-indent:34px} .li{padding-left:34px;margin-bottom:3px}
.motto{text-align:center;font-weight:700;margin-bottom:10px} .org{font-size:13px;margin-bottom:6px} .date{text-align:right;font-size:13px;margin-bottom:10px}
.title{text-align:center;font-weight:700;font-size:18px;line-height:1.8;margin:8px 40px 16px}
.fn{font-size:10.5px;border-top:1px solid #999;margin-top:14px;padding-top:2px} .sign{text-align:right;margin-top:26px}
table{border-collapse:collapse;width:100%;margin:8px 0 12px;font-size:13px} td,th{border:1px solid #444;padding:2px 6px;text-align:left;font-weight:400} th{font-weight:700}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
// held-out document (v1.6): hand-written prakas with its own styles and hand-written truth; never used for tuning
const heldSrc = fs.readFileSync(path.join(here, 'fixtures', 'heldout', 'prakas.html'), 'utf8');
const docE = { name: 'prakas', footer: true, css: /<style>([\s\S]*?)<\/style>/.exec(heldSrc)[1].replace(/@page\{[^}]*\}/, '').replace(/body\{[^}]*\}/, ''),
  blocks: [{ t: 'raw', html: /<body>([\s\S]*)<\/body>/.exec(heldSrc)[1] }], truth: JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'heldout', 'prakas-truth.json'), 'utf8')).headings };
for (const doc of [docA, docB, docC(), docD, docE].filter((d) => (process.env.ONLY ? d.name === process.env.ONLY : d.name !== 'prakas'))) {
  const r0 = render(doc);
  const html = r0.html, truth = doc.truth || r0.truth;
  // 1) flow layout to find where each block falls, then paginate block by block into fixed A4 boxes
  await page.setContent(`<html><head><meta charset="utf-8"><style>${baseCss}${doc.css || ''}</style></head><body><div id="src" style="width:628px">${html}</div></body></html>`);
  await page.evaluate(() => document.fonts.ready);
  const pages = await page.evaluate(([hdr, ftr]) => {
    const src = document.getElementById('src');
    const kids = [...src.children];
    const KH = '០១២៣៤៥៦៧៨៩';
    document.body.innerHTML = '';
    let pg = null, inner = null, n = 0;
    const newPage = () => {
      n++;
      pg = document.createElement('div'); pg.className = 'pg';
      if (hdr && n > 1) { const h = document.createElement('div'); h.className = 'hdr'; h.textContent = hdr; pg.appendChild(h); }
      if (ftr) { const f = document.createElement('div'); f.className = 'ftr'; f.textContent = 'ទំព័រ ' + String(n).replace(/[0-9]/g, (d) => KH[+d]); pg.appendChild(f); }
      inner = document.createElement('div'); pg.appendChild(inner);
      document.body.appendChild(pg);
    };
    newPage();
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      inner.appendChild(k);
      const isHead = k.dataset && k.dataset.h !== undefined && !k.classList.contains('body');
      // overflow → move to the next page; a heading is never left alone at the bottom of a page
      const limit = isHead ? 1123 - 84 - 60 : 1123 - 84;
      if (inner.getBoundingClientRect().bottom - pg.getBoundingClientRect().top > limit && inner.children.length > 1) { newPage(); inner.appendChild(k); }
    }
    return n;
  }, [doc.header || '', !!doc.footer]);
  // 2) record every visual line with its style, and the page of every expected heading
  const data = await page.evaluate(() => {
    const lines = [], heads = {};
    document.querySelectorAll('.pg').forEach((pg, pi) => {
      const pr = pg.getBoundingClientRect();
      const w = document.createTreeWalker(pg, NodeFilter.SHOW_TEXT);
      let cur = null;
      while (w.nextNode()) {
        const node = w.currentNode, pe = node.parentElement, cs = getComputedStyle(pe);
        const bold = parseInt(cs.fontWeight, 10) >= 600, size = parseFloat(cs.fontSize);
        const blockEl = pe.closest('p, td, th, .hdr, .ftr, .motto, .org, .date, .sign');
        const hEl = pe.closest('[data-h]');
        if (hEl && hEl.dataset.h !== '' && heads[hEl.dataset.h] === undefined) heads[hEl.dataset.h] = { page: pi, y: hEl.getBoundingClientRect().top - pr.top };
        for (let i = 0; i < node.length; i++) {
          const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1);
          const rc = r.getClientRects()[0];
          if (!rc || (!rc.width && !/\S/.test(node.data[i]))) continue;
          const y0 = rc.top - pr.top, y1 = rc.bottom - pr.top, x0 = rc.left - pr.left, x1 = rc.right - pr.left;
          const combining = /[឴-៓៝]/.test(node.data[i]);
          const sameRun = cur && cur.el === blockEl && cur.bold === bold && cur.size === size && (combining || y0 < cur.y1 - 4);
          if (!sameRun) { cur = { page: pi, el: blockEl, x0, x1, y0, y1, text: '', bold, size }; lines.push(cur); }
          cur.text += node.data[i];
          cur.x0 = Math.min(cur.x0, x0); cur.x1 = Math.max(cur.x1, x1); cur.y0 = Math.min(cur.y0, y0); cur.y1 = Math.max(cur.y1, y1);
        }
      }
    });
    return { lines: lines.filter((l) => l.text.trim()).map(({ el, ...l }) => l), heads };
  });
  if (!doc.truth) truth.forEach((t, i) => { t.page = data.heads[i] ? data.heads[i].page : -1; });
  fs.writeFileSync(path.join(out, `${doc.name}-lines.json`), JSON.stringify(data.lines));
  fs.writeFileSync(path.join(out, `${doc.name}-truth.json`), JSON.stringify({ pages, headings: truth }, null, 0));
  if (!doc.truth) fs.writeFileSync(path.join(out, `${doc.name}.html`), `<html><head><meta charset="utf-8"><style>body{font-family:'Khmer OS Siemreap','Noto Sans Khmer';font-size:11pt} .title{text-align:center;font-weight:bold;font-size:15pt} .motto{text-align:center;font-weight:bold} table{border-collapse:collapse} td,th{border:1px solid #000;padding:2px 6px}</style></head><body>${html.replace(/<p class="h h(\d)[^"]*" data-h="\d+">(.*?)<\/p>/g, (m, lv, t) => `<h${lv}>${t}</h${lv}>`)}</body></html>`);
  if (pages <= 40) for (let i = 0; i < pages; i++) await page.locator('.pg').nth(i).screenshot({ path: path.join(out, `${doc.name}-${i}.png`) });
  console.log(doc.name, 'pages', pages, 'headings', truth.length, 'lines', data.lines.length);
}
await browser.close();
