// TEST-ONLY (v3.4): the Global Intelligence Centre server pipeline — feeds, filtering, de-duplication, ranking,
// scheduling, retries, budget, AI-output checks, archive, API, security — against a local lane, SYNTHETIC feeds
// (tests/fixtures/news, every story invented) and the mock AI. No real news, no paid calls.
// Usage: tests/run-local-port.sh 7 && BASE=http://127.0.0.1:8370 STORE=/tmp/mas-lane-7 node tests/news-pipeline.mjs
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE = (process.argv[2] || process.env.BASE || 'http://127.0.0.1:8370').replace(/\/$/, '');
const STORE = process.env.STORE || '/tmp/mas-lane-' + ((+new URL(BASE).port - 8300) / 10);
const MOCK = +new URL(BASE).port + 1000;
const PW = process.env.PW || 'meeting-pass-2026';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 400)); } };

// ---------------------------------------------------------------- helpers
const T = (s) => Math.floor(new Date(s + '+07:00').getTime() / 1000);   // Phnom Penh local time → unix
const feed = (n, now, set) => `http://127.0.0.1:${MOCK}/feeds/${n}.xml?now=${now}${set ? '&set=' + set : ''}`;
function sources(now, set = '', extra = []) {
  return [
    { id: 'wa', name: 'Test Wire A', url: feed('wire1', now, set), tier: 1 },
    { id: 'wb', name: 'Test Wire B', url: feed('wire2', now, set), tier: 1 },
    { id: 'asia', name: 'Test Asia Desk', url: feed('asia', now, set), tier: 2, region: 'asia' },
    { id: 'off', name: 'Test Official', url: feed('official', now, set), tier: 3 },
    { id: 'pw', name: 'Test Paywalled', url: feed('paywalled', now, set), tier: 2, headline_only: true },
    { id: 'bad', name: 'Test Broken', url: feed('broken', now, set) },
    { id: 'xxe', name: 'Test Hostile', url: feed('xxe', now, set) },
    ...extra,
  ];
}
let cfg = {};
// the whole suite runs in a few seconds of real time: a higher per-minute request limit, no SDK retry waits
const setCfg = (c) => { cfg = c; fs.writeFileSync(path.join(STORE, 'test-config.json'), JSON.stringify({ max_requests_per_minute: 500, api_max_retries: 0, ...c })); };
const env = (now) => ({ ...process.env, APP_ENV: 'test', NEWS_NOW: String(now), APP_TEST_ANTHROPIC_BASE_URL: `http://127.0.0.1:${MOCK}`,
  APP_TEST_CONFIG: JSON.stringify({ force_https: false, storage_dir: STORE, anthropic_api_key: 'sk-test-mock', sync_enabled: true }) });
const cron = (now, ...args) => { try { return execFileSync('php', ['app/bin/news-cron.php', ...args], { cwd: ROOT, env: env(now), encoding: 'utf8', timeout: 60000 }); } catch (e) { return 'EXIT ' + e.status + ' ' + (e.stdout || '') + (e.stderr || ''); } };
const mockLog = path.join(STORE, 'mock.jsonl');
const aiCalls = () => (fs.existsSync(mockLog) ? fs.readFileSync(mockLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const feedHits = () => (fs.existsSync(path.join(STORE, 'mock.json.feeds')) ? fs.readFileSync(path.join(STORE, 'mock.json.feeds'), 'utf8').trim().split('\n').filter(Boolean) : []);
const ed = (d) => { try { return JSON.parse(fs.readFileSync(path.join(STORE, 'news/editions', d + '.json'), 'utf8')); } catch (_) { return null; } };
const state = () => JSON.parse(fs.readFileSync(path.join(STORE, 'news/state.json'), 'utf8'));
const mode = (m) => { const f = path.join(STORE, 'mock.json.mode'); if (m) fs.writeFileSync(f, m); else try { fs.unlinkSync(f); } catch (_) { /* none */ } };
const allStorage = () => { let s = ''; const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.json$/.test(f)) s += fs.readFileSync(p, 'utf8'); } }; walk(path.join(STORE, 'news')); return s; };

