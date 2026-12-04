// v3.4 — Global Intelligence Centre pure helpers (public/assets/js/newscore.js). Synthetic stories only.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../../public/assets/js/newscore.js';

// 2026-12-07 22:30 UTC = 2026-12-08 05:30 in Phnom Penh (UTC+7)
const NOW = Date.UTC(2026, 11, 7, 22, 30) / 1000;
const km = (o = {}) => ({ headline: 'ចំណងជើងសាកល្បង', quick: 'សង្ខេបខ្លី។', detail: 'សេចក្តីលម្អិត។', facts: [{ text: 'ការពិត', refs: [1] }], tags: ['Energy'], countries: ['កម្ពុជា'], countries_en: ['Cambodia'], ...o });
const story = (id, o = {}) => ({ id, cat: 'economy', title: 'Test grid agreement signed in Lisbon', sources: [{ n: 1, name: 'Test Wire', title: 'T', link: 'https://wire.test/a', ts: NOW - 3600 }], last_ts: NOW - 3600, km: km(), ...o });

test('dates are shown in Phnom Penh time, in Khmer digits', () => {
  const p = N.parts(NOW);
  assert.equal(p.ymd, '2026-12-08');
  assert.equal(N.timeOf(NOW), '០៥:៣០');
  assert.equal(N.timeOf(NOW, 'en'), '05:30');
  assert.equal(N.dateLong('2026-12-08'), 'ថ្ងៃអង្គារ ទី៨ ខែធ្នូ ឆ្នាំ២០២៦');
  assert.equal(N.dateLong('2026-12-08', 'en'), 'Tuesday 8 December 2026');
  assert.equal(N.dateShort('2026-12-08', 'en'), '8 Dec 2026');
  assert.equal(N.dateLong('bad'), '');
  assert.match(N.whenOf(NOW - 600, NOW), /^ថ្ងៃនេះ /);
  assert.match(N.whenOf(NOW - 86400, NOW), /^ម្សិលមិញ /);
  assert.match(N.whenOf(NOW - 3 * 86400, NOW, 'en'), /^5 Dec 2026 /);
  assert.equal(N.ago(NOW - 300, NOW, 'en'), '5 min ago');
  assert.equal(N.ago(NOW - 7200, NOW), '២ ម៉ោងមុន');
});

test('freshness: today, older edition with failed or pending run, none', () => {
  const st = (s) => ({ today: '2026-12-08', morning: { status: s } });
  assert.equal(N.freshness({ date: '2026-12-08', status: 'ok' }, st('done'), NOW).kind, 'today');
  const old = N.freshness({ date: '2026-12-07', status: 'ok' }, st('error'), NOW);
  assert.equal(old.kind, 'old'); assert.equal(old.failed, true);
  assert.equal(N.freshness({ date: '2026-12-07' }, st('waiting'), NOW).pending, true);
  assert.equal(N.freshness({ date: '2026-12-08', status: 'headlines' }, st('done'), NOW).headlines, true);
  assert.deepEqual(N.freshness(null, st('error'), NOW), { kind: 'none', failed: true });
  // without server status the device clock (Phnom Penh) decides
  assert.equal(N.freshness({ date: '2026-12-08' }, null, NOW).kind, 'today');
});

test('normData: defaults, clamps, drops junk, keeps maps keyed for field-by-field sync merge', () => {
  const d = N.normData(null);
  assert.deepEqual(d.prefs, { ...N.PREF_DEFAULTS });
  assert.deepEqual([d.marks, d.notes, d.follow, d.read], [{}, {}, {}, {}]);
  const v = N.normData({
    prefs: { mode: 'detail', lang: 'xx', rate: 9, alerts: 1, cats: ['economy', 'gossip'], countries: ['Cambodia', 5] },
    marks: { a: { date: '2026-12-08', title: 'T', cat: 'nope' }, b: { title: 'no date' }, c: 'x' },
    notes: { a: { text: 'n', at: 5 }, b: { text: 7 } },
    follow: { Energy: 10, Bad: 0 }, read: { a: 3, b: -1 }, extra: { evil: 1 },
  });
  assert.equal(v.prefs.mode, 'detail'); assert.equal(v.prefs.lang, 'km'); assert.equal(v.prefs.rate, 1.6); assert.equal(v.prefs.alerts, true);
  assert.deepEqual(v.prefs.cats, ['economy']); assert.deepEqual(v.prefs.countries, ['Cambodia']);
  assert.deepEqual(Object.keys(v.marks), ['a']); assert.equal(v.marks.a.cat, 'top');
  assert.deepEqual(Object.keys(v.notes), ['a']);
  assert.deepEqual(v.follow, { Energy: 10 }); assert.deepEqual(v.read, { a: 3 });
  assert.equal(v.extra, undefined);
  const t = N.trimRead({ old: NOW - 61 * 86400, new: NOW - 10 }, NOW);
  assert.deepEqual(Object.keys(t), ['new']);
});

