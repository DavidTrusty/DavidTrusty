// v2.4 / v2.5 — project workspaces and tasks: pure rules (no DOM, no storage), unit-tested in tests/unit/workcore.test.mjs.
// One encrypted record (vault kv 'work', synced like the calendar): { v:1, projects:[…], tasks:[…] }.
// Every list item has an `id`, so two devices editing different projects or tasks merge item by item.
export const P_STATUS = ['active', 'paused', 'done'];
export const P_AI = ['normal', 'ask', 'never'];          // project rule for AI requests; the stricter of project and document wins
export const PRIO = [1, 2, 3];                           // 1 = urgent, 2 = normal, 3 = low
export const REPEAT = ['', 'daily', 'weekly', 'monthly'];

const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const str = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, n);
const ids = (a, n = 2000) => [...new Set((Array.isArray(a) ? a : []).filter((x) => typeof x === 'string' && x).map((x) => x.slice(0, 80)))].slice(0, n);
export const newId = (p = 'w') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function addDays(day, n) { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function addMonths(day, n) {
  const [y, m, dd] = day.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(dd, last)).padStart(2, '0')}`;
}

const sub = (list, map, max) => (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object').slice(0, max).map(map).filter((x) => x.id);

export function normProject(p = {}, now = Date.now()) {
  return {
    id: str(p.id, 80) || newId('p'),
    name: str(p.name, 160).trim() || '?',
    desc: str(p.desc, 2000),
    status: P_STATUS.includes(p.status) ? p.status : 'active',
    ai: P_AI.includes(p.ai) ? p.ai : 'normal',
    docs: ids(p.docs), events: ids(p.events, 500),
    milestones: sub(p.milestones, (m) => ({ id: str(m.id, 80), title: str(m.title, 300).trim(), date: isYmd(m.date) ? m.date : '', done: !!m.done }), 200),
    decisions: sub(p.decisions, (m) => ({ id: str(m.id, 80), text: str(m.text, 2000).trim(), date: isYmd(m.date) ? m.date : '', doc: str(m.doc, 80) }), 300),
    issues: sub(p.issues, (m) => ({ id: str(m.id, 80), text: str(m.text, 2000).trim(), done: !!m.done }), 300),
    notes: str(p.notes, 20000),
    createdAt: Number(p.createdAt) || now, updatedAt: Number(p.updatedAt) || now,
  };
}

export function normTask(k = {}, now = Date.now()) {
  const remind = [...new Set((Array.isArray(k.remind) ? k.remind : []).map(Number).filter((n) => Number.isFinite(n) && n >= 0 && n <= 43200))].slice(0, 6);
  const o = {
    id: str(k.id, 80) || newId('t'),
    title: str(k.title, 400).trim() || '?',
    note: str(k.note, 4000),
    due: isYmd(k.due) ? k.due : '',
    time: /^\d{2}:\d{2}$/.test(k.time || '') ? k.time : '',
    prio: PRIO.includes(Number(k.prio)) ? Number(k.prio) : 2,
    done: !!k.done, doneAt: k.done ? Number(k.doneAt) || now : 0,
    project: str(k.project, 80), docs: ids(k.docs, 50), eventId: str(k.eventId, 80),
    sub: sub(k.sub, (m) => ({ id: str(m.id, 80), title: str(m.title, 300).trim(), done: !!m.done }), 50),
    repeat: REPEAT.includes(k.repeat) ? k.repeat : '',
    remind,
    kind: k.kind === 'followup' ? 'followup' : 'task',        // v2.5: a letter awaiting a reply is a task of kind 'followup'
    createdAt: Number(k.createdAt) || now, updatedAt: Number(k.updatedAt) || now,
  };
  // where a suggested task came from (document + the exact words), so it can always be checked
  // where the task came from: a document (doc) and/or the exact words it rests on (a document or a meeting record)
  if (k.src && typeof k.src === 'object' && (k.src.doc || k.src.quote)) o.src = { doc: str(k.src.doc, 80), quote: str(k.src.quote, 400), page: Number(k.src.page) || 0 };
  if (!o.due) { o.repeat = ''; }
  return o;
}

/**
 * v3.1 reminders on tasks themselves: for each open task with a due date, each reminder (minutes before the due time,
 * 08:00 when the task has no time) fires once — also when the app was closed, up to 6 hours late, never after the due
 * time has passed by more than a day. epoch(date, 'HH:MM') turns a local date/time into ms (calcore.zonedEpoch).
 */
export function dueTaskReminders(tasks, fired, lastCheck, now, epoch) {
  const out = [];
  for (const k of tasks || []) {
    if (k.done || !k.due || !k.remind || !k.remind.length) continue;
    const dueAt = epoch(k.due, k.time || '08:00');
    if (now > dueAt + 86400000) continue;
    for (const r of k.remind) {
      const at = dueAt - r * 60000, key = `t:${k.id}@${k.due}#${r}`;
      if (at <= now && at > Math.max(lastCheck, now - 6 * 3600000) && !fired[key]) out.push({ key, at, task: k, minutesBefore: r, late: now - at > 120000 });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export function normWork(w) {
  const now = Date.now();
  const seen = new Set();
  const uniq = (x) => (seen.has(x.id) ? false : (seen.add(x.id), true));
  return {
    v: 1,
    projects: (w && Array.isArray(w.projects) ? w.projects : []).map((p) => normProject(p, now)).filter(uniq),
    tasks: (w && Array.isArray(w.tasks) ? w.tasks : []).map((k) => normTask(k, now)).filter(uniq),
    dismissed: ids(w && w.dismissed, 500),     // suggestions the user said no to (not offered again)
  };
}

