// Builds the example meeting documents in khmer-live/docs/examples from the FICTIONAL sample
// meeting in app/src/docs/fixtures.ts, with the same code the app runs in the browser.
//
//   cd khmer-live/server-node && npx tsx ../tools/make-doc-examples.mjs
//
// Writes: minutes.docx, bilingual-transcript.docx, action-items.docx, minutes.html,
//         minutes.pdf, bilingual-transcript.pdf, minutes-page1.png
// The PDFs and the PNG are rendered from the HTML by headless Chromium (Playwright, expected to be
// installed globally; without it the Word and HTML files are still written and the script says so).
// The HTML/PDF embed the Kantumruy Pro font shipped with the app, because the build machine has
// no Khmer fonts; the Word files embed nothing and name "Khmer OS Siemreap" / "Khmer OS Muol Light".
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBlocks, toDocx, toHtml, toPlainText } from '../app/src/docs/index.ts';
import { LABELS_KM, SAMPLE_TZ, sampleDoc } from '../app/src/docs/fixtures.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'docs', 'examples');
mkdirSync(out, { recursive: true });

const doc = sampleDoc();
if (!doc.title.includes('EXAMPLE')) throw new Error('the sample must be marked as an example');
const env = { tzOffsetMinutes: SAMPLE_TZ };
// fixed creation time, so re-running the script gives byte-identical Word files
const meta = { title: doc.title, lang: 'km', pageLabel: LABELS_KM.page, createdAt: doc.updatedAt };
const blocks = (template) => buildBlocks(doc, { template, labels: LABELS_KM }, env);

const fontFile = join(root, 'app/node_modules/@expo-google-fonts/kantumruy-pro');
const dataUrl = (file) => `data:font/ttf;base64,${readFileSync(file).toString('base64')}`;
const htmlMeta = {
  ...meta,
  fontUrl: dataUrl(join(fontFile, '400Regular/KantumruyPro_400Regular.ttf')),
  fontBoldUrl: dataUrl(join(fontFile, '700Bold/KantumruyPro_700Bold.ttf')),
};

const write = (name, data) => { writeFileSync(join(out, name), data); console.log('wrote', name, data.length ?? ''); };

write('minutes.docx', toDocx(blocks('minutes'), meta));
write('bilingual-transcript.docx', toDocx(blocks('bilingual'), meta));
write('action-items.docx', toDocx(blocks('actions'), meta));
const html = { minutes: toHtml(blocks('minutes'), htmlMeta), bilingual: toHtml(blocks('bilingual'), htmlMeta) };
write('minutes.html', html.minutes);
if (process.argv.includes('--text')) console.log(toPlainText(blocks('minutes')));

// ---- PDF + first page as an image, through the browser's own print engine ----
let chromium;
try {
  const globalModules = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
  ({ chromium } = createRequire(join(globalModules, 'x.js'))('playwright'));
} catch {
  try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { /* not installed */ }
}
if (!chromium) {
  console.log('Playwright not found: PDFs and PNG were NOT rendered.');
  process.exit(0);
}

const browser = await chromium.launch();
try {
  for (const [name, source] of [['minutes', html.minutes], ['bilingual-transcript', html.bilingual]]) {
    const page = await browser.newPage();
    await page.setContent(source, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    // preferCSSPageSize: the size, margins and page number come from the document's own @page rule
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    write(`${name}.pdf`, pdf);
    await page.close();
  }
  // page 1 as an image: the real first page of the PDF when poppler's pdftoppm is installed
  // (it shows the page number in the margin), otherwise the same HTML laid out at A4 size
  try {
    execFileSync('pdftoppm', ['-png', '-r', '110', '-f', '1', '-l', '1', '-singlefile', join(out, 'minutes.pdf'), join(out, 'minutes-page1')]);
    console.log('wrote minutes-page1.png (pdftoppm, page 1 of minutes.pdf)');
  } catch {
    const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 });
    await page.setContent(html.minutes, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.addStyleTag({ content: 'html{background:#fff}body{width:210mm;min-height:297mm;padding:25mm 25mm 25mm 30mm!important;margin:0!important}' });
    await page.evaluate(() => document.fonts.ready);
    write('minutes-page1.png', await page.screenshot({ clip: { x: 0, y: 0, width: 794, height: 1123 } }));
    console.log('(HTML screenshot: the page number in the print margin is not shown in this image)');
    await page.close();
  }
} finally {
  await browser.close();
}
