// PREVIEW ONLY — simulated news server for the v3.4 Global Intelligence Centre. There is no server, no feed and no
// Claude in the preview: these are FICTIONAL SAMPLE stories (invented countries "ប្រទេស ក/ខ", example.org links),
// labelled as samples everywhere, in exactly the shapes the real api/news.php returns, so the page can be tried.
// They are not news and must never be presented as news.

const DAY = 86400;
const TZ_OFF = 7 * 3600;                                    // Asia/Phnom_Penh, no daylight saving
const ymd = (ts) => new Date((ts + TZ_OFF) * 1000).toISOString().slice(0, 10);
const at = (date, hh, mm = 0) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hh, mm) / 1000 - TZ_OFF;
const S = '(គំរូ) ';                                         // "sample" prefix on every Khmer headline

const now = () => Math.floor(Date.now() / 1000);
const src = (n, name, slug, title, ts, tier = 1) => ({ n, src: name.toLowerCase().replace(/\W+/g, ''), name, title, link: `https://example.org/sample/${slug}`, ts, snippet: '', tier, region: 'world' });

// v3.4.1: SAMPLE pictures for the preview — abstract shapes labelled "SAMPLE PICTURE · PREVIEW", never a photograph of
// any event. preview-entry.js swaps the app's api/news-img.php addresses for these (there is no server here).
const PICS = { a1: ['#1f5f8b', '#f2c14e'], a3: ['#5b2a3c', '#e8d5b7'], b1: ['#1d6b5a', '#f4efe6'] };
const picId = (k) => (k + '0'.repeat(40)).replace(/[^a-f0-9]/g, 'c').slice(0, 40);
export function samplePicture(id, size) {
  const k = Object.keys(PICS).find((x) => picId(x) === id);
  const [bg, fg] = PICS[k] || ['#444', '#ccc'];
  const w = size === 't' ? 480 : 1200, h = Math.round(w * 9 / 16);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1200 675"><rect width="1200" height="675" fill="${bg}"/>`
    + [0, 1, 2, 3, 4].map((i) => `<rect x="${120 + i * 190}" y="${470 - i * 55}" width="120" height="${100 + i * 55}" rx="10" fill="${fg}" opacity=".9"/>`).join('')
    + `<circle cx="1010" cy="170" r="80" fill="${fg}"/><text x="40" y="70" font-family="sans-serif" font-size="34" fill="#fff">SAMPLE PICTURE · PREVIEW · NOT A NEWS PHOTO</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
const pic = (k) => (PICS[k] ? { image: { id: picId(k), w: 1200, h: 675, fmt: 'jpg', credit: 'Sample Outlet (preview)', link: 'https://example.org/sample/' + k, from: 'feed' } } : {});

function stories(date) {
  const t = (h, m) => at(date, h, m) - DAY;                  // published the evening before
  const mk = (id, cat, imp, rank, top, title, km, srcs) => ({ ...pic(id), id: id + date.replace(/-/g, '').slice(4), cat, importance: imp, rank, top, title,
    sources: srcs, outlets: srcs.length, first_ts: srcs[0].ts, last_ts: srcs[srcs.length - 1].ts, km: { orgs: [], people: [], uncertainty: '', event_date: '', ...km }, model: 'SIMULATED' });
  return [
    mk('a1', 'top', 9, 1, true, 'SAMPLE: Regional leaders agree on a joint power-grid plan',
      { headline: S + 'មេដឹកនាំតំបន់ឯកភាពលើផែនការបណ្តាញអគ្គិសនីរួម',
        quick: 'នេះជាអត្ថបទគំរូ៖ មេដឹកនាំនៃប្រទេសចំនួនបី បានឯកភាពលើផែនការតភ្ជាប់បណ្តាញអគ្គិសនីឆ្លងដែន ក្នុងគោលបំណងកាត់បន្ថយថ្លៃថាមពល និងពង្រឹងស្ថិរភាពនៃការផ្គត់ផ្គង់។',
        detail: 'នេះជាអត្ថបទគំរូ មិនមែនព័ត៌មានពិតទេ។ ក្នុងកម្មវិធីពិត កថាខណ្ឌនេះត្រូវបានសរសេរជាភាសាខ្មែរផ្លូវការ ដោយផ្អែកតែលើអត្ថបទពីប្រភពព័ត៌មានដែលបានផ្សព្វផ្សាយប៉ុណ្ណោះ។\n\nយោងតាមប្រភពគំរូ កិច្ចព្រមព្រៀងនេះនឹងត្រូវអនុវត្តជាដំណាក់កាល ចាប់ពីឆ្នាំក្រោយ។',
        facts: [{ text: 'ប្រទេសចំនួនបីបានចុះហត្ថលេខាលើផែនការ (គំរូ)', refs: [1] }, { text: 'ដំណាក់កាលទីមួយចាប់ផ្តើមឆ្នាំក្រោយ (គំរូ)', refs: [2] }],
        countries: ['ប្រទេស ក', 'ប្រទេស ខ'], orgs: ['អង្គការតំបន់គំរូ'],
        background: 'ផ្នែកសាវតាគំរូ៖ ការពិភាក្សាលើបណ្តាញរួមបានចាប់ផ្តើមជាច្រើនឆ្នាំមកហើយ។',
        why: 'ផ្នែកវិភាគគំរូ៖ ថ្លៃថាមពលជះឥទ្ធិពលដល់ការវិនិយោគ និងជីវភាពប្រជាជន។',
        implications: 'ផ្នែកវិភាគគំរូ៖ អាចបង្កើនពាណិជ្ជកម្មថាមពលក្នុងតំបន់។',
        cambodia: 'ផ្នែកវិភាគគំរូ៖ ក្នុងកម្មវិធីពិត ផ្នែកនេះបង្ហាញតែពេលមានទំនាក់ទំនងពិតប្រាកដជាមួយកម្ពុជា ឬអាស៊ាន។',
        tags: ['Energy', 'Regional cooperation'], countries_en: ['Country A', 'Country B'] },
      [src(1, 'Sample Wire', 'grid-1', 'SAMPLE: Leaders agree on joint grid plan', t(19, 10)), src(2, 'Sample Asia Desk', 'grid-2', 'SAMPLE: Three-country power grid deal', t(20, 5), 2)]),
    mk('a2', 'economy', 8, 2, true, 'SAMPLE: Central bank holds interest rate steady',
      { headline: S + 'ធនាគារកណ្តាលរក្សាអត្រាការប្រាក់ដដែល', quick: 'នេះជាអត្ថបទគំរូ៖ ធនាគារកណ្តាលនៃប្រទេសគំរូមួយ បានសម្រេចរក្សាអត្រាការប្រាក់គោល ដោយលើកឡើងពីអតិផរណាដែលកំពុងថយចុះ។',
        detail: 'អត្ថបទគំរូ៖ ការសម្រេចនេះត្រូវបានរំពឹងទុកដោយទីផ្សារ។', facts: [{ text: 'អត្រាការប្រាក់គោលមិនផ្លាស់ប្តូរ (គំរូ)', refs: [1] }],
        countries: ['ប្រទេស ខ'], why: 'ផ្នែកវិភាគគំរូ៖ ជះឥទ្ធិពលដល់ឥណទាន និងអត្រាប្តូរប្រាក់។', tags: ['Monetary policy'], countries_en: ['Country B'] },
      [src(1, 'Sample Wire', 'rate-1', 'SAMPLE: Central bank holds rate', t(21, 0))]),
    mk('a3', 'security', 8, 3, true, 'SAMPLE: Ceasefire talks resume after two-week pause',
      { headline: S + 'កិច្ចចរចាបទឈប់បាញ់ចាប់ផ្តើមឡើងវិញ', quick: 'នេះជាអត្ថបទគំរូ៖ ភាគីពាក់ព័ន្ធបានជួបចរចាសាជាថ្មី ក្រោមការសម្របសម្រួលរបស់អង្គការអន្តរជាតិគំរូ។',
        detail: 'អត្ថបទគំរូ។', facts: [{ text: 'កិច្ចចរចាធ្វើឡើងនៅទីក្រុងគំរូ (គំរូ)', refs: [1, 2] }], countries: ['ប្រទេស គ'],
        uncertainty: 'ឧទាហរណ៍នៃផ្នែក «ភាពមិនច្បាស់លាស់»៖ ប្រភពមិនទាន់បញ្ជាក់ពីរយៈពេលនៃកិច្ចចរចា។', tags: ['Diplomacy'], countries_en: ['Country C'] },
      [src(1, 'Sample Wire', 'talks-1', 'SAMPLE: Talks resume', t(18, 30)), src(2, 'Sample Official', 'talks-2', 'SAMPLE: Statement on talks', t(22, 0), 3)]),
    mk('a4', 'environment', 7, 4, true, 'SAMPLE: Report warns of stronger monsoon season',
      { headline: S + 'របាយការណ៍ព្រមានពីរដូវវស្សាខ្លាំងជាងមុន', quick: 'នេះជាអត្ថបទគំរូ៖ របាយការណ៍ឧតុនិយមគំរូ ព្យាករណ៍ពីភ្លៀងធ្លាក់ខ្លាំងជាងមធ្យម នៅរដូវខាងមុខ។',
        detail: 'អត្ថបទគំរូ។', facts: [{ text: 'ការព្យាករណ៍សម្រាប់រដូវខាងមុខ (គំរូ)', refs: [1] }], countries: ['ប្រទេស ក'], tags: ['Climate'], countries_en: ['Country A'] },
      [src(1, 'Sample Science Desk', 'monsoon', 'SAMPLE: Monsoon outlook', t(16, 45), 2)]),
    mk('a5', 'governance', 6, 5, true, 'SAMPLE: Parliament passes digital services law',
      { headline: S + 'សភាអនុម័តច្បាប់ស្តីពីសេវាឌីជីថល', quick: 'នេះជាអត្ថបទគំរូ៖ សភានៃប្រទេសគំរូមួយ បានអនុម័តច្បាប់ថ្មីស្តីពីសេវាឌីជីថល និងការការពារទិន្នន័យ។',
        detail: 'អត្ថបទគំរូ។', facts: [{ text: 'ច្បាប់ត្រូវបានអនុម័ត (គំរូ)', refs: [1] }], countries: ['ប្រទេស ខ'], tags: ['Digital policy'], countries_en: ['Country B'] },
      [src(1, 'Sample Wire', 'law', 'SAMPLE: Digital services law passed', t(23, 15))]),
    mk('b1', 'science', 5, 6, false, 'SAMPLE: New vaccine trial reports early results',
      { headline: S + 'ការសាកល្បងវ៉ាក់សាំងថ្មីរាយការណ៍លទ្ធផលដំបូង', quick: 'នេះជាអត្ថបទគំរូ៖ ក្រុមអ្នកស្រាវជ្រាវគំរូបានផ្សព្វផ្សាយលទ្ធផលដំបូងនៃការសាកល្បង។',
        detail: 'អត្ថបទគំរូ។', facts: [], countries: [], tags: ['Health'], countries_en: [] },
      [src(1, 'Sample Science Desk', 'vaccine', 'SAMPLE: Vaccine trial results', t(15, 0), 2)]),
    { ...mk('b2', 'politics', 4, 7, false, 'SAMPLE: Headline-only story (summary not available)', {}, [src(1, 'Sample Paywalled', 'paywalled', 'SAMPLE: Headline-only story', t(14, 20), 2)]), km: null },
  ];
}

function edition(date) {
  const st = stories(date);
  return { v: 1, date, tz: 'Asia/Phnom_Penh', generated_at: at(date, 5, 6), updated_at: at(date, 5, 9), status: 'ok', ai: true, stories: st,
    overview: { lead_id: st[0].id, lead: '(គំរូ) ទិដ្ឋភាពទូទៅនេះជាគំរូ៖ ក្នុងកម្មវិធីពិត វាសង្ខេបព្រឹត្តិការណ៍សំខាន់បំផុតនៃថ្ងៃ ដោយផ្អែកលើសេចក្តីសង្ខេបខាងក្រោម។',
      key_ids: st.slice(0, 5).map((s) => s.id), overnight: [{ text: '(គំរូ) ការវិវឌ្ឍពេលយប់៖ កិច្ចចរចាបទឈប់បាញ់ចាប់ផ្តើមឡើងវិញ។', ids: [st[2].id] }],
      diplomacy: '(គំរូ) ការទូត៖ ...', economy: '(គំរូ) សេដ្ឋកិច្ច៖ អត្រាការប្រាក់ និងថាមពល។', risks: '(គំរូ) ហានិភ័យ៖ អាកាសធាតុ។', cambodia: '(គំរូ) កម្ពុជា និងអាស៊ាន៖ ...',
      watch: [{ text: '(គំរូ) កិច្ចប្រជុំតំបន់សប្តាហ៍ក្រោយ', ids: [st[0].id], when: '' }], model: 'SIMULATED' },
    sources_ok: 12, sources_total: 12, items_read: 240, clusters: 96, usd: 0, models: { select: 'SIMULATED', summary: 'SIMULATED', overview: 'SIMULATED' } };
}

const settings = { collect_time: '05:00', story_count: 15, extra_count: 12, categories_off: [], focus_countries: [], breaking: true, daily_budget: 1.5, monthly_budget: 30, config_daily_budget: 1.5, config_monthly_budget: 30, retention_days: 365, sources_off: [] };
function status() {
  const n = now(), today = ymd(n), next = n >= at(today, 5) ? at(ymd(n + DAY), 6) : at(today, 6);
  return { enabled: true, ai: true, breaking: true, tz: 'Asia/Phnom_Penh', collect: settings.collect_time, ready_by: '06:00', today,
    morning: { status: 'done', attempts: 1, next_try: 0, err: '', finished_at: at(today, 5, 9) }, next, breaking_at: n,
    usage: { day: 0, month: 0, calls_day: 0, calls_month: 0, day_cap: settings.daily_budget, month_cap: settings.monthly_budget, history: [] },
    health: [{ id: 'sample', name: 'Sample sources (preview)', ok: true, at: at(today, 5), items: 240, fails: 0, headline_only: false }],
    all_sources: [{ id: 'sample', name: 'Sample sources (preview)' }], settings };
}
let breaking = null;
function breakingNow() {
  const n = now();
  if (!breaking) breaking = { date: ymd(n), added_today: 1, checked_at: n, items: [{ ...stories(ymd(n))[5], id: 'br' + n, title: 'SAMPLE: Breaking story found by the cheap check', state: 'new', first_seen: n - 1200, updated_at: n - 1200, top: false,
    km: { headline: S + 'ព័ត៌មានបន្ទាន់គំរូ', quick: 'នេះជាឧទាហរណ៍នៃព័ត៌មានបន្ទាន់។ ក្នុងកម្មវិធីពិត វាលេចឡើងតែពេលប្រភពច្រើនរាយការណ៍ពីព្រឹត្តិការណ៍សំខាន់។', detail: '', facts: [], countries: [], orgs: [], people: [], tags: [], countries_en: [] } }] };
  return breaking;
}
let lastRefresh = 0;

/** Simulated api/news.php. */
export async function simNews(b) {
  const n = now(), today = ymd(n);
  switch (b.action) {
    case 'today': return { edition: edition(today), is_today: true, breaking: breakingNow(), status: status(), now: n };
    case 'edition': return { edition: edition(b.date) };
    case 'dates': return { dates: [0, 1, 2, 3, 4, 5, 6].map((i) => { const d = ymd(n - i * DAY); return { date: d, status: 'ok', count: 7, generated_at: at(d, 5, 6), lead: stories(d)[0].km.headline, img: stories(d)[0].image ? stories(d)[0].image.id : '', cat: stories(d)[0].cat }; }) };
    case 'search': {
      const q = String(b.q || '').toLowerCase();
      const out = [];
      for (let i = 0; i < 7 && out.length < 40; i++) {
        const d = ymd(n - i * DAY);
        for (const s of stories(d)) {
          const hay = [s.title, s.km && s.km.headline, s.km && s.km.quick, ...((s.km && s.km.tags) || [])].join(' ').toLowerCase();
          if ((!q || hay.includes(q)) && (!b.cat || s.cat === b.cat)) out.push({ date: d, id: s.id, cat: s.cat, title: s.title, headline: (s.km && s.km.headline) || '', quick: (s.km && s.km.quick) || '', outlets: s.outlets, last_ts: s.last_ts, tags: (s.km && s.km.tags) || [], img: s.image ? s.image.id : '' });
        }
      }
      return { results: out };
    }
    case 'status': return { status: status() };
    case 'estimate': return { estimate: { stories: 27, day: 0.98, month: 29.85, calls: [], caps: { day: 1.5, month: 30 },
      tiers: { economy: { select: 'claude-haiku-5-5', summary: 'claude-haiku-5-5', day: 0.05, month: 1.56 }, standard: { select: 'claude-haiku-5-5', summary: 'claude-sonnet-5-5', day: 0.98, month: 29.85 }, premium: { select: 'claude-haiku-5-5', summary: 'claude-opus-5-5', day: 1.95, month: 59.62 } } } };
    case 'settings': Object.assign(settings, b.settings || {}); return { ok: true, status: status() };
    case 'refresh':
      if (n - lastRefresh < 600) return { ok: true, skipped: true, retry_after: 600 - (n - lastRefresh), breaking: breakingNow() };
      lastRefresh = n; return { ok: true, result: { status: 'ok', new: 0, updated: 0 }, breaking: breakingNow() };
    case 'ask': {
      const s = (b.date ? stories(b.date) : stories(today)).find((x) => x.id === b.id) || stories(today)[0];
      return { answer: '⚠️ ចម្លើយសាកល្បង (SIMULATED) — មិនមែនពី Claude ទេ។ ក្នុងកម្មវិធីពិត ចម្លើយផ្អែកតែលើប្រភពនៃរឿងនេះ ហើយមានលេខយោងដូចនេះ [1]។',
        refs: [1], uncertainty: '', articles: 0, usd: 0, sources: s.sources.map((x) => ({ n: x.n, name: x.name, title: x.title, link: x.link, ts: x.ts })) };
    }
    default: throw Object.assign(new Error('bad_action'), { code: 'bad_action' });
  }
}