/** Tick a task. A repeating task is completed and its next occurrence is returned as a new open task. */
export function completeTask(task, now = Date.now()) {
  const done = { ...task, done: true, doneAt: now, updatedAt: now };
  if (!task.repeat || !task.due) return [done];
  const next = task.repeat === 'daily' ? addDays(task.due, 1) : task.repeat === 'weekly' ? addDays(task.due, 7) : addMonths(task.due, 1);
  return [{ ...done, repeat: '' }, normTask({ ...task, id: newId('t'), due: next, done: false, doneAt: 0, sub: task.sub.map((s) => ({ ...s, done: false })), createdAt: now, updatedAt: now }, now)];
}

/** Open tasks grouped for the screen; `today` is YYYY-MM-DD. */
export function taskBuckets(tasks, today = ymd()) {
  const week = addDays(today, 7);
  const b = { overdue: [], today: [], week: [], later: [], noDate: [], done: [] };
  for (const k of tasks) {
    if (k.done) b.done.push(k);
    else if (!k.due) b.noDate.push(k);
    else if (k.due < today) b.overdue.push(k);
    else if (k.due === today) b.today.push(k);
    else if (k.due <= week) b.week.push(k);
    else b.later.push(k);
  }
  const byDue = (x, y) => (x.due + (x.time || '99')).localeCompare(y.due + (y.time || '99')) || x.prio - y.prio || x.createdAt - y.createdAt;
  for (const k of ['overdue', 'today', 'week', 'later']) b[k].sort(byDue);
  b.noDate.sort((x, y) => x.prio - y.prio || x.createdAt - y.createdAt);
  b.done.sort((x, y) => y.doneAt - x.doneAt);
  return b;
}

/** Numbers for a project's dashboard. docs: the library's document details (only existing, not binned are counted). */
export function projectStats(p, tasks, docs = [], today = ymd()) {
  const have = new Set(docs.filter((d) => !d.binnedAt).map((d) => d.id));
  const mine = tasks.filter((k) => k.project === p.id);
  const open = mine.filter((k) => !k.done);
  const dates = [...open.filter((k) => k.due).map((k) => ({ date: k.due, kind: 'task', title: k.title })),
    ...p.milestones.filter((m) => !m.done && m.date).map((m) => ({ date: m.date, kind: 'milestone', title: m.title }))].sort((a, b) => a.date.localeCompare(b.date));
  return {
    docs: p.docs.filter((id) => have.has(id)).length,
    missingDocs: p.docs.filter((id) => !have.has(id)).length,
    tasksOpen: open.length, tasksDone: mine.length - open.length,
    overdue: open.filter((k) => k.due && k.due < today).length,
    milestonesDone: p.milestones.filter((m) => m.done).length, milestones: p.milestones.length,
    issuesOpen: p.issues.filter((i) => !i.done).length, decisions: p.decisions.length,
    next: dates.find((d) => d.date >= today) || null,
    late: dates.filter((d) => d.date < today).length,
  };
}

/**
 * One time line for a project, oldest first. Each entry says what kind of date it is:
 * 'doc' (the document's own date) · 'added' (no date in the document: the day it was saved) · 'event' · 'milestone' ·
 * 'task' (due date) · 'decision'.
 */
