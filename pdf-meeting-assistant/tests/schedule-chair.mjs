// TEST-ONLY (v3.3): the presiding official (អធិបតីភាព) as cleaned by api/schedule.php, against a local lane with the
// mock AI. SYNTHETIC letters only (names contain "សាកល្បង" = "test"). Usage: tests/run-local-port.sh 7 && node tests/schedule-chair.mjs
const BASE = (process.argv[2] || process.env.BASE || 'http://127.0.0.1:8370').replace(/\/$/, '');
const PW = process.env.PW || 'meeting-pass-2026';
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + ' ' + extra); } };
const jar = new Map(); let csrf = '';
const cookie = () => [...jar].map(([k, v]) => k + '=' + v).join('; ');
const keep = (r) => { for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); } };
async function post(path, body) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, cookie: cookie() }, body: JSON.stringify(body) });
  keep(r); let j = {}; try { j = await r.json(); } catch (_) {}
  if (j.csrf) csrf = j.csrf;
  return { status: r.status, body: j };
}
{ const r = await fetch(BASE + '/api/session.php'); keep(r); csrf = (await r.json()).csrf; }
await post('/api/login.php', { password: PW });
const read = async (docName, text) => (await post('/api/schedule.php', { docName, today: '2026-12-08', pages: [{ page: 1, text }] })).body;
const ev0 = (r) => (r.events || [])[0] || {};

const TABLE = 'សូមគោរពអញ្ជើញ ៖ ឯកឧត្តម សុខ សាកល្បង រដ្ឋលេខាធិការ\nក្រោមអធិបតីភាពដ៏ខ្ពង់ខ្ពស់ ៖ ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រីក្រសួងសាកល្បងអធិការកិច្ច\nកាលបរិច្ឆេទ ៖ ថ្ងៃពុធ ទី១៦ ខែធ្នូ ឆ្នាំ២០២៦\nរដ្ឋលេខាធិការ និងជានាយកខុទ្ទកាល័យ\nស៊ាង សាកល្បង';

console.log('1 invitation table (same layout as a real ministry invitation)');
let e = ev0(await read('invite-table', TABLE));
ok(e.chair === 'ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រីក្រសួងសាកល្បងអធិការកិច្ច', 'full text exactly as printed (honorific, name, position)', e.chair);
ok(e.chair_name === 'ឯកឧត្តម ចាន់ សាកល្បង' && e.chair_position === 'រដ្ឋមន្ត្រីក្រសួងសាកល្បងអធិការកិច្ច', 'name and position split', JSON.stringify([e.chair_name, e.chair_position]));
ok(!e.chair_warning && !(e.uncertain_fields || []).includes('chair'), 'no warning, not uncertain');

console.log('2 the signatory given as the presiding official');
e = ev0(await read('chair-signatory', TABLE));
ok(e.chair_warning === 'signatory' && e.uncertain_fields.includes('chair'), 'flagged for checking', JSON.stringify([e.chair_warning, e.uncertain_fields]));

console.log('3 the invited person given as the presiding official');
e = ev0(await read('chair-invitee', TABLE));
ok(e.chair_warning === 'participant' && e.uncertain_fields.includes('chair'), 'flagged for checking', JSON.stringify([e.chair_warning, e.uncertain_fields]));

console.log('4 "ក្រោមការដឹកនាំ" copied into the value by the AI');
e = ev0(await read('chair-leadership', 'កិច្ចប្រជុំ ក្រោមការដឹកនាំរបស់ លោកស្រី គឹម សាកល្បង ប្រធាននាយកដ្ឋានសាកល្បង។'));
ok(e.chair === 'លោកស្រី គឹម សាកល្បង ប្រធាននាយកដ្ឋានសាកល្បង' && e.chair_name === 'លោកស្រី គឹម សាកល្បង', 'expression removed, person kept exactly', e.chair);

console.log('5 a name part that is not word for word in the full text');
e = ev0(await read('chair-badparts', TABLE));
ok(e.chair === 'ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រី' && e.chair_name === '' && e.chair_position === 'រដ្ឋមន្ត្រី' && e.uncertain_fields.includes('chair'), 'altered name dropped, full text kept, marked uncertain', JSON.stringify([e.chair_name, e.chair_position, e.uncertain_fields]));

console.log('6 the AI returned no presiding official but the text layer prints one');
e = ev0(await read('chair-missed', 'ផ្សេងៗ\nក្រោមអធិបតីភាព ៖ ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រីក្រសួងសាកល្បង\nទីកន្លែង ៖ សាលសាកល្បង'));
ok(e.chair === 'ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រីក្រសួងសាកល្បង' && e.chair_warning === 'from_text' && e.uncertain_fields.includes('chair'), 'taken from the document text, marked for checking', JSON.stringify([e.chair, e.chair_warning]));

console.log('7 no presiding official printed anywhere');
e = ev0(await read('chair-none', 'សូមគោរពអញ្ជើញ ៖ ឯកឧត្តម សុខ សាកល្បង រដ្ឋលេខាធិការ\nកាលបរិច្ឆេទ ៖ ថ្ងៃច័ន្ទ ទី២១ ខែធ្នូ ឆ្នាំ២០២៦\nស៊ាង សាកល្បង'));
ok(e.chair === '' && e.chair_name === '' && e.chair_position === '' && !e.chair_warning, 'left blank (nothing invented)', JSON.stringify([e.chair, e.chair_name]));

console.log(`\n${pass}/${pass + fail} presiding-official checks passed`);
process.exit(fail ? 1 : 0);
