import { simNews } from './mock-news.js';
// PREVIEW ONLY — replaces public/assets/js/ai.js in the standalone preview.
// No network: there is no server and no Claude API. Answers are SIMULATED
// locally from the selected text, so the selection accuracy and the full user
// experience can be tried. Never used by the production application.

export class ApiError extends Error {
  constructor(code, status, extra) { super(code); this.code = code; this.status = status; this.extra = extra || {}; }
}

let csrf = 'preview';
export function setCsrf(token) { csrf = token || csrf; }
export function getCsrf() { return csrf; }
// v2.2+: the app's one AI-permission check (classification / project rules) runs in the preview too
const AI_URL = /api\/(ask|compare|chat|handwriting|overview|search-rank|knowledge|schedule|transcribe|tasks|write)\.php/;
let aiGuard = null;
export function setAiGuard(fn) { aiGuard = fn; }
async function guardAi(url, body) { if (aiGuard && AI_URL.test(url) && !(await aiGuard(url, body || {}))) throw new ApiError('not_allowed', 0); }

const SESSION = {
  authenticated: true,
  csrf: 'preview',
  setupRequired: false,
  apiConfigured: true,
  lockAfterMinutes: 10,
  wipeLockedAfterMinutes: 60,
  sessionIdleMinutes: 30,
  maxPdfMb: 150,
  version: '3.1.0-preview',
  sync: false,
  recording: false,
  usage: { day_cost: 0, month_cost: 0, day_requests: 0, daily_budget: 0, monthly_budget: 0 },
};

export async function getJson(url) {
  if (url.includes('session')) return { ...SESSION };
  return {};
}

// ---- v1.2 simulated AI search / overview (labelled; never claims to be Claude)
const SYN = [
  ['ទោស', 'ទណ្ឌកម្ម', 'ពិន័យ', 'ល្មើស'],
  ['របាយការណ៍', 'រាយការណ៍'],
  ['កាលកំណត់', 'រយៈពេល', 'យឺតបំផុត', 'ថ្ងៃទី'],
  ['សុវត្ថិភាព', 'ការការពារ', 'ពាក្យសម្ងាត់', 'លេចធ្លាយ', 'ទិន្នន័យ'],
  ['រក្សាទុក', 'បំផ្លាញ', 'ឆ្នាំ'],
  ['ហត្ថលេខា', 'ហត្ថលេខាឌីជីថល', 'ត្រា', 'តម្លៃគតិយុត្ត'],
  ['អនុវត្ត', 'ទទួលបន្ទុក', 'ភារកិច្ច'],
  ['វិសាលភាព', 'អនុវត្តចំពោះ'],
];
const strip = (s) => s.replace(/[\s?។៖.,]/g, '').replace(/^តើ/, '');
function expand(query) {
  const q = strip(query);
  const terms = [];
  for (const g of SYN) if (g.some((w) => q.includes(w))) terms.push(...g);
  return { terms: [...new Set(terms)].slice(0, 10), intent: '(សាកល្បង) ស្វែងរកពាក្យពាក់ព័ន្ធ៖ ' + (terms.slice(0, 4).join(', ') || query) };
}

