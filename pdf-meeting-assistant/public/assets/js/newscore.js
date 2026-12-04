// v3.4 Global Intelligence Centre — pure helpers (no DOM): dates, reading text, export text, preferences, filters.
// Unit-tested in tests/unit/newscore.test.mjs.
import { khmerDigits } from './calcore.js';

export const CATS = ['top', 'politics', 'security', 'economy', 'cambodia', 'governance', 'law', 'science', 'environment'];
export const TZ = 'Asia/Phnom_Penh';
const KM_MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
const KM_DAYS = ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Parts of a Unix time in the briefing's time zone. */
export function parts(ts, tz = TZ) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });
  const o = {};
  for (const p of f.formatToParts(new Date(ts * 1000))) o[p.type] = p.value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday);
  return { y: +o.year, m: +o.month, d: +o.day, hh: o.hour, mm: o.minute, wd, ymd: `${o.year}-${o.month}-${o.day}` };
}

/** "ថ្ងៃអង្គារ ទី៨ ខែធ្នូ ឆ្នាំ២០២៦" / "Tuesday 8 December 2026" from YYYY-MM-DD. */
export function dateLong(ymd, lang = 'km') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || '')) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (lang === 'en') return `${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][wd]} ${d} ${EN_MONTHS[m - 1]} ${y}`;
  return `ថ្ងៃ${KM_DAYS[wd]} ទី${khmerDigits(String(d))} ខែ${KM_MONTHS[m - 1]} ឆ្នាំ${khmerDigits(String(y))}`;
}
export function dateShort(ymd, lang = 'km') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || '')) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  return lang === 'en' ? `${d} ${EN_MONTHS[m - 1].slice(0, 3)} ${y}` : `${khmerDigits(String(d))} ${KM_MONTHS[m - 1]} ${khmerDigits(String(y))}`;
}
/** Time of day "០៥:៤២" (Phnom Penh). */
export function timeOf(ts, lang = 'km', tz = TZ) {
  if (!ts) return '';
  const p = parts(ts, tz);
  const s = `${p.hh}:${p.mm}`;
  return lang === 'en' ? s : khmerDigits(s);
}
/** "ថ្ងៃនេះ ០៥:៤២" / "ម្សិលមិញ ២២:១០" / "៧ ធ្នូ ២២:១០" relative to now. */
export function whenOf(ts, now, lang = 'km', tz = TZ) {
  if (!ts) return '';
  const a = parts(ts, tz).ymd, b = parts(now, tz).ymd;
  const yest = parts(now - 86400, tz).ymd;
  const day = a === b ? (lang === 'en' ? 'Today' : 'ថ្ងៃនេះ') : a === yest ? (lang === 'en' ? 'Yesterday' : 'ម្សិលមិញ') : dateShort(a, lang);
  return day + ' ' + timeOf(ts, lang, tz);
}
/** Minutes/hours ago, for the freshness indicator. */
export function ago(ts, now, lang = 'km') {
  const m = Math.max(0, Math.round((now - ts) / 60));
  if (lang === 'en') return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
  return m < 60 ? `${khmerDigits(String(m))} នាទីមុន` : m < 48 * 60 ? `${khmerDigits(String(Math.round(m / 60)))} ម៉ោងមុន` : `${khmerDigits(String(Math.round(m / 1440)))} ថ្ងៃមុន`;
}

/**
 * How fresh the shown edition is: 'today' (today's edition), 'old' (an earlier edition: today's is not ready or
 * failed), 'none'. Plus whether today's run failed.
 */
export function freshness(edition, status, now) {
  if (!edition) return { kind: 'none', failed: !!status && ['error'].includes(status.morning && status.morning.status) };
  const today = status ? status.today : parts(now).ymd;
  const kind = edition.date === today ? 'today' : 'old';
  const ms = status && status.morning ? status.morning.status : '';
  return { kind, failed: kind === 'old' && (ms === 'error' || ms === 'partial'), pending: kind === 'old' && (ms === 'pending' || ms === 'running' || ms === 'waiting'), partial: edition.status === 'partial', headlines: edition.status === 'headlines' };
}

