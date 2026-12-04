// v2.5 personal secretary — pure rules for the daily / evening / weekly briefing, the priority inbox and meeting
// preparation. Everything is worked out on the device from what is already saved (calendar, tasks, projects,
// document details). No AI request is needed for any of it, and nothing here invents a date, a duty or a deadline:
// every line of a briefing points at a saved meeting, task, milestone or document.
import * as C from './calcore.js';
import { addDays } from './workcore.js';

const DAY = 86400000;
const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const localDay = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const live = (docs) => docs.filter((d) => !d.binnedAt);
const opened = (d) => Math.max(d.openedAt || 0, d.lastOpenedAt || 0);

/**
 * Why a document needs attention. Returns [{id, score, why:[{k, v?}]}] best first. Reasons (k):
 *  followup  — a follow-up task on it is due or overdue (v = due date)
 *  task      — an open task with a due date within 3 days refers to it (v = due date)
 *  awaiting  — its status is «awaiting reply»        review — its status is «under review»
 *  unread    — saved in the last 14 days and never opened
 *  meeting   — it is the invitation of a meeting today or tomorrow (v = date)
 */
export function priorityInbox({ docs = [], tasks = [], events = [], today, now = Date.now() }) {
  const soon = addDays(today, 3), tomorrow = addDays(today, 1);
  const out = new Map();
  const add = (id, score, k, v) => { const o = out.get(id) || { id, score: 0, why: [] }; if (!o.why.some((w) => w.k === k)) { o.why.push(v ? { k, v } : { k }); o.score += score; } out.set(id, o); };
  const have = new Set(live(docs).map((d) => d.id));
  for (const k of tasks) {
    if (k.done || !k.due) continue;
    const ids = [...(k.docs || []), ...(k.src && k.src.doc ? [k.src.doc] : [])].filter((id) => have.has(id));
    if (!ids.length) continue;
    if (k.kind === 'followup' && k.due <= today) for (const id of ids) add(id, k.due < today ? 6 : 5, 'followup', k.due);
    else if (k.due <= soon) for (const id of ids) add(id, k.due < today ? 5 : k.due === today ? 4 : 3, 'task', k.due);
  }
  for (const o of C.expand(events, today, tomorrow, { includeCancelled: false })) if (o.ev.doc && have.has(o.ev.doc.id)) add(o.ev.doc.id, o.date === today ? 5 : 3, 'meeting', o.date);
  for (const d of live(docs)) {
    if (d.status === 'awaiting') add(d.id, 3, 'awaiting');
    if (d.status === 'review') add(d.id, 2.5, 'review');
    if (!opened(d) && (d.createdAt || 0) > now - 14 * DAY) add(d.id, 2, 'unread');
  }
  return [...out.values()].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** The day's briefing. `today` is YYYY-MM-DD (the user's day); events are calendar events (not yet expanded). */
export function dayBriefing({ events = [], tasks = [], projects = [], docs = [], today, now = Date.now() }) {
  const week = addDays(today, 7);
  const occ = C.expand(events, today, week, { includeCancelled: false });
  const open = tasks.filter((k) => !k.done);
  const milestones = projects.flatMap((p) => (p.status === 'done' ? [] : p.milestones.filter((m) => !m.done && m.date).map((m) => ({ ...m, project: p.id, projectName: p.name }))));
  const deadlines = [
    ...open.filter((k) => k.due && k.due >= today && k.due <= week).map((k) => ({ date: k.due, time: k.time || '', kind: k.kind === 'followup' ? 'followup' : 'task', id: k.id, title: k.title })),
    ...milestones.filter((m) => m.date >= today && m.date <= week).map((m) => ({ date: m.date, time: '', kind: 'milestone', id: m.id, title: m.title, project: m.projectName })),
    ...occ.filter((o) => o.ev.category === 'deadline').map((o) => ({ date: o.date, time: o.ev.start || '', kind: 'event', id: o.ev.id, title: o.ev.title })),
  ].sort((a, b) => (a.date + (a.time || '99')).localeCompare(b.date + (b.time || '99')));
  const inbox = priorityInbox({ docs, tasks, events, today, now });
  const meetingsToday = occ.filter((o) => o.date === today && o.ev.category !== 'deadline');
  // documents worth having at hand today: invitations of today's meetings, documents of tasks due today
  const relevant = [...new Set([...meetingsToday.map((o) => o.ev.doc && o.ev.doc.id), ...open.filter((k) => k.due === today).flatMap((k) => k.docs || [])].filter(Boolean))];
  return {
    today,
    meetings: meetingsToday,
    upcoming: occ.filter((o) => o.date > today && o.ev.category !== 'deadline').slice(0, 8),
    deadlines,
    overdue: [...open.filter((k) => k.due && k.due < today).map((k) => ({ date: k.due, kind: k.kind === 'followup' ? 'followup' : 'task', id: k.id, title: k.title })),
      ...milestones.filter((m) => m.date < today).map((m) => ({ date: m.date, kind: 'milestone', id: m.id, title: m.title, project: m.projectName }))].sort((a, b) => a.date.localeCompare(b.date)),
    followups: open.filter((k) => k.kind === 'followup').sort((a, b) => (a.due || '9').localeCompare(b.due || '9')),
    inbox: inbox.slice(0, 10),
    newDocs: live(docs).filter((d) => !opened(d) && (d.createdAt || 0) > now - 14 * DAY).sort((a, b) => b.createdAt - a.createdAt).slice(0, 8).map((d) => d.id),
    relevant,
    empty: !occ.length && !open.length && !inbox.length,
  };
}