// ---- v2.3–v2.7 simulated Knowledge Centre, task suggestions and writing. Every quote is copied from the text the
// app sent, so the app's own quote checks pass honestly; every answer is labelled SIMULATED.
const SIM = '(សាកល្បង · SIMULATED — មិនមែនពី Claude)';
const sentences = (t) => String(t || '').split(/(?<=[។\n])/).map((x) => x.trim()).filter((x) => x.length > 12);
const quoteOf = (t, n = 80) => { const x = sentences(t)[0] || String(t || '').trim(); return x.slice(0, n).trim(); };
function simKnowledge(b) {
  const src = (b.sources || []).slice(0, 3);
  if (!src.length) return { answered: false, answer: '', missing: SIM, points: [], mode: b.mode || 'ask' };
  return { answered: true, mode: b.mode || 'ask', missing: '',
    answer: `${SIM} កម្មវិធីពិតនឹងឆ្លើយសំណួរ «${String(b.question || '').slice(0, 80)}» ពីប្រភពដែលបានជ្រើស ` + src.map((x) => `[${x.n}]`).join(' '),
    points: src.map((x) => ({ kind: 'fact', text: `${SIM} ចំណុចពីប្រភព ${x.n}`, date: '', sources: [{ n: x.n, quote: quoteOf(x.text, 60) }] })) };
}
function simTasks(b) {
  const ss = sentences(b.text).filter((x) => /ត្រូវ|សូម|ស្នើ|ចូលរួម/.test(x)).slice(0, 2);
  return { tasks: ss.map((x) => ({ title: SIM + ' ' + x.slice(0, 60), quote: x.slice(0, 120), due: '', kind: /ឆ្លើយ/.test(x) ? 'reply' : 'task', note: '' })) };
}
function simWrite(b) {
  if (b.op === 'draft') return { title: SIM, missing: ['លេខលិខិត'], body: [b.template || '', SIM, b.instructions || '', b.facts || '', '[សូមបំពេញ៖ លេខលិខិត]'].filter(Boolean).join('\n') };
  if (b.op === 'review') {
    const t = String(b.text || ''); const m = t.match(/ {2,}/);
    return { suggestions: m ? [{ from: m[0], to: ' ', kind: 'punctuation', why: SIM + ' ដកឃ្លាពីរ' }] : [], notes: [SIM + ' កម្មវិធីពិតពិនិត្យអក្ខរាវិរុទ្ធ និងពាក្យផ្លូវការ'] };
  }
  if (b.op === 'translate') return { translation: '[SIMULATED translation — the real app uses Claude]\n' + String(b.text || ''), to: b.to, uncertain: [] };
  if (b.op === 'consistency') {
    const d = (t) => (String(t || '').match(/ថ្ងៃទី[០-៩0-9]+[^\n។]{0,25}/) || [])[0];
    const a = d(b.a), c = d(b.b);
    return { issues: a && c && a !== c ? [{ kind: 'date', a, b: c, note: SIM + ' កាលបរិច្ឆេទខុសគ្នា' }] : [] };
  }
  if (b.op === 'minutes') {
    const L = String(b.record || '').split('\n').map((x) => x.trim()).filter(Boolean);
    const q = (re) => L.filter((x) => re.test(x)).map((x) => ({ text: SIM + ' ' + x.slice(0, 120), quote: x.slice(0, 200) }));
    return { topics: [{ title: SIM, summary: L.slice(0, 2).join(' ') }], decisions: q(/សម្រេច|អនុម័ត/), proposals: q(/ស្នើ/), questions: [],
      responsibilities: L.filter((x) => /ទទួលបន្ទុក/.test(x)).map((x) => ({ who: '', what: SIM + ' ' + x.slice(0, 120), quote: x.slice(0, 200), due: '' })) };
  }
  throw new ApiError('bad_field', 400);
}

