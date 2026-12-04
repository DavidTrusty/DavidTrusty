// Schedule-reading accuracy, speed and cost per model — to choose the default model with real numbers.
// Runs the real app in a browser against a server, opens each document, reads it with each model and scores
// the answer against the expected result. Prints only scores and field names — never document text.
//
// REAL AI: run it against a TEST copy of the site that has the real API key, with in that copy's config.php
//   'schedule_eval_allowed' => true   (switch it off again afterwards; never on the live site).
// Each document costs one API request per model.
//
//   node tests/schedule-eval.mjs --base https://test.example/ --models claude-haiku-5-5,claude-sonnet-5-5,claude-opus-5-5
//        [--dir tests/fixtures/schedule]   folder with documents + expected.json (default: the synthetic fixtures)
//        [--only invite-letter-scan,programme]
// The sign-in password is read from the MAS_PW environment variable (never typed into the command line history).
// For REAL letters keep the folder and its expected.json OUTSIDE the repository.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const BASE = arg('--base', 'http://127.0.0.1:8099/');
const MODELS = arg('--models', 'claude-opus-5-5').split(',').filter(Boolean);
const DIR = path.resolve(arg('--dir', path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures', 'schedule')));
const ONLY = arg('--only', '').split(',').filter(Boolean);
const PW = process.env.MAS_PW || 'meeting-pass-2026';
const expected = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const files = fs.readdirSync(DIR).filter((f) => /\.(pdf|jpe?g|png|docx)$/i.test(f)).filter((f) => expected[f.replace(/\.[^.]+$/, '')] && (!ONLY.length || ONLY.includes(f.replace(/\.[^.]+$/, ''))));

const norm = (s) => String(s || '').normalize('NFC').replace(/[០-៩]/g, (d) => '០១២៣៤៥៦៧៨៩'.indexOf(d)).replace(/[\s​«»"“”'().,;:។៖-]+/g, '').toLowerCase();
function sim(a, b) { // character-trigram Dice similarity
  const A = norm(a), B = norm(b); if (!A && !B) return 1; if (!A || !B) return 0; if (A === B) return 1;
  const g = (s) => { const m = new Map(); for (let i = 0; i < s.length - 2; i++) m.set(s.slice(i, i + 3), (m.get(s.slice(i, i + 3)) || 0) + 1); return m; };
  const ga = g(A), gb = g(B); let inter = 0, na = 0, nb = 0;
  for (const v of ga.values()) na += v; for (const v of gb.values()) nb += v;
  for (const [k, v] of ga) inter += Math.min(v, gb.get(k) || 0);
  return na + nb ? (2 * inter) / (na + nb) : 0;
}
/** Score one answer against the expected one. Exact fields must match exactly; text fields by similarity ≥ 0.6. */
function score(got, exp) {
  const res = { events: exp.events.length, found: 0, extra: 0, exact: 0, exactTotal: 0, text: 0, textTotal: 0, invented: 0, confused: 0, misses: [] };
  const used = new Set();
  for (const e of exp.events) {
    let best = -1, bs = 0;
    (got.events || []).forEach((g, i) => { if (used.has(i)) return; const s = (g.date === e.date ? 0.5 : 0) + (g.start_time === e.start_time ? 0.3 : 0) + sim(g.title, e.title) * 0.2; if (s > bs) { bs = s; best = i; } });
    if (best < 0 || bs < 0.5) { res.misses.push('missing event ' + e.date); continue; }
    used.add(best); res.found++;
    const g = got.events[best];
    // a wrong meeting date that is really another date of the letter (issue date, reply-by, the old date …)
    const others = [exp.document_date, got.document_date, e.rsvp_date, e.previous_date, ...exp.events.map((x) => x.rsvp_date)].filter(Boolean);
    if (g.date && g.date !== e.date && others.includes(g.date)) res.confused++;
    if (g.rsvp_date && g.rsvp_date !== e.rsvp_date && [e.date, exp.document_date].includes(g.rsvp_date)) res.confused++;
    for (const k of ['date', 'start_time', 'end_time', 'status', 'previous_date', 'rsvp_date']) {
      res.exactTotal++;
      if ((g[k] || '') === (e[k] || '')) res.exact++;
      else { res.misses.push(`${k}`); if (!e[k] && g[k]) res.invented++; }
    }
    for (const k of ['title', 'location', 'room', 'chair', 'chair_name', 'chair_position', 'dress_code']) {
      if (!e[k] && !g[k]) continue;
      res.textTotal++;
      if (sim(g[k], e[k]) >= 0.6) res.text++; else { res.misses.push(k); if (!e[k] && g[k]) res.invented++; }
    }
  }
  res.extra = (got.events || []).length - used.size;
  if (!exp.is_schedule && got.is_schedule) res.misses.push('not a schedule, but events returned');
  return res;
}

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await page.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); });
await page.goto(BASE);
await page.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 60000 });
await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden', timeout: 30000 });