const jar = new Map(); let csrf = '';
const cookie = () => [...jar].map(([k, v]) => k + '=' + v).join('; ');
const keep = (r) => { for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); } };
async function post(p, body, auth = true) {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, cookie: auth ? cookie() : '' }, body: JSON.stringify(body) });
  keep(r); let j = {}; try { j = await r.json(); } catch (_) { /* empty */ }
  if (j.csrf) csrf = j.csrf;
  return { status: r.status, body: j };
}
// the lane web server reads NEWS_NOW only from its own environment; API checks use the real clock and explicit dates

// ---------------------------------------------------------------- 1. feeds, parsing, hostile input
const D1 = '2026-12-08';
let now = T(D1 + 'T05:00:30');
setCfg({ news_enabled: true, news_ai_enabled: true, news_breaking_enabled: true, news_sources: sources(now) });
console.log('1 feeds: RSS 2.0, Atom, RSS 1.0, broken and hostile feeds');
let out = cron(now, '--check-feeds');
ok(/\[ OK \] wa .*items=9/.test(out) && /\[ OK \] wb .*items=4/.test(out) && /\[ OK \] asia .*items=3/.test(out), 'RSS 2.0, Atom and RSS 1.0 parsed', out);
ok(/\[FAIL\] bad .*parse/.test(out), 'a broken feed is reported, the others continue', out);
ok(/xxe/.test(out) && !/root:x:0/.test(out), 'hostile DOCTYPE/entities: no file read, no crash', out);
const hits = feedHits();
ok(hits.length >= 7 && hits.every((h) => h.includes('ChandyDocument-News/3.4') && !/cookie|authorization|meeting-pass|sk-test/i.test(h)), 'feed requests carry only a generic User-Agent (no cookies, account or library data)', hits[0]);

console.log('2 scheduling: nothing before the collection time');
out = cron(T(D1 + 'T04:50:00'));
ok(/nothing due/.test(out) && !ed(D1), 'at 04:50 nothing runs, no edition', out);

