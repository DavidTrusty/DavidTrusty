// TEST-ONLY: heading detection on the HELD-OUT document (tests/fixtures/heldout/prakas.*).
// The document was written by hand after the detector was finished and is not used for tuning.
// Usage: node tests/heldout-accuracy.mjs [--print]
import fs from 'node:fs';
import path from 'node:path';
import { outlineOfPdf } from './outline-accuracy.mjs';
const here = path.dirname(new URL(import.meta.url).pathname);
const squash = (s) => String(s || '').normalize('NFC').replace(/[\s​‌‍.\-–—:៖។]+/g, '');
const truth = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/heldout/prakas-truth.json'), 'utf8')).headings;
const r = await outlineOfPdf(path.join(here, 'fixtures/heldout/prakas.pdf'));
const used = new Set(); let tp = 0; const missed = [];
for (const t of truth) {
  const want = squash(t.label + t.title).slice(0, 16);
  const j = r.outline.findIndex((e, k) => !used.has(k) && squash(e.label + e.title).startsWith(want));
  if (j >= 0) { used.add(j); tp++; t._m = r.outline[j]; } else missed.push(t);
}
const fp = r.outline.filter((_, k) => !used.has(k));
const m = truth.filter((t) => t._m); let rel = 0;
for (let i = 1; i < m.length; i++) if (Math.sign(m[i].level - m[i - 1].level) === Math.sign(m[i]._m.level - m[i - 1]._m.level)) rel++;
if (process.argv.includes('--print')) for (const e of r.outline) console.log(`   ${'  '.repeat(Math.max(0, e.level))}[L${e.level} p${e.page + 1} ${e.source} ${e.score}] ${e.label} ${e.title}`.slice(0, 110));
console.log(`prakas (held-out)  pages ${r.pages}  expected ${truth.length}  detected ${r.outline.length}  correct ${tp}  false+ ${fp.length}  missed ${missed.length}  precision ${(100 * tp / (r.outline.length || 1)).toFixed(1)}%  recall ${(100 * tp / truth.length).toFixed(1)}%  nesting ${(100 * (m.length > 1 ? rel / (m.length - 1) : 1)).toFixed(0)}%`);
if (fp.length) console.log('  false positives: ' + fp.map((e) => `${e.label} ${e.title}`.trim().slice(0, 40)).join(' | '));
if (missed.length) console.log('  missed: ' + missed.map((e) => `${e.label} ${e.title}`.trim().slice(0, 40)).join(' | '));