export async function postJson(url, body) {
  if (url.includes('api/news')) { await new Promise((r) => setTimeout(r, 250)); return simNews(body || {}); }   // v3.4: fictional samples, no AI
  await guardAi(url, body);
  await new Promise((r) => setTimeout(r, 450));
  if (url.includes('knowledge')) return simKnowledge(body || {});
  if (url.includes('api/tasks')) return simTasks(body || {});
  if (url.includes('api/write')) return simWrite(body || {});
  if (url.includes('search-expand')) return expand(body.query || '');
  if (url.includes('search-rank')) {
    const c = body.candidates || [];
    return {
      results: c.map((x, i) => ({ id: x.id, relevance: i < 2 ? 'high' : (i < 6 ? 'medium' : 'low'), why: '(សាកល្បង) ពាក្យដែលស្វែងរកមាននៅក្នុងកថាខណ្ឌនេះ' })),
      answer: c.length ? `(ចម្លើយសាកល្បង — មិនមែនពី Claude) កថាខណ្ឌដែលទំនងជាពាក់ព័ន្ធបំផុតគឺ [${c[0].id}]${c[1] ? ` និង [${c[1].id}]` : ''}។` : '',
    };
  }
  if (url.includes('selftest')) return { ok: true, model: 'SIMULATED (no Claude in the preview)', configuredModel: 'simulated', ms: 450, usd: 0, tokensIn: 0, tokensOut: 0, answer: '' };
  if (url.includes('handwriting')) {
    // v1.8: the preview has NO handwriting recognition — it returns a fixed, clearly-labelled sample so the "correct, then send" flow can be tried
    await new Promise((r) => setTimeout(r, 700));
    return { readable: true, text: 'តើចំណុចនេះមានន័យយ៉ាងណា[?] (អត្ថបទសាកល្បង — កំណែនេះមិនអានអក្សរដៃពិតទេ សូមកែនៅទីនេះ)', uncertain: ['សាកល្បង'], language: 'km' };
  }
  if (url.includes('transcribe')) throw new ApiError('preview_unavailable', 0);   // scanned-page reading needs the real server
  if (url.includes('hosting-check')) throw new ApiError('preview_unavailable', 0);
  if (url.includes('schedule')) {
    // v2.0: the preview does NOT read the document — it returns one clearly labelled sample meeting a week from
    // today (one value deliberately left uncertain) so the review → calendar flow can be tried.
    await new Promise((r) => setTimeout(r, 900));
    const d = new Date(Date.now() + 7 * 86400000 + 7 * 3600000);
    const ymd = d.toISOString().slice(0, 10);
    const km = (s) => s.replace(/[0-9]/g, (x) => '០១២៣៤៥៦៧៨៩'[+x]);
    const [y, m, dd] = ymd.split('-');
    const months = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
    const quote = `(សាកល្បង — មិនបានអានឯកសារពិតទេ) ថ្ងៃទី${km(String(+dd))} ខែ${months[+m - 1]} ឆ្នាំ${km(y)} វេលាម៉ោង ០៨:៣០នាទីព្រឹក`;
    return { is_schedule: true, document_type: 'simulated', document_ref: '', document_date: '', organizer: '', timezone: '',
      notes: 'កំណែសាកល្បង៖ ការប្រជុំនេះជាគំរូ (SIMULATED) — ក្នុងកម្មវិធីពិត Claude អានលិខិតរបស់អ្នក។',
      events: [{ title: 'កិច្ចប្រជុំគំរូ (សាកល្បង · SIMULATED)', date: ymd, end_date: '', date_text: '', start_time: '08:30', end_time: '', time_text: '', location: 'ទីស្តីការគំរូ', room: 'សាល ក ជាន់ទី២', organizer: 'អង្គភាពគំរូ', chair: '', participants: [], agenda: ['ចំណុចគំរូទី១', 'ចំណុចគំរូទី២'], instructions: '', dress_code: 'ឈុតផ្លូវការ (គំរូ)', ref_no: '', status: 'scheduled', previous_date: '', previous_start_time: '', rsvp_date: '', rsvp_text: '', contact: '', source_page: 1, source_quote: quote, confidence: 'medium', uncertain_fields: ['room'] }],
      meta: { models: ['SIMULATED'] } };
  }
  if (url.includes('login')) return { ok: true, csrf: 'preview' };
  if (url.includes('logout')) { SESSION.authenticated = true; return { ok: true }; }
  return { ok: true };
}

const GESTURE_KM = { circle: 'គូសរង្វង់', underline: 'គូសបន្ទាត់ពីក្រោម', vertical: 'គូសបន្ទាត់បញ្ឈរ', area: 'គូសតំបន់' };
const KH = '០១២៣៤៥៦៧៨៩';
const kh = (n) => String(n).replace(/[0-9]/g, (d) => KH[+d]);

function clip(s, n) {
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut) + '…';
}