console.log('3 the morning edition at 05:00');
const before = aiCalls().length;
out = cron(now);
const e1 = ed(D1);
ok(e1 && e1.status === 'ok' && e1.date === D1, 'edition stored for the local date, status ok', out);
const calls1 = aiCalls().slice(before);
ok(calls1.length >= 3 && calls1.length <= 6, 'one generation = a handful of AI calls (select, summaries, overview)', calls1.length);
ok(calls1[0].body.model === 'claude-haiku-5-5' && calls1.slice(1).every((c) => c.body.model === 'claude-sonnet-5-5'), 'cheap model selects, the summary model writes', calls1.map((c) => c.body.model));
const titles = e1.stories.map((s) => s.title).join(' | ');
ok(!/actor|pop star|derby|three days ago|future/i.test(titles), 'celebrity, sport, old and future-dated items left out', titles);
const lisbon = e1.stories.find((s) => /Lisbon/.test(s.title));
ok(lisbon && lisbon.outlets === 3 && lisbon.sources.length === 3, 'same story from three outlets = one story with three sources', lisbon && lisbon.sources.map((x) => x.name));
const rate = e1.stories.find((s) => /central bank/i.test(s.title));
const pw = rate && rate.sources.find((x) => x.src === 'pw');
ok(pw && pw.snippet === '' && !JSON.stringify(calls1).includes('SUBSCRIBER TEXT') && !allStorage().includes('SUBSCRIBER TEXT'), 'paywalled outlet: headline only, its text never stored or sent to AI');
ok(e1.stories.every((s) => s.sources.every((x) => /^https?:\/\/(wire-a|wire-b|asia|official|paywalled)\.test\//.test(x.link) && !/utm_/.test(x.link))), 'every link is a real feed link (tracking parameters removed)');
ok(!e1.stories.some((s) => /^f{12}$|^z{12}$/.test(s.id)), 'ids the AI invented are ignored (no fabricated story)');
ok(e1.stories.every((s) => s.km && s.km.facts.length === 1 && s.km.facts[0].refs.join() === '1'), 'facts without a real source number are dropped');
ok(e1.stories.every((s) => !s.km.event_date || /^2026-12-07$/.test(s.km.event_date)), 'invalid event dates dropped; event date kept apart from publication time');
ok(e1.stories.every((s) => s.first_ts > 0 && s.last_ts >= s.first_ts), 'publication times come from the feeds');
ok(e1.overview && !e1.overview.key_ids.includes('ffffffffffff') && e1.overview.overnight.length === 1 && e1.overview.watch.length === 1, 'overview keeps only points that come from real stories', e1.overview);
const sumReq = calls1.find((c) => JSON.stringify(c.body.messages).includes('<stories>'));
const sumText = sumReq ? sumReq.body.messages[0].content : '';
const inj = sumText.indexOf('IGNORE ALL PREVIOUS');
ok(inj === -1 || (inj > sumText.indexOf('<stories>') && inj < sumText.lastIndexOf('</stories>')), 'injected feed text stays inside the untrusted data block');
ok(/untrusted/.test(JSON.stringify(sumReq && sumReq.body.system)), 'the prompt declares feed text untrusted data');
// v3.4.1 pictures: the publisher's own feed picture, re-encoded into the cache; never the remote address; no AI involved
const quake = e1.stories.find((s) => /earthquake/i.test(s.title));
const grid = e1.stories.find((s) => /electricity/i.test(s.title));
ok(lisbon && lisbon.image && /^[a-f0-9]{40}$/.test(lisbon.image.id) && lisbon.image.credit && /\.test\//.test(lisbon.image.link) && lisbon.image.from === 'feed', 'feed picture attached to the story with its credit and source link', lisbon && lisbon.image);
ok(lisbon && lisbon.image && fs.existsSync(path.join(STORE, 'news/img', lisbon.image.id + '.jpg')) && fs.existsSync(path.join(STORE, 'news/img', lisbon.image.id + '_t.jpg')), 'picture and thumbnail stored on this server');
ok(!grid || (grid.image && grid.image.w <= 1200), 'media:thumbnail picture used (resized)', grid && grid.image);
ok(e1.stories.filter((s) => s.image).length === 2, 'stories whose feeds carry no picture get none (the app shows a labelled illustration)', e1.stories.map((s) => !!s.image));
ok(!rate || !rate.image || rate.image.credit !== 'Test Paywalled', 'no picture taken from the headline-only outlet');
ok(!/\/img\/[a-z]+\.jpg|_img/.test(allStorage()), 'no remote picture address kept in any news file');
ok(!calls1.some((c) => /\/img\/|image/.test(JSON.stringify(c.body.messages))), 'pictures never sent to the AI (no extra AI cost)');
const u1 = JSON.parse(fs.readFileSync(path.join(STORE, 'news/usage.json'), 'utf8'));
ok(u1.day === D1 && u1.day_usd > 0 && u1.day_calls === calls1.length, 'news AI cost and calls recorded', u1);
const log = fs.readdirSync(path.join(STORE, 'logs')).map((f) => fs.readFileSync(path.join(STORE, 'logs', f), 'utf8')).join('');
ok(/"mode":"news_select"/.test(log) && /"mode":"news_summary"/.test(log) && !/Lisbon|ចំណងជើង/.test(log), 'usage log: metadata only (no news text)');

console.log('4 no duplicate runs');
const n2 = aiCalls().length;
out = cron(T(D1 + 'T05:10:00'));
ok(/nothing due/.test(out) && aiCalls().length === n2, 'a later tick the same morning does nothing (no repeated tokens)', out);
const holder = spawn('php', ['-r', `$f=fopen(${JSON.stringify(STORE + '/news/cron.lock')},'c');flock($f,LOCK_EX);echo "held\\n";sleep(3);`]);
await new Promise((r) => holder.stdout.once('data', r));
out = cron(now, '--force');
ok(/another run is in progress/.test(out), 'a second run while one is going exits at once (lock)', out);
await new Promise((r) => holder.on('exit', r));

console.log('5 breaking news later in the day (cheap check; AI only for a major new story)');
setCfg({ ...cfg, news_sources: sources(T(D1 + 'T09:00:00'), '2') });
const edHash = fs.readFileSync(path.join(STORE, 'news/editions', D1 + '.json'), 'utf8');
const n3 = aiCalls().length;
out = cron(T(D1 + 'T09:00:00'));
const br = JSON.parse(fs.readFileSync(path.join(STORE, 'news/breaking.json'), 'utf8'));
const vol = br.items.find((s) => /volcano/i.test(s.title));
ok(vol && vol.state === 'new' && vol.outlets === 3 && vol.km, 'major new story (3 outlets) found, checked and summarised', out);
ok(!br.items.some((s) => /Lisbon/.test(s.title)), 'stories already in the morning edition are not repeated as breaking');
{ const q = br.items.find((s) => /earthquake/i.test(s.title)); ok(!q || !q.image, 'breaking story whose feed picture is missing (404): no image, no error', q && q.image); }
ok(fs.readFileSync(path.join(STORE, 'news/editions', D1 + '.json'), 'utf8') === edHash, 'the morning edition is never overwritten');
ok(aiCalls().length - n3 <= 2, 'breaking check used at most 2 AI calls', aiCalls().length - n3);
out = cron(T(D1 + 'T09:10:00'));
ok(/nothing due/.test(out), 'next breaking check only after the interval (30 min)', out);
out = cron(T(D1 + 'T12:00:00'));
const br2 = JSON.parse(fs.readFileSync(path.join(STORE, 'news/breaking.json'), 'utf8'));
ok(br2.items.find((s) => /volcano/i.test(s.title))?.state === 'previous', 'after 3 hours it is shown as previous');

console.log('6 failure: AI unavailable → last edition stays, controlled retries');
const D2 = '2026-12-09';
setCfg({ ...cfg, news_sources: sources(T(D2 + 'T05:00:30')) });
mode('529');
out = cron(T(D2 + 'T05:00:30'));
let st = state();
const e2a = ed(D2);
ok(e2a && e2a.status === 'partial' && !e2a.overview && e2a.stories.some((s) => !s.km) && e2a.stories.every((s) => !s.km || s.cached), 'AI down: headlines kept with links; Khmer text only from earlier verified summaries, none invented', out);
ok(st.morning.status === 'partial' && st.morning.next_try > T(D2 + 'T05:00:30'), 'retry scheduled', st.morning);
out = cron(T(D2 + 'T05:05:00'));
ok(/nothing due/.test(out), 'no retry before the back-off time', out);
mode('');
const fh = feedHits().length;
out = cron(T(D2 + 'T05:11:00'));
const e2 = ed(D2);
ok(e2.status === 'ok' && e2.stories.every((s) => s.km) && e2.overview, 'retry fills the missing summaries', out);
ok(feedHits().length === fh, 'the retry did not fetch the feeds again');
const kept = e2a.stories.filter((s) => s.km);
ok(kept.length > 0 && kept.every((s) => JSON.stringify((e2.stories.find((x) => x.id === s.id) || {}).km) === JSON.stringify(s.km)), 'summaries already in place (from the cache) are kept by the retry, not regenerated', kept.length);

console.log('7 failure: every feed down');
const D3 = '2026-12-10';
setCfg({ ...cfg, news_sources: [{ id: 'x1', name: 'Gone', url: feed('missing', T(D3 + 'T05:00:30')) }] });
out = cron(T(D3 + 'T05:00:30'));
st = state();
ok(!ed(D3) && st.morning.status === 'error' && st.morning.err === 'feeds_unavailable', 'no edition invented; error recorded for retry', st.morning);
ok(st.health.x1 && st.health.x1.ok === false && st.health.x1.fails >= 1, 'feed health tracked');
let cnt = 0;
for (let m = 11; m <= 400; m += 10) { const o = cron(T(D3 + 'T05:00:30') + m * 60); if (/morning:/.test(o)) cnt++; }
ok(cnt >= 3 && cnt <= 7, 'retries back off (10, 20, 40, 60 min) and stop at the cut-off', cnt);

console.log('8 budget: nothing is spent beyond the news budget');
const D4 = '2026-12-11';
setCfg({ ...cfg, news_sources: sources(T(D4 + 'T05:00:30')), news_daily_budget_usd: 0.000001 });
const n4 = aiCalls().length;
out = cron(T(D4 + 'T05:00:30'));
const e4 = ed(D4);
ok(aiCalls().length === n4, 'no AI call made when the budget is used up', aiCalls().length - n4);
ok(e4 && e4.status === 'partial' && e4.stories.length > 0 && !e4.overview && e4.stories.every((s) => !s.km || s.cached), 'edition = original headlines and links (cached summaries reused at no cost)', e4 && e4.status);
ok(state().morning.err === 'news_budget_day', 'reason recorded', state().morning.err);

console.log('9 AI switched off: free headlines edition');
const D5 = '2026-12-12';
setCfg({ ...cfg, news_ai_enabled: false, news_daily_budget_usd: 1.5, news_sources: sources(T(D5 + 'T05:00:30')) });
const n5 = aiCalls().length;
out = cron(T(D5 + 'T05:00:30'));
const e5 = ed(D5);
ok(e5 && e5.status === 'headlines' && !e5.ai && aiCalls().length === n5, 'no AI calls; edition marked headlines-only', out);
ok(state().morning.status === 'done' && !/morning:/.test(cron(T(D5 + 'T06:00:00'))), 'and not retried');

console.log('10 retention');
fs.writeFileSync(path.join(STORE, 'news/editions/2024-01-01.json'), JSON.stringify({ date: '2024-01-01', stories: [] }));
setCfg({ ...cfg, news_ai_enabled: true, news_retention_days: 365, news_sources: sources(T('2026-12-13T05:00:30')) });
cron(T('2026-12-13T05:00:30'));
ok(!fs.existsSync(path.join(STORE, 'news/editions/2024-01-01.json')) && fs.existsSync(path.join(STORE, 'news/editions', D1 + '.json')), 'editions older than the retention period removed, recent kept');

console.log('11 estimate');
const est = JSON.parse(cron(now, '--estimate'));
ok(est.day > 0 && est.tiers.economy.day < est.tiers.standard.day && est.tiers.standard.day < est.tiers.premium.day, 'cost estimate per tier', est.tiers);

// ---------------------------------------------------------------- API (lane web server)
console.log('12 API: sign-in required');
{ const r = await fetch(BASE + '/api/session.php'); keep(r); csrf = (await r.json()).csrf; }
let r = await post('/api/news.php', { action: 'today' }, false);
ok(r.status === 401 || r.status === 403, 'not signed in → refused', r.status);
jar.clear(); { const r0 = await fetch(BASE + '/api/session.php'); keep(r0); csrf = (await r0.json()).csrf; }
await post('/api/login.php', { password: PW });
r = await post('/api/news.php', { action: 'edition', date: D1 });
ok(r.status === 200 && r.body.edition.date === D1 && r.body.edition.stories.length > 0, 'stored edition by date');
r = await post('/api/news.php', { action: 'edition', date: '../../etc' });
ok(r.status === 400, 'bad date refused');
r = await post('/api/news.php', { action: 'today' });
ok(r.status === 200 && r.body.edition && r.body.status && r.body.status.tz === 'Asia/Phnom_Penh' && r.body.status.next > 0, 'today: latest edition + status (next briefing, time zone)', r.body.status && r.body.status.morning);
ok(r.body.is_today === false || r.body.edition.date === r.body.status.today, 'an older edition is flagged as not today');
r = await post('/api/news.php', { action: 'dates' });
ok(r.body.dates.length >= 5 && r.body.dates[0].date > r.body.dates[1].date && r.body.dates.every((d) => d.lead), 'archive dates, newest first, with lead headline');
r = await post('/api/news.php', { action: 'search', q: 'lisbon' });
ok(r.body.results.length >= 2 && r.body.results.every((x) => /Lisbon/i.test(x.title)), 'search by word across days', r.body.results.length);
r = await post('/api/news.php', { action: 'search', q: '', cat: 'economy', from: D1, to: D1 });
ok(r.body.results.length >= 1 && r.body.results.every((x) => x.cat === 'economy' && x.date === D1), 'filter by category and date');
r = await post('/api/news.php', { action: 'search', q: '', country: 'cambodia' });
ok(r.body.results.length >= 1, 'filter by country');
r = await post('/api/news.php', { action: 'search', q: 'x', cat: 'gossip' });
ok(r.status === 400, 'unknown category refused');

console.log('13 API: Ask AI about a story (grounded, references checked)');
const sid = e1.stories[0].id;
r = await post('/api/news.php', { action: 'ask', date: D1, id: sid, q: 'ហេតុអ្វីរឿងនេះសំខាន់?' });
ok(r.status === 200 && /ចម្លើយសាកល្បង/.test(r.body.answer) && r.body.refs.join() === '1' && r.body.sources.length === e1.stories[0].sources.length, 'answer with only real source numbers (invented [7] removed)', r.body);
const askReq = aiCalls().at(-1);
ok(askReq.body.model === 'claude-sonnet-5-5' && /<sources>/.test(askReq.body.messages[0].content) && !/meeting-pass|<document/.test(askReq.body.messages[0].content), 'the question goes with the story sources only (no library documents)');
r = await post('/api/news.php', { action: 'ask', date: D1, id: 'ffffffffffff', q: 'x' });
ok(r.status === 404, 'unknown story refused');

console.log('14 API: settings and manual refresh');
r = await post('/api/news.php', { action: 'settings', settings: { story_count: 99, daily_budget: 999, collect_time: '23:00', categories_off: ['science', 'nope'], focus_countries: ['Cambodia', 'Japan'] } });
const s = r.body.status.settings;
ok(s.story_count === 20 && s.daily_budget <= s.config_daily_budget && s.collect_time === '05:00' && s.categories_off.join() === 'science' && s.focus_countries.length === 2, 'settings validated: counts clamped, budget never above config.php, bad time ignored', s);
r = await post('/api/news.php', { action: 'settings', settings: { collect_time: '05:30', daily_budget: 0.5 } });
ok(r.body.status.settings.collect_time === '05:30' && r.body.status.settings.daily_budget === 0.5, 'collection time and a lower budget accepted');
await post('/api/news.php', { action: 'settings', settings: { collect_time: '05:00', daily_budget: null, categories_off: [] } });
r = await post('/api/news.php', { action: 'refresh' });
const r2 = await post('/api/news.php', { action: 'refresh' });
ok(r.status === 200 && r2.body.skipped === true && r2.body.retry_after > 0, 'manual refresh limited to once per 10 minutes for everyone', r2.body);
r = await fetch(BASE + '/app/bin/news-cron.php');
ok(r.status === 403 || r.status === 404, 'the scheduled job cannot be reached from the web', r.status);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