export function projectTimeline(p, { docs = [], events = [], tasks = [] } = {}) {
  const out = [];
  const byId = new Map(docs.map((d) => [d.id, d]));
  for (const id of p.docs) {
    const d = byId.get(id); if (!d || d.binnedAt) continue;
    const own = isYmd(d.docDate);
    out.push({ date: own ? d.docDate : ymd(new Date(d.createdAt || 0)), kind: own ? 'doc' : 'added', id, title: d.title || d.name || '' });
  }
  const ev = new Map(events.map((e) => [e.id, e]));
  for (const id of p.events) { const e = ev.get(id); if (e && isYmd(e.date)) out.push({ date: e.date, kind: 'event', id, title: e.title || '', time: e.start || '' }); }
  for (const m of p.milestones) if (m.date) out.push({ date: m.date, kind: 'milestone', id: m.id, title: m.title, done: m.done });
  for (const m of p.decisions) if (m.date) out.push({ date: m.date, kind: 'decision', id: m.id, title: m.text });
  for (const k of tasks) if (k.project === p.id && k.due) out.push({ date: k.due, kind: 'task', id: k.id, title: k.title, done: k.done });
  const order = { doc: 0, added: 0, event: 1, decision: 2, milestone: 3, task: 4 };
  return out.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
}

/** The strictest AI rule that applies to a document: its own classification and every project it is filed in. */
export function strictest(docPermission, projects, docId) {
  let r = docPermission || 'yes';
  for (const p of projects) {
    if (!p.docs.includes(docId)) continue;
    if (p.ai === 'never') return 'never';
    if (p.ai === 'ask' && r === 'yes') r = 'ask';
  }
  return r;
}

// ------------------------------------------------------------------ advanced search (v2.4)
const compact = (s) => String(s || '').toLowerCase().normalize('NFC').replace(/[\s​‌‍]+/g, '');
const has = (hay, needle) => !needle || compact(hay).includes(compact(needle));
/** Does the filter need the documents' stored text / working state (slower: decrypted per document)? */
export const advNeeds = (f) => ({ text: !!(f.text || f.institution || f.person || f.number || f.subject), state: !!(f.notes) });
/**
 * f: {title, text, institution, person, number, subject, from, to, category, status, tag, project, notes}
 * x: {doc (details), text (stored text or ''), number, subject (read from the text), notes (annotation / answer text), projectDocs (Set|null)}
 * Returns null when it does not match, else the list of fields that matched in the text (for "found in …" labels).
 */
export function advMatch(f, x) {
  const d = x.doc, why = [];
  if (f.title && !has([d.title, d.name, d.origName].filter(Boolean).join(' '), f.title)) return null;
  if (f.category && (d.category || 'other') !== f.category) return null;
  if (f.status && (d.status || '') !== f.status) return null;
  if (f.tag && !(d.tags || []).some((t) => has(t, f.tag))) return null;
  if (f.project && !(x.projectDocs && x.projectDocs.has(d.id))) return null;
  if (f.from || f.to) {
    const day = isYmd(d.docDate) ? d.docDate : ymd(new Date(d.createdAt || 0));
    if ((f.from && day < f.from) || (f.to && day > f.to)) return null;
  }
  if (f.number) { if (has(x.number, f.number) || has(d.title, f.number)) why.push('number'); else if (has(x.text, f.number)) why.push('text'); else return null; }
  if (f.subject) { if (has(x.subject, f.subject) || has(d.title, f.subject)) why.push('subject'); else return null; }
  for (const k of ['institution', 'person', 'text']) if (f[k]) { if (has(x.text, f[k]) || has(d.title, f[k])) why.push(k); else return null; }
  if (f.notes) { if (has(x.notes, f.notes)) why.push('notes'); else return null; }
  return why;
}
/** The words a person wrote or received on a document: typed annotations, selections' answers, conversations, bookmarks. */
export function stateText(s) {
  if (!s || typeof s !== 'object') return '';
  const out = [];
  const walk = (v, depth) => {
    if (depth > 6 || v == null) return;
    if (typeof v === 'string') { if (v.length > 1 && v.length < 20000) out.push(v); return; }
    if (Array.isArray(v)) { for (const x of v.slice(0, 500)) walk(x, depth + 1); return; }
    if (typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k === 'strokes' || k === 'pts' || k === 'rectsN' || k === 'regionN' || k === 'pos' || k === 'id' || k === 'key') continue; walk(x, depth + 1); }
  };
  for (const k of ['annotations', 'selections', 'overviews', 'bookmarks', 'comparisons', 'chats', 'transcripts']) walk(s[k], 0);
  return out.join('\n');
}