/** End of the day: what was finished today, what is still open, what tomorrow holds. */
export function eveningBriefing({ events = [], tasks = [], today }) {
  const tomorrow = addDays(today, 1);
  return {
    done: tasks.filter((k) => k.done && k.doneAt && localDay(k.doneAt) === today).sort((a, b) => a.doneAt - b.doneAt),
    held: C.expand(events, today, today, { includeCancelled: false }).filter((o) => o.ev.category !== 'deadline'),
    stillOpen: tasks.filter((k) => !k.done && k.due && k.due <= today).sort((a, b) => a.due.localeCompare(b.due)),
    tomorrow: {
      meetings: C.expand(events, tomorrow, tomorrow, { includeCancelled: false }),
      tasks: tasks.filter((k) => !k.done && k.due === tomorrow),
    },
  };
}

/** The last seven days (ending today): completed tasks, meetings held, documents saved, and what is outstanding. */
export function weeklySummary({ events = [], tasks = [], docs = [], today, now = Date.now() }) {
  const from = addDays(today, -6);
  return {
    from, to: today,
    done: tasks.filter((k) => k.done && k.doneAt && localDay(k.doneAt) >= from && localDay(k.doneAt) <= today).sort((a, b) => a.doneAt - b.doneAt),
    meetings: C.expand(events, from, today, { includeCancelled: false }).filter((o) => o.ev.category !== 'deadline'),
    cancelled: events.filter((e) => e.status === 'cancelled' && isYmd(e.date) && e.date >= from && e.date <= today),
    newDocs: live(docs).filter((d) => (d.createdAt || 0) > now - 7 * DAY).length,
    outstanding: tasks.filter((k) => !k.done && k.due && k.due <= today).sort((a, b) => a.due.localeCompare(b.due)),
    openTotal: tasks.filter((k) => !k.done).length,
    next: C.expand(events, addDays(today, 1), addDays(today, 7), { includeCancelled: false }).slice(0, 10),
  };
}

/**
 * What to have ready for one meeting (all from saved data): the invitation it was read from, the projects it is
 * linked to and their documents, earlier meetings with a similar title or the same reference number, tasks linked
 * to it or to its projects, and decisions / open issues recorded in those projects.
 */
export function meetingPrep(ev, { events = [], tasks = [], projects = [], docs = [] } = {}) {
  const have = new Set(live(docs).map((d) => d.id));
  const ps = projects.filter((p) => p.events.includes(ev.id));
  const refNo = (s) => C.asciiDigits(s || '').replace(/\s/g, '');
  const previous = events.filter((e) => e.id !== ev.id && e.date && ev.date && e.date < ev.date && e.status !== 'cancelled'
    && ((refNo(e.refNo) && refNo(e.refNo) === refNo(ev.refNo)) || C.similarity(e.title, ev.title) >= 0.6 || ps.some((p) => p.events.includes(e.id))))
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  const docIds = [...new Set([ev.doc && ev.doc.id, ...previous.map((e) => e.doc && e.doc.id), ...ps.flatMap((p) => p.docs)].filter((id) => id && have.has(id)))];
  const pid = new Set(ps.map((p) => p.id));
  return {
    invitation: ev.doc && have.has(ev.doc.id) ? ev.doc : null,
    projects: ps.map((p) => ({ id: p.id, name: p.name })),
    previous,
    docs: docIds,
    tasks: tasks.filter((k) => !k.done && (k.eventId === ev.id || pid.has(k.project))).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')),
    decisions: ps.flatMap((p) => p.decisions.map((d) => ({ ...d, project: p.name }))).sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 10),
    issues: ps.flatMap((p) => p.issues.filter((i) => !i.done).map((i) => ({ ...i, project: p.name }))),
    agenda: ev.agenda || [],
  };
}

/** Is a task with these words and date already there? (so an AI suggestion is not added twice) */
export function sameTask(a, b) { return C.similarity(a.title || '', b.title || '') >= 0.8 && (a.due || '') === (b.due || ''); }