/** Build a clearly-labelled simulated answer from the real selected text. */
function simulate(p) {
  const text = (p.selectedText || '').trim();
  const g = GESTURE_KM[p.gesture] || 'គូសចំណាំ';
  const heading = (p.context && p.context.heading) || '';
  const out = [];
  out.push('**⚠️ ចម្លើយសាកល្បង (SIMULATED)** — មិនមែនជាការវិភាគរបស់ Claude ទេ។');
  out.push('');
  if (!text) {
    out.push('### សេចក្តីសង្ខេប');
    out.push(`អ្នកបាន${g}លើទំព័រ ${kh(p.page)}។ ទំព័រនេះជាឯកសារស្កេន ឬអត្ថបទទាញយកមិនបាន ដូច្នេះកម្មវិធីបានផ្ញើរូបភាពនៃតំបន់នោះ (${kh((p.images || []).length)} រូបភាព)។`);
    out.push('');
    out.push('### អត្ថន័យ');
    out.push('នៅក្នុងកម្មវិធីពិត Claude នឹងអានអក្សរខ្មែរដោយផ្ទាល់ពីរូបភាព ហើយសង្ខេប និងពន្យល់ខ្លឹមសារ។');
  } else {
    const article = (text.match(/^(មាត្រា|ជំពូក|ផ្នែក)\s*[០-៩0-9]+/) || [])[0] || (heading.match(/(មាត្រា|ជំពូក)\s*[០-៩0-9]+/) || [])[0] || '';
    out.push('### សេចក្តីសង្ខេប');
    out.push(`អ្នកបាន${g}អត្ថបទប្រមាណ ${kh(text.length)} តួអក្សរ${article ? ` ក្នុង${article}` : ''}។ ផ្នែកនេះចាប់ផ្តើមដោយ៖ «${clip(text, 90)}»`);
    out.push('');
    out.push('### អត្ថន័យ');
    const pts = [];
    if (/ត្រូវ/.test(text)) pts.push('មានកាតព្វកិច្ច (ពាក្យ «ត្រូវ») ដែលស្ថាប័ន ឬមន្ត្រីពាក់ព័ន្ធត្រូវអនុវត្ត។');
    if (/អាច/.test(text)) pts.push('មានលទ្ធភាព ឬសិទ្ធិ (ពាក្យ «អាច»)។');
    const date = text.match(/ថ្ងៃទី\s*[០-៩0-9]+[^។,]{0,25}/);
    if (date) pts.push(`មានកាលកំណត់៖ ${clip(date[0], 40)}។`);
    const dur = text.match(/[០-៩0-9]+\s*\([^)]{1,20}\)\s*(ឆ្នាំ|ខែ|ថ្ងៃ|ម៉ោង)/);
    if (dur) pts.push(`មានរយៈពេលកំណត់៖ ${dur[0]}។`);
    if (/ទណ្ឌកម្ម|ពិន័យ|ទោស/.test(text)) pts.push('មានការដាក់ទណ្ឌកម្ម ឬទោសចំពោះការល្មើស។');
    if (!pts.length) pts.push('កម្មវិធីពិតនឹងពន្យល់ថា ផ្នែកនេះមានន័យយ៉ាងណាក្នុងការអនុវត្តជាក់ស្តែង។');
    for (const x of pts.slice(0, 3)) out.push('- ' + x);
  }
  if (p.mode === 'detail') {
    out.push('');
    out.push('### ចំណុចសំខាន់ៗ');
    out.push(`- ប្រភេទការគូស៖ ${g}`);
    out.push(`- ចំនួនរូបភាពដែលនឹងផ្ញើទៅ Claude៖ ${kh((p.images || []).length)}`);
    out.push(`- អត្ថបទមុន/ក្រោយ (បរិបទ)៖ ${kh(((p.context && p.context.before) || '').length)} / ${kh(((p.context && p.context.after) || '').length)} តួអក្សរ`);
    out.push('');
    out.push('### ផលប៉ះពាល់ និងការអនុវត្ត');
    out.push('ក្នុងកម្មវិធីពិត ផ្នែកនេះនឹងពន្យល់លម្អិតអំពីការអនុវត្ត និងស្ថាប័នទទួលបន្ទុក ដោយផ្អែកលើឯកសារ។');
  }
  out.push('');
  out.push(`**ប្រភព៖** ទំព័រ ${kh(p.page)}${heading ? ' · ' + clip(heading, 40) : ''}`);
  out.push('**ចំណាំ៖** នេះជាការបង្ហាញសាកល្បងប៉ុណ្ណោះ។ គ្មានទិន្នន័យណាមួយត្រូវបានផ្ញើចេញពីឧបករណ៍នេះទេ។');
  return out.join('\n');
}