// ------------------------------------------------------------------ preferences (synced through the vault as kv 'news')
export const PREF_DEFAULTS = Object.freeze({ mode: 'quick', lang: 'km', rate: 0.95, alerts: false, cats: [], countries: [] });

/** Normalise the synced object: maps keyed by id/topic so two devices merge field by field. */
export function normData(v) {
  const o = v && typeof v === 'object' ? v : {};
  const map = (x, f) => { const out = {}; if (x && typeof x === 'object' && !Array.isArray(x)) for (const k of Object.keys(x).slice(0, 2000)) { const y = f(x[k], k); if (y !== undefined) out[k] = y; } return out; };
  const str = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
  const prefs = { ...PREF_DEFAULTS, ...(o.prefs && typeof o.prefs === 'object' ? o.prefs : {}) };
  prefs.mode = prefs.mode === 'detail' ? 'detail' : 'quick';
  prefs.lang = prefs.lang === 'en' ? 'en' : 'km';
  prefs.rate = Math.max(0.6, Math.min(1.6, Number(prefs.rate) || 0.95));
  prefs.alerts = !!prefs.alerts;
  prefs.cats = Array.isArray(prefs.cats) ? prefs.cats.filter((c) => CATS.includes(c)) : [];
  prefs.countries = Array.isArray(prefs.countries) ? prefs.countries.map((c) => str(c, 60)).filter(Boolean).slice(0, 20) : [];
  return {
    prefs,
    // bookmark: everything needed to show it again even after the edition is removed from the server
    marks: map(o.marks, (b) => (b && typeof b === 'object' && b.date ? { date: str(b.date, 10), at: +b.at || 0, title: str(b.title, 400), headline: str(b.headline, 400), cat: CATS.includes(b.cat) ? b.cat : 'top', link: str(b.link, 1000), source: str(b.source, 120) } : undefined)),
    notes: map(o.notes, (n) => (n && typeof n === 'object' && typeof n.text === 'string' ? { text: n.text.slice(0, 5000), at: +n.at || 0, date: str(n.date, 10) } : undefined)),
    follow: map(o.follow, (f) => (+f > 0 ? +f : undefined)),
    read: map(o.read, (r) => (+r > 0 ? +r : undefined)),
  };
}
/** Keep the read history short (last 60 days, at most 1500 stories). */
export function trimRead(read, now) {
  const keep = Object.entries(read || {}).filter(([, ts]) => ts > now - 60 * 86400).sort((a, b) => b[1] - a[1]).slice(0, 1500);
  return Object.fromEntries(keep);
}

