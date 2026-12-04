#!/usr/bin/env node
// TEST-ONLY runner. Runs suites from tests/suites.mjs in parallel lanes against a SNAPSHOT of the code, so work
// can continue in the repository while tests run. Each suite gets a fresh app server, mock AI and storage
// (tests/run-local-port.sh) — no shared database, session, rate limit or browser profile.
//
//   node tests/run.mjs --changed            suites for the files changed since the last commit (+ guard set)
//   node tests/run.mjs --changed=<git ref>  … since <ref> (e.g. the last checkpoint tag)
//   node tests/run.mjs --area sync,ocr      suites of these areas (+ guard set)
//   node tests/run.mjs --suite 'e2e-pen'    suites whose name matches the regular expression
//   node tests/run.mjs --guard              only the always-on security / encryption / sync / data-integrity set
//   node tests/run.mjs --full               everything (major checkpoints and release candidates only)
// Options: --chromium (skip WebKit variants; they are listed as deferred) · --webkit (only the WebKit variants) · --lanes N · --out DIR · --list
//          --no-snapshot (run in place) · --profile (print the slowest steps of the last run in --out)
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { SUITES, FIXED, FILE_AREAS } from './suites.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes('--' + n);
const val = (n) => { const a = args.find((x) => x.startsWith('--' + n + '=')); if (a) return a.slice(n.length + 3); const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null; };
const OUT = val('out') || path.join(os.tmpdir(), 'mas-run-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12));
const TIMINGS = path.join(ROOT, 'tests/suite-timings.json');
const timings = fs.existsSync(TIMINGS) ? JSON.parse(fs.readFileSync(TIMINGS, 'utf8')) : {};
const sh = (c, cwd = ROOT) => execSync(c, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

if (flag('profile')) { profile(val('out') || latestOut()); process.exit(0); }

// ---------------------------------------------------------------- selection
const all = [...SUITES, ...FIXED];
const exists = (s) => s.cmd[0] !== 'node' || fs.existsSync(path.join(ROOT, s.cmd[1]));
let picked = new Set(), why = [], unmapped = [], changed = [];
const addAreas = (areas, reason) => { for (const s of all) if (s.areas.some((a) => areas.includes(a))) { if (!picked.has(s.name)) why.push(`${s.name} ← ${reason}`); picked.add(s.name); } };
if (flag('full')) { for (const s of all) picked.add(s.name); }
else {
  if (args.some((a) => a === '--changed' || a.startsWith('--changed='))) {
    const ref = (args.find((a) => a.startsWith('--changed=')) || '').slice(10);
    const repoRel = sh('git rev-parse --show-prefix');
    const list = (ref ? sh(`git diff --name-only ${ref} -- .`) + '\n' : '') + sh('git diff --name-only HEAD -- .') + '\n' + sh('git ls-files --others --exclude-standard -- .');
    changed = [...new Set(list.split('\n').map((f) => f.trim()).filter(Boolean).map((f) => (f.startsWith(repoRel) ? f.slice(repoRel.length) : f)))];
    for (const f of changed) {
      if (/^tests\/unit\//.test(f) || /^tests\/(fixtures|baseline|perf)\//.test(f) || /^tests\/(run|suites)\./.test(f) || /^tests\/.*\.(json|md|py|sh)$/.test(f) && !/security\.sh|api-smoke\.sh/.test(f)) continue;
      if (/^tests\//.test(f)) { for (const s of all) if (s.cmd.includes(f)) { picked.add(s.name); why.push(`${s.name} ← its test file changed`); } continue; }
      const rules = FILE_AREAS.filter(([re]) => re.test(f));
      if (!rules.length) { unmapped.push(f); addAreas(['core'], `${f} (no rule: core set)`); continue; }
      for (const [, areas] of rules) addAreas(areas, f);
    }
  }
  if (val('area')) addAreas(val('area').split(','), '--area');
  if (val('suite')) { const re = new RegExp(val('suite')); for (const s of all) if (re.test(s.name)) picked.add(s.name); }
  addAreas(['guard'], 'guard set (always)');
}
let run = all.filter((s) => picked.has(s.name) && exists(s));
const deferred = [];
if (flag('webkit')) { for (const s of run) if (s.engine !== 'webkit') deferred.push(s.name + ' (Chromium suite skipped by --webkit)'); run = run.filter((s) => s.engine === 'webkit'); }
if (flag('chromium')) { for (const s of run) if (s.engine === 'webkit') deferred.push(s.name + ' (WebKit variant skipped by --chromium)'); run = run.filter((s) => s.engine !== 'webkit'); }
for (const s of all) if (!picked.has(s.name) && exists(s)) deferred.push(s.name);
if (flag('list')) {
  console.log(`changed files: ${changed.length}${unmapped.length ? `  (no rule for: ${unmapped.join(', ')})` : ''}`);
  for (const s of run) console.log(`  run   ${s.name.padEnd(24)} ~${timings[s.name] || '?'}s`);
  console.log(`  ${run.length} suites, ~${Math.round(run.reduce((a, s) => a + (timings[s.name] || 60), 0) / 60)} min of suite time; ${all.filter(exists).length - run.length} not selected`);
  process.exit(0);
}

// ---------------------------------------------------------------- snapshot
fs.mkdirSync(OUT, { recursive: true });
let CWD = ROOT;
if (!flag('no-snapshot')) {
  CWD = path.join(OUT, 'snapshot'); fs.rmSync(CWD, { recursive: true, force: true });   // a reused output folder: start from a clean copy
  fs.mkdirSync(path.join(CWD, 'dist'), { recursive: true });
  for (const d of ['public', 'app', 'tests', 'tools']) execSync(`cp -a "${path.join(ROOT, d)}" "${CWD}/"`);
  if (fs.existsSync(path.join(ROOT, 'dist/archive'))) fs.symlinkSync(path.join(ROOT, 'dist/archive'), path.join(CWD, 'dist/archive'));   // released packages: read-only
}
let commit = ''; try { commit = sh('git rev-parse --short HEAD') + (sh('git status --porcelain -- .') ? '+changes' : ''); } catch (_) { /* not a repo */ }

// ---------------------------------------------------------------- running
const results = [];
function exec(cmd, env, logFile) {
  return new Promise((resolve) => {
    const t0 = Date.now(); const steps = []; let last = t0, buf = '';
    const log = fs.createWriteStream(logFile);
    const p = spawn(cmd[0], cmd.slice(1), { cwd: CWD, env: { LANG: 'C.UTF-8', ...process.env, ...env } }); // UTF-8 locale: without one, Linux Chromium saves non-ASCII (Khmer) download names as "download"
    const on = (d) => { log.write(d); buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (/^(PASS|FAIL|  ok|  FAIL|ok |not ok )/.test(line)) { const now = Date.now(); steps.push({ ms: now - last, ok: !/^(FAIL|  FAIL|not ok)/.test(line), name: line.slice(0, 160) }); last = now; } } };
    p.stdout.on('data', on); p.stderr.on('data', on);
    p.on('close', (code) => { log.end(); resolve({ code, secs: Math.round((Date.now() - t0) / 100) / 10, steps }); });
  });
}
async function laneSuite(lane, s) {
  const base = `http://127.0.0.1:${8300 + lane * 10}/`, store = `/tmp/mas-lane-${lane}`;
  const up = await exec(['bash', 'tests/run-local-port.sh', String(lane)], s.serverEnv || {}, path.join(OUT, s.name + '.server.log'));
  if (up.code) return record(s, { code: 'server', secs: up.secs, steps: [] }, lane);
  record(s, await exec(s.cmd, { BASE: base, STORE: store, ...s.env }, path.join(OUT, s.name + '.log')), lane);
  // keep the lane's PHP and mock-AI server output with the suite (the next suite on this lane starts a fresh store)
  for (const f of ['php.log', 'mock.log']) { try { fs.copyFileSync(path.join(store, f), path.join(OUT, `${s.name}.${f}`)); } catch (_) { /* none */ } }
}
function record(s, r, lane) {
  const failed = r.steps.filter((x) => !x.ok);
  const ok = r.code === 0 && !failed.length;
  results.push({ name: s.name, ok, code: r.code, secs: r.secs, steps: r.steps, lane });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${s.name.padEnd(24)} ${String(r.secs).padStart(6)}s  ${r.steps.filter((x) => x.ok).length}/${r.steps.length} steps${lane ? '  lane ' + lane : ''}${failed.length ? '\n       ' + failed.map((f) => f.name).join('\n       ') : ''}`);
}
async function unit() {
  const files = fs.readdirSync(path.join(CWD, 'tests/unit')).filter((f) => f.endsWith('.test.mjs')).map((f) => 'tests/unit/' + f);
  record({ name: 'unit' }, await exec(['node', '--test', ...files], {}, path.join(OUT, 'unit.log')), 0);
}
async function fixedChain(list) {
  for (const s of list) {
    if (s.server) await exec(['bash', 'tests/run-local.sh'], {}, path.join(OUT, s.name + '.server.log'));
    record(s, await exec(s.cmd, {}, path.join(OUT, s.name + '.log')), 0);
  }
}

const t0 = Date.now();
const lanes = Math.max(1, Math.min(8, Number(val('lanes')) || Math.min(4, os.cpus().length)));
const fixed = FIXED.filter((s) => run.includes(s));
// the fixed-port chain needs the 8099 server started by the first `server` suite in it
if (fixed.length && !fixed[0].server) fixed[0] = { ...fixed[0], server: true };
const queue = run.filter((s) => !FIXED.includes(s)).sort((a, b) => (timings[b.name] || 60) - (timings[a.name] || 60));   // longest first
console.log(`run ${commit}: ${queue.length + fixed.length} suites + unit, ${lanes} lanes, logs ${OUT}${unmapped.length ? `\nno rule for: ${unmapped.join(', ')} → core set` : ''}`);
await unit();
let fixedDone = !fixed.length;
// timing-sensitive suites (heavy) are spread out: at most two run at the same time
let heavyNow = 0;
const next = () => { const i = queue.findIndex((s) => !s.heavy || heavyNow < 2); if (i < 0) return queue.length ? null : undefined; return queue.splice(i, 1)[0]; };
const worker = async (lane, first) => {
  if (first) await first;
  for (;;) {
    const s = next();
    if (s === undefined) return;
    if (s === null) { await new Promise((r) => setTimeout(r, 500)); continue; }          // only heavy suites left: wait for a slot
    if (s.heavy) heavyNow++;
    try { await laneSuite(lane, s); } finally { if (s.heavy) heavyNow--; }
  }
};
// one worker starts with the fixed-port chain, then joins the lanes
await Promise.all(Array.from({ length: lanes }, (_, i) => worker(i + 1, i === lanes - 1 && !fixedDone ? fixedChain(fixed) : null)));
for (let l = 1; l <= lanes; l++) { try { execSync(`pkill -f "php -S 127.0.0.1:${8300 + l * 10}"; pkill -f "mock-anthropic.mjs ${9300 + l * 10}"; true`, { stdio: 'ignore' }); } catch (_) { /* none */ } }
if (fixed.length) { try { execSync('pkill -f "php -S 127.0.0.1:8099"; pkill -f "mock-anthropic.mjs 8787"; true', { stdio: 'ignore' }); } catch (_) { /* none */ } }

// ---------------------------------------------------------------- report
const wall = Math.round((Date.now() - t0) / 1000);
for (const r of results) if (r.ok) timings[r.name] = Math.round(r.secs);
fs.writeFileSync(TIMINGS, JSON.stringify(Object.fromEntries(Object.entries(timings).sort()), null, 1) + '\n');
const failedSuites = results.filter((r) => !r.ok);
const summary = { at: new Date().toISOString(), commit, mode: flag('full') ? 'full' : 'targeted', wallSecs: wall, lanes, ran: results.map(({ name, ok, secs, steps }) => ({ name, ok, secs, passed: steps.filter((x) => x.ok).length, steps: steps.length, failed: steps.filter((x) => !x.ok).map((x) => x.name) })), deferred, changed, unmapped };
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 1));
fs.writeFileSync(path.join(OUT, 'steps.json'), JSON.stringify(results.flatMap((r) => r.steps.map((s) => ({ suite: r.name, ...s }))), null, 0));
// history: one line per suite result, used to spot suites that fail only sometimes on the same code
const hist = path.join(os.tmpdir(), 'mas-test-history.jsonl');
fs.appendFileSync(hist, results.map((r) => JSON.stringify({ at: summary.at, commit, name: r.name, ok: r.ok, secs: r.secs, failed: r.steps.filter((x) => !x.ok).map((x) => x.name.slice(0, 80)) })).join('\n') + '\n');
console.log(`\n${results.length - failedSuites.length}/${results.length} suites passed in ${Math.floor(wall / 60)} min ${wall % 60} s (${summary.mode}); ${deferred.length} suites not run (listed in ${path.join(OUT, 'summary.json')})`);
if (failedSuites.length) console.log('FAILED: ' + failedSuites.map((r) => r.name).join(', '));
if (!flag('no-snapshot') && !failedSuites.length) fs.rmSync(CWD, { recursive: true, force: true });
process.exit(failedSuites.length ? 1 : 0);

function latestOut() { const d = fs.readdirSync(os.tmpdir()).filter((x) => x.startsWith('mas-run-')).sort().pop(); return path.join(os.tmpdir(), d); }
function profile(dir) {
  const steps = JSON.parse(fs.readFileSync(path.join(dir, 'steps.json'), 'utf8')), sum = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8'));
  console.log('slowest suites:'); for (const r of [...sum.ran].sort((a, b) => b.secs - a.secs).slice(0, 12)) console.log(`  ${String(r.secs).padStart(6)}s ${r.name}`);
  console.log('slowest steps:'); for (const s of steps.sort((a, b) => b.ms - a.ms).slice(0, 25)) console.log(`  ${(s.ms / 1000).toFixed(1).padStart(6)}s ${s.suite}: ${s.name.slice(0, 110)}`);
}