function simulateOverview(p) {
  const lines = (p.outline || '').split('\n');
  const chapters = lines.filter((l) => /ជំពូក/.test(l)).slice(0, 4).map((l) => l.replace(/^\[ទំព័រ\s*([^\]]+)\]\s*/, '$&').slice(0, 90));
  const arts = lines.filter((l) => /មាត្រា/.test(l)).length;
  const out = ['**⚠️ សេចក្តីសង្ខេបសាកល្បង (SIMULATED)** — មិនមែនជាការវិភាគរបស់ Claude ទេ។', '', '### ទិដ្ឋភាពទូទៅ',
    `ឯកសារ «${(p.title || '').slice(0, 80)}» មាន ${kh(p.pageCount)} ទំព័រ។ កម្មវិធីបានរកឃើញ ${kh(arts)} មាត្រា ក្នុងមាតិកា។`, '', '### ប្រធានបទសំខាន់ៗ'];
  for (const c of chapters) out.push('- ' + c);
  if (!chapters.length) out.push('- (រកមិនឃើញជំពូក)');
  out.push('', '### បទប្បញ្ញត្តិសំខាន់ៗ', '- ក្នុងកម្មវិធីពិត Claude នឹងសង្ខេបកាតព្វកិច្ច កាលកំណត់ និងទោសប្បញ្ញត្តិ ដោយយោងលេខមាត្រា និងទំព័រ។', '', '### ដែនកំណត់',
    `បានវិភាគ ${kh(p.analysedPages)}/${kh(p.pageCount)} ទំព័រ${p.skippedNote ? '។ មិនបានវិភាគ៖ ' + p.skippedNote : ''}${p.truncated ? '។ មាតិកាត្រូវបានកាត់ខ្លី។' : '។'}`);
  return out.join('\n');
}