// ------------------------------------------------------------------ stories
export const headline = (s, lang = 'km') => (lang === 'km' && s.km && s.km.headline) || s.title;
/** The stories to show, in order: main first, then by importance. Filters: cat, country, followed only, query. */
export function filterStories(stories, f = {}, follow = {}) {
  const q = String(f.q || '').toLowerCase().trim();
  const fol = Object.keys(follow || {}).map((x) => x.toLowerCase());
  return (stories || []).filter((s) => {
    if (f.cat && f.cat !== 'all' && s.cat !== f.cat) return false;
    if (f.country) {
      const cs = [...((s.km && s.km.countries_en) || []), ...((s.km && s.km.countries) || [])].map((x) => x.toLowerCase());
      if (!cs.some((c) => c.includes(f.country.toLowerCase()))) return false;
    }
    if (f.followed && !fol.some((t) => topicsOf(s).some((x) => x.toLowerCase() === t))) return false;
    if (q) {
      const hay = [s.title, s.km && s.km.headline, s.km && s.km.quick, ...(s.km ? s.km.tags : []), ...s.sources.map((x) => x.name)].join(' ').toLowerCase();
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}
/** Topics a story can be followed by: its tags and countries (English, as the server stores them). */
export function topicsOf(s) { return [...new Set([...((s.km && s.km.tags) || []), ...((s.km && s.km.countries_en) || [])])]; }
/** Stories that share a topic, a country or most headline words with this one (same edition or archive list). */
export function related(story, pool, max = 4) {
  const tops = new Set(topicsOf(story).map((x) => x.toLowerCase()));
  const words = new Set(String(story.title).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 4));
  return (pool || []).filter((s) => s.id !== story.id).map((s) => {
    let sc = topicsOf(s).filter((x) => tops.has(x.toLowerCase())).length * 2;
    sc += String(s.title).toLowerCase().split(/[^a-z0-9]+/).filter((w) => words.has(w)).length;
    return { s, sc };
  }).filter((x) => x.sc >= 2).sort((a, b) => b.sc - a.sc).slice(0, max).map((x) => x.s);
}

// ------------------------------------------------------------------ reading aloud and exports (plain text)
const nl = (s) => String(s || '').trim();
/** What is read aloud for one story (headline, then the short or detailed text). */
export function speechOf(s, mode = 'quick') {
  if (!s.km) return s.title;
  return [s.km.headline, mode === 'detail' ? (s.km.detail || s.km.quick) : s.km.quick].filter(Boolean).join('។ ');
}
/** The whole briefing as a list of readable pieces (overview first, then each story). */
export function briefingQueue(edition, mode = 'quick', order = null) {
  const q = [];
  const ov = edition && edition.overview;
  if (ov && ov.lead) q.push({ id: 'overview', text: ['ទិដ្ឋភាពទូទៅនៃព័ត៌មានពិភពលោកប្រចាំថ្ងៃ', ov.lead, ov.diplomacy, ov.economy, ov.risks, ov.cambodia].filter(Boolean).join('។ ') });
  for (const s of order || (edition ? edition.stories : [])) if (s.km) q.push({ id: s.id, text: speechOf(s, mode) });
  return q;
}
/** A story as text for Word, the library or sharing — with its sources, links and dates. */
export function storyText(s, edDate, labels, lang = 'km', now = 0) {
  const L = labels;
  const out = [headline(s, lang)];
  if (s.km && lang === 'km') out.push(`(${s.title})`);
  out.push(`${L.published}: ${s.last_ts ? whenOf(s.last_ts, now || s.last_ts, lang) : L.notGiven}${s.km && s.km.event_date ? ` · ${L.eventDate}: ${dateShort(s.km.event_date, lang)}` : ''} · ${L.edition}: ${dateShort(edDate, lang)}`);
  out.push('');
  if (s.km) {
    out.push(nl(s.km.detail || s.km.quick), '');
    if (s.km.facts.length) { out.push(L.facts + ':'); for (const f of s.km.facts) out.push(`• ${f.text} [${f.refs.join('][')}]`); out.push(''); }
    for (const [k, v] of [['background', s.km.background], ['why', s.km.why], ['implications', s.km.implications], ['cambodia', s.km.cambodia], ['uncertainty', s.km.uncertainty]]) if (v) out.push(`${L[k]}: ${nl(v)}`, '');
  } else out.push(L.noSummary, '');
  out.push(L.sources + ':');
  for (const x of s.sources) out.push(`[${x.n}] ${x.name} — ${x.title}${x.ts ? ' (' + whenOf(x.ts, now || x.ts, lang) + ')' : ''}\n${x.link}`);
  out.push('', L.aiNote);
  return out.join('\n');
}
/** The whole edition as text (overview, then main stories). */
export function editionText(e, labels, lang = 'km') {
  const L = labels;
  const out = [L.title, dateLong(e.date, lang), ''];
  const ov = e.overview;
  if (ov) {
    out.push(L.overview, nl(ov.lead), '');
    for (const [k, v] of [['diplomacy', ov.diplomacy], ['economy', ov.economy], ['risks', ov.risks], ['cambodia', ov.cambodia]]) if (v) out.push(`${L[k]}: ${nl(v)}`);
    if (ov.watch && ov.watch.length) { out.push('', L.watch + ':'); for (const w of ov.watch) out.push(`• ${w.text}${w.when ? ' (' + w.when + ')' : ''}`); }
    out.push('', '────────', '');
  }
  for (const s of e.stories) { out.push(storyText(s, e.date, { ...L, aiNote: '' }, lang, e.generated_at).replace(/\n+$/, ''), '', '────────', ''); }
  out.push(L.aiNote);
  return out.join('\n');
}