const rows = [];
for (const f of files) {
  const key = f.replace(/\.[^.]+$/, '');
  await page.setInputFiles('#file-input', { name: f, mimeType: f.endsWith('.pdf') ? 'application/pdf' : f.endsWith('.docx') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'image/jpeg', buffer: fs.readFileSync(path.join(DIR, f)) });
  await page.waitForFunction((n) => window.__mas.state.doc && window.__mas.state.doc.name === n && window.__mas.viewer.pages.length, f, { timeout: 120000 });
  for (const model of MODELS) {
    let got, err = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { got = await page.evaluate((m) => window.__mas.scheduleRaw(m), model); err = null; break; } catch (e) { err = e.message.split('\n')[0]; }
      if (!/rate_minute|api_rate/.test(err)) break;
      await new Promise((r) => setTimeout(r, 62000));   // the app allows a limited number of AI requests per minute
    }
    if (err || !got) { rows.push({ doc: key, model, err }); continue; }
    const s = score(got, expected[key]);
    rows.push({ doc: key, model, ms: got.clientMs, usd: got.meta && got.meta.usd, ...s });
  }
  await page.evaluate(() => document.getElementById('btn-new').click());
  // without on-device saving the app asks before closing an unsaved document
  await page.waitForFunction(() => !window.__mas.state.doc || !document.getElementById('dialog').hidden, null, { timeout: 10000 });
  if (await page.isVisible('#dialog-ok')) await page.click('#dialog-ok');
  await page.waitForFunction(() => !window.__mas.state.doc, null, { timeout: 10000 });
}
await browser.close();

console.log('\nPer document (exact = date/time/status/reply-by fields; text = title/place/room/chair/dress code ≥ 60 % similar)');
for (const r of rows) console.log(r.err ? `${r.doc.padEnd(22)} ${r.model.padEnd(20)} ERROR ${r.err}`
  : `${r.doc.padEnd(22)} ${r.model.padEnd(20)} events ${r.found}/${r.events}${r.extra ? ` +${r.extra} extra` : ''}  exact ${r.exact}/${r.exactTotal}  text ${r.text}/${r.textTotal}  invented ${r.invented}  dates mixed up ${r.confused}  ${r.ms} ms  $${(r.usd || 0).toFixed(4)}${r.misses.length ? '  ✗ ' + r.misses.join(', ') : ''}`);
console.log('\nPer model');
for (const m of MODELS) {
  const rs = rows.filter((r) => r.model === m && !r.err);
  const sum = (k) => rs.reduce((a, r) => a + (r[k] || 0), 0);
  const ms = rs.map((r) => r.ms).sort((a, b) => a - b);
  console.log(`${m.padEnd(20)} events ${sum('found')}/${sum('events')}  extra ${sum('extra')}  exact fields ${(100 * sum('exact') / Math.max(1, sum('exactTotal'))).toFixed(1)} %  text fields ${(100 * sum('text') / Math.max(1, sum('textTotal'))).toFixed(1)} %  invented ${sum('invented')}  dates mixed up ${sum('confused')}  median ${ms[Math.floor(ms.length / 2)] || 0} ms  cost $${sum('usd').toFixed(4)} for ${rs.length} docs  errors ${rows.filter((r) => r.model === m && r.err).length}`);
}