/** v1.6: clearly-labelled simulated comparison built only from the two real selections (no AI, no network). */
function simulateCompare(p) {
  const A = p.a || {}, B = p.b || {};
  const ta = (A.selectedText || '').trim(), tb = (B.selectedText || '').trim();
  const sum = (x, t) => (t ? `ខ្លឹមសារ ${x} (ទំព័រ ${kh(x === 'A' ? A.page : B.page)}) ចាប់ផ្តើមដោយ៖ «${clip(t, 80)}»` : `ខ្លឹមសារ ${x} ជារូបភាពនៃតំបន់ដែលបានគូស (ឯកសារស្កេន) — កម្មវិធីពិតនឹងឱ្យ Claude អានពីរូបភាព។`);
  const words = (t) => new Set((t.match(/[ក-៓]{4,}/g) || []));
  const wa = words(ta), wb = words(tb);
  const common = [...wa].filter((w) => wb.has(w)).slice(0, 5);
  const flag = (t, re) => (re.test(t) ? 'មាន' : 'គ្មាន');
  const out = ['**⚠️ ការប្រៀបធៀបសាកល្បង (SIMULATED)** — មិនមែនជាការវិភាគរបស់ Claude ទេ។ វាគ្រាន់តែបង្ហាញទម្រង់ចម្លើយ ដោយរាប់ពាក្យក្នុងអត្ថបទទាំងពីរ។', '',
    '### សេចក្តីសង្ខេបនៃខ្លឹមសារ A', sum('A', ta), '',
    '### សេចក្តីសង្ខេបនៃខ្លឹមសារ B', sum('B', tb), '',
    '### ចំណុចដូចគ្នា',
    common.length ? `- ពាក្យដែលមានក្នុងខ្លឹមសារទាំងពីរ៖ ${common.join(', ')}` : '- មិនមានចំណុចដូចគ្នាជាក់លាក់ (រកមិនឃើញពាក្យរួម)', '',
    '### ចំណុចខុសគ្នា',
    '| ចំណុច | ខ្លឹមសារ A | ខ្លឹមសារ B |', '|---|---|---|',
    `| ទីតាំង | ទំព័រ ${kh(A.page)}${A.section ? ' · ' + clip(A.section, 30) : ''} | ទំព័រ ${kh(B.page)}${B.section ? ' · ' + clip(B.section, 30) : ''} |`,
    `| ប្រវែង | ${kh(ta.length)} តួអក្សរ | ${kh(tb.length)} តួអក្សរ |`,
    `| កាតព្វកិច្ច («ត្រូវ») | ${flag(ta, /ត្រូវ/)} | ${flag(tb, /ត្រូវ/)} |`,
    `| លទ្ធភាព («អាច») | ${flag(ta, /អាច/)} | ${flag(tb, /អាច/)} |`, '',
    '### សេចក្តីពន្យល់រួម',
    'ក្នុងកម្មវិធីពិត Claude នឹងពន្យល់ថា ខ្លឹមសារទាំងពីរទាក់ទងគ្នាយ៉ាងណា (បំពេញបន្ថែម កំណត់ព្រំដែន ឬផ្ទុយគ្នា) ដោយផ្អែកតែលើអត្ថបទដែលបានគូស។', '',
    '### ចំណុចសម្រាប់លើកឡើងក្នុងអង្គប្រជុំ',
    '- (សាកល្បង) កម្មវិធីពិតនឹងស្នើ ១–៣ ចំណុច ដែលកើតចេញពីភាពខុសគ្នារវាង A និង B។'];
  if (p.mode === 'detail') out.push('', `**ព័ត៌មានបច្ចេកទេស៖** សំណើតែមួយ · រូបភាពដែលនឹងផ្ញើ៖ A ${kh((A.images || []).length)} · B ${kh((B.images || []).length)} · បរិបទ A ${kh(((A.context || {}).before || '').length + ((A.context || {}).after || '').length)} តួអក្សរ · បរិបទ B ${kh(((B.context || {}).before || '').length + ((B.context || {}).after || '').length)} តួអក្សរ`);
  out.push('', `**ប្រភព៖** A — ទំព័រ ${kh(A.page)}${A.section ? ' · ' + clip(A.section, 40) : ''} ; B — ទំព័រ ${kh(B.page)}${B.section ? ' · ' + clip(B.section, 40) : ''}`,
    '**ចំណាំ៖** នេះជាការបង្ហាញសាកល្បងប៉ុណ្ណោះ។ គ្មានទិន្នន័យណាមួយត្រូវបានផ្ញើចេញពីឧបករណ៍នេះទេ។');
  return out.join('\n');
}

