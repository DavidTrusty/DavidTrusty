// Builds the example meeting documents in khmer-live/docs/examples from the FICTIONAL sample
// meeting in app/src/docs/fixtures.ts, with the same code the app runs in the browser.
//
//   cd khmer-live/server-node && npx tsx ../tools/make-doc-examples.mjs
//
// Writes: minutes.docx, bilingual-transcript.docx, action-items.docx, minutes.html,
//         minutes.pdf, bilingual-transcript.pdf, minutes-page1.png        (print route, Chromium)
//         minutes-real.pdf, briefing-weekly.pdf (+ -page1.png)            (toPdf: the app's own PDF)
//         briefing-weekly.docx, minutes-in-template.docx (+ -page1.png)   (reports, Word template)
//         example-template.docx                                           (the synthetic template)
// The print-route PDFs are rendered from the HTML by headless Chromium (Playwright, expected to be
// installed globally; without it they are skipped and the script says so). The toPdf files need
// nothing but Node: HarfBuzz (WebAssembly) and Kantumruy Pro come from app/node_modules.
// The Word files embed no font and name "Khmer OS Siemreap" / "Khmer OS Muol Light"; the PNG of
// the template document is a LibreOffice preview with those names replaced by Kantumruy Pro,
// because this machine has no Khmer OS fonts (the .docx itself is unchanged).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyTemplate, BRIEFING_LABELS_KM, buildBlocks, buildBriefingBlocks, toDocx, toHtml, toPdf, toPlainText, unzip, zip } from '../app/src/docs/index.ts';
import { LABELS_KM, SAMPLE_TZ, sampleBriefing, sampleDoc } from '../app/src/docs/fixtures.ts';
import { templateFixture } from '../app/src/docs/templateFixture.ts';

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

// ---- the app's own PDF (HarfBuzz + embedded Kantumruy Pro), briefing, Word template ----
const resources = {
  harfbuzzWasm: readFileSync(join(root, 'app/node_modules/harfbuzzjs/dist/harfbuzz.wasm')),
  regular: readFileSync(join(fontFile, '400Regular/KantumruyPro_400Regular.ttf')),
  bold: readFileSync(join(fontFile, '700Bold/KantumruyPro_700Bold.ttf')),
};
write('minutes-real.pdf', await toPdf(blocks('minutes'), { ...meta, resources }));
const brief = sampleBriefing();
if (!brief.title.includes('EXAMPLE')) throw new Error('the sample briefing must be marked as an example');
const briefBlocks = buildBriefingBlocks(brief, BRIEFING_LABELS_KM, env);
const briefMeta = { title: brief.title, lang: 'km', pageLabel: LABELS_KM.page, createdAt: brief.generatedAt };
write('briefing-weekly.docx', toDocx(briefBlocks, briefMeta));
write('briefing-weekly.pdf', await toPdf(briefBlocks, { ...briefMeta, resources }));
const template = await templateFixture();
write('example-template.docx', template);
write('minutes-in-template.docx', await applyTemplate(template, blocks('minutes'), meta));

const tryRun = (cmd, args, opts = {}) => { try { execFileSync(cmd, args, { stdio: 'ignore', ...opts }); return true; } catch { return false; } };
for (const name of ['minutes-real', 'briefing-weekly']) {
  if (tryRun('pdftoppm', ['-png', '-r', '110', '-f', '1', '-l', '1', '-singlefile', join(out, `${name}.pdf`), join(out, `${name}-page1`)])) console.log(`wrote ${name}-page1.png (pdftoppm)`);
  else console.log(`pdftoppm not found: ${name}-page1.png NOT written`);
}
{
  // LibreOffice preview of the template document, Khmer OS names → Kantumruy Pro (see top)
  const tmp = mkdtempSync(join(tmpdir(), 'kl-tpl-'));
  const entries = await unzip(readFileSync(join(out, 'minutes-in-template.docx')));
  const swapped = entries.map((e) => (/\.xml$/.test(e.name) ? { name: e.name, data: new TextDecoder().decode(e.data).replace(/Khmer OS [A-Za-z ]+?"/g, 'Kantumruy Pro"') } : e));
  writeFileSync(join(tmp, 'preview.docx'), zip(swapped));
  const fonts = join(tmp, 'xdg', 'fonts');
  mkdirSync(fonts, { recursive: true });
  for (const f of ['400Regular/KantumruyPro_400Regular.ttf', '700Bold/KantumruyPro_700Bold.ttf']) writeFileSync(join(fonts, f.split('/')[1]), readFileSync(join(fontFile, f)));
  const ok = tryRun('soffice', [`-env:UserInstallation=file://${join(tmp, 'profile')}`, '--headless', '--convert-to', 'pdf', '--outdir', tmp, join(tmp, 'preview.docx')], { env: { ...process.env, XDG_DATA_HOME: join(tmp, 'xdg') }, timeout: 180_000 })
    && tryRun('pdftoppm', ['-png', '-r', '110', '-f', '1', '-l', '1', '-singlefile', join(tmp, 'preview.pdf'), join(out, 'minutes-in-template-page1')]);
  console.log(ok ? 'wrote minutes-in-template-page1.png (LibreOffice preview)' : 'soffice/pdftoppm not available: minutes-in-template-page1.png NOT written');
  rmSync(tmp, { recursive: true, force: true });
}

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