test('filters: category, country, followed topics, words; headline falls back to the original', () => {
  const a = story('a'), b = story('b', { cat: 'security', title: 'Test border talks', km: km({ tags: ['Defence'], countries_en: ['Thailand'], countries: ['ថៃ'], headline: 'ចរចាព្រំដែន' }) }), c = story('c', { km: null, title: 'Headline only story' });
  const all = [a, b, c];
  assert.deepEqual(N.filterStories(all, { cat: 'security' }).map((s) => s.id), ['b']);
  assert.deepEqual(N.filterStories(all, { country: 'thai' }).map((s) => s.id), ['b']);
  assert.deepEqual(N.filterStories(all, { followed: true }, { energy: 1 }).map((s) => s.id), ['a']);
  assert.deepEqual(N.filterStories(all, { q: 'lisbon grid' }).map((s) => s.id), ['a']);
  assert.deepEqual(N.filterStories(all, { q: 'ចរចា' }).map((s) => s.id), ['b']);
  assert.equal(N.filterStories(all, { cat: 'all' }).length, 3);
  assert.equal(N.headline(c), 'Headline only story');
  assert.equal(N.headline(a, 'en'), a.title);
  assert.deepEqual(N.topicsOf(a), ['Energy', 'Cambodia']);
  assert.deepEqual(N.related(a, [a, b, story('d')]).map((s) => s.id), ['d']);
});

test('read aloud: overview first, then stories with a summary; quick or detailed', () => {
  const e = { date: '2026-12-08', overview: { lead: 'នាំមុខ', economy: 'សេដ្ឋកិច្ច' }, stories: [story('a'), story('c', { km: null })] };
  const q = N.briefingQueue(e);
  assert.deepEqual(q.map((x) => x.id), ['overview', 'a']);
  assert.match(q[0].text, /^ទិដ្ឋភាពទូទៅ.*នាំមុខ.*សេដ្ឋកិច្ច/);
  assert.equal(N.speechOf(story('a')), 'ចំណងជើងសាកល្បង។ សង្ខេបខ្លី។');
  assert.equal(N.speechOf(story('a'), 'detail'), 'ចំណងជើងសាកល្បង។ សេចក្តីលម្អិត។');
  assert.equal(N.speechOf(story('c', { km: null, title: 'Headline only story' })), 'Headline only story');
});

test('export text keeps the original headline, dates, fact references, sources with links and the AI note', () => {
  const L = { published: 'P', eventDate: 'E', edition: 'Ed', notGiven: '-', facts: 'F', background: 'B', why: 'W', implications: 'I', cambodia: 'C', uncertainty: 'U', noSummary: 'NS', sources: 'S', aiNote: 'AI-NOTE', title: 'TITLE', overview: 'OV', diplomacy: 'D', economy: 'EC', risks: 'R', watch: 'WA' };
  const s = story('a', { km: km({ event_date: '2026-12-06', why: 'ហេតុអ្វី' }) });
  const txt = N.storyText(s, '2026-12-08', L, 'km', NOW);
  assert.match(txt, /^ចំណងជើងសាកល្បង\n\(Test grid agreement signed in Lisbon\)/);
  assert.match(txt, /E: ៦ ធ្នូ ២០២៦ · Ed: ៨ ធ្នូ ២០២៦/);
  assert.match(txt, /• ការពិត \[1\]/);
  assert.match(txt, /W: ហេតុអ្វី/);
  assert.match(txt, /\[1\] Test Wire — T \(ថ្ងៃនេះ ០៤:៣០\)\nhttps:\/\/wire\.test\/a/);
  assert.match(txt, /AI-NOTE$/);
  assert.match(N.storyText(story('c', { km: null }), '2026-12-08', L, 'km', NOW), /\nNS\n/);
  const e = N.editionText({ date: '2026-12-08', generated_at: NOW, overview: { lead: 'នាំមុខ', watch: [{ text: 'ព្រឹត្តិការណ៍', when: '10 Dec' }] }, stories: [s] }, L);
  assert.match(e, /^TITLE\nថ្ងៃអង្គារ ទី៨ ខែធ្នូ ឆ្នាំ២០២៦\n\nOV\nនាំមុខ/);
  assert.match(e, /• ព្រឹត្តិការណ៍ \(10 Dec\)/);
  assert.equal(e.match(/AI-NOTE/g).length, 1);
});