/** v1.8: clearly-labelled simulated conversation turn, built only from what the real app would send. */
function simulateChat(p) {
  const hw = (p.images || []).some((i) => i.role === 'handwriting');
  const q = (p.question || '').trim();
  const pas = p.passages || [];
  const turns = (p.history || []).filter((m) => m.role === 'user').length + 1;
  const out = [];
  if (hw) out.push('**សំណួរដែលអានបាន៖** (សាកល្បង — កំណែនេះមិនអានអក្សរដៃពិតទេ) [?]', '');
  out.push(`**⚠️ ចម្លើយសាកល្បង (SIMULATED)** — មិនមែនពី Claude ទេ។ សំណួរទី ${kh(turns)} ក្នុងការសន្ទនានេះ។`, '');
  const act = { summarise: 'សេចក្តីសង្ខេប', explain: 'ពន្យល់បន្ថែម', compare: 'ប្រៀបធៀប', examples: 'ឧទាហរណ៍', meeting: 'សម្រាប់លើកឡើងក្នុងអង្គប្រជុំ' }[p.action];
  if (act) out.push('### ' + act);
  if (q) out.push(`សំណួររបស់លោក៖ «${clip(q, 120)}»`);
  else if (hw) out.push('ក្នុងកម្មវិធីពិត Claude នឹងអានរូបភាពអក្សរដៃរបស់លោក បង្ហាញអត្ថបទដែលអានបាន រួចឆ្លើយក្នុងសំណើតែមួយ។');
  if (p.scope === 'general') {
    out.push('', 'នេះជាសំណួរទូទៅ៖ គ្មានខ្លឹមសារឯកសារណាមួយត្រូវបានប្រើ ឬផ្ញើទេ។ ក្នុងកម្មវិធីពិត Claude នឹងឆ្លើយខ្លី ច្បាស់ ជាភាសាខ្មែរផ្លូវការ។');
  } else if (pas.length) {
    out.push('', p.scope === 'selection' ? 'ចម្លើយនេះផ្អែកតែលើខ្លឹមសារដែលលោកបានជ្រើសរើស៖' : `កម្មវិធីបានរកឃើញ ${kh(pas.length)} កថាខណ្ឌពាក់ព័ន្ធក្នុងឯកសារ (ស្វែងរកក្នុងឧបករណ៍) ហើយមានតែកថាខណ្ឌទាំងនេះប៉ុណ្ណោះដែលនឹងត្រូវផ្ញើ៖`);
    for (const x of pas.slice(0, 3)) out.push(`- «${clip(x.text || '(រូបភាព)', 70)}» [${x.id}]`);
    out.push('', '**ចំណេះដឹងទូទៅ (មិនមែនពីឯកសារ)៖** ក្នុងកម្មវិធីពិត ព័ត៌មានដែលមិនមានក្នុងឯកសារ នឹងត្រូវសម្គាល់ដាច់ដោយឡែកបែបនេះ។');
  } else out.push('', 'រកមិនឃើញកថាខណ្ឌពាក់ព័ន្ធក្នុងឯកសារទេ។');
  out.push('', '**ចំណាំ៖** នេះជាការបង្ហាញសាកល្បងប៉ុណ្ណោះ។ គ្មានទិន្នន័យណាមួយត្រូវបានផ្ញើចេញពីឧបករណ៍នេះទេ។');
  return out.join('\n');
}

/** Same interface as the production askStream(): streams the simulated answer. */
export function askStream(payload, h, url = 'api/ask.php') {
  let aborted = false;
  const allowed = aiGuard && AI_URL.test(url) ? Promise.resolve(aiGuard(url, payload || {})) : Promise.resolve(true);
  const timers = [];
  const answer = url.includes('chat') ? simulateChat(payload) : url.includes('compare') ? simulateCompare(payload) : url.includes('overview') ? simulateOverview(payload) : simulate(payload);
  const chunks = answer.match(/[\s\S]{1,14}/g) || [];
  const t0 = performance.now();
  let i = 0;
  const tick = () => {
    if (aborted) return;
    if (i < chunks.length) {
      h.onDelta(chunks[i++]);
      timers.push(setTimeout(tick, 28));
    } else {
      h.onDone({ stopReason: 'end_turn', ms: Math.round(performance.now() - t0), model: 'simulated' });
    }
  };
  allowed.then((ok) => { if (aborted) return; if (!ok) { h.onError(new ApiError('not_allowed', 0)); return; } timers.push(setTimeout(tick, payload.mode === 'detail' ? 900 : 700)); });
  return { abort() { aborted = true; timers.forEach(clearTimeout); } };
}
