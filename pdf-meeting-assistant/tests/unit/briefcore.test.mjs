// v2.5 — briefing, priority inbox and meeting preparation rules (public/assets/js/briefcore.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../../public/assets/js/briefcore.js';
import * as W from '../../public/assets/js/workcore.js';
import { normalizeEvent } from '../../public/assets/js/calcore.js';

const TODAY = '2026-03-10', NOW = new Date(2026, 2, 10, 9).getTime(), DAY = 86400000;
const ev = (o) => normalizeEvent({ category: 'meeting', ...o });
const task = (o) => W.normTask(o);
const events = [
  ev({ id: 'e1', title: 'កិច្ចប្រជុំអន្តរក្រសួងស្តីពីថវិកា', date: TODAY, start: '09:00', doc: { id: 'd1', name: 'inv' }, refNo: '៣៤៧ សជណ' }),
  ev({ id: 'e2', title: 'ពិធីបើកសិក្ខាសាលា', date: '2026-03-12', start: '08:00' }),
  ev({ id: 'e3', title: 'កិច្ចប្រជុំអន្តរក្រសួងស្តីពីថវិកា (លើកទី១)', date: '2026-02-10', start: '09:00', doc: { id: 'd2', name: 'old' } }),
  ev({ id: 'e4', title: 'ផុតកំណត់ដាក់របាយការណ៍', date: '2026-03-11', category: 'deadline' }),
  ev({ id: 'e5', title: 'លុបចោល', date: TODAY, start: '14:00', status: 'cancelled' }),
  ev({ id: 'e6', title: 'ប្រជុំប្រចាំសប្តាហ៍', date: '2026-03-02', start: '10:00', recur: { freq: 'weekly' } }),
];
const docs = [
  { id: 'd1', title: 'លិខិតអញ្ជើញ', createdAt: NOW - 2 * DAY, openedAt: NOW - DAY },
  { id: 'd2', title: 'លិខិតចាស់', createdAt: NOW - 40 * DAY, openedAt: NOW - 30 * DAY },
  { id: 'd3', title: 'ថ្មី មិនទាន់អាន', createdAt: NOW - DAY },
  { id: 'd4', title: 'រង់ចាំចម្លើយ', createdAt: NOW - 20 * DAY, openedAt: NOW - 19 * DAY, status: 'awaiting' },
  { id: 'd5', title: 'ក្នុងធុង', createdAt: NOW - DAY, binnedAt: NOW },
  { id: 'd6', title: 'ចាស់ មិនដែលបើក', createdAt: NOW - 60 * DAY },
];
const tasks = [
  task({ id: 't1', title: 'ឆ្លើយតបលិខិត', due: '2026-03-08', kind: 'followup', docs: ['d4'] }),
  task({ id: 't2', title: 'រៀបចំសុន្ទរកថា', due: TODAY, time: '08:00', docs: ['d1'], eventId: 'e1' }),
  task({ id: 't3', title: 'ពិនិត្យសេចក្តីព្រាង', due: '2026-03-13', project: 'p1' }),
  task({ id: 't4', title: 'រួចហើយ', due: '2026-03-09', done: true, doneAt: NOW - 3600000 }),
  task({ id: 't5', title: 'គ្មានកាលកំណត់' }),
  task({ id: 't6', title: 'ឆ្ងាយ', due: '2026-06-01' }),
];
const projects = [W.normProject({ id: 'p1', name: 'ថវិកា ២០២៧', docs: ['d2', 'd6', 'd5'], events: ['e1'], milestones: [{ id: 'm1', title: 'ដាក់ជូន', date: '2026-03-14' }, { id: 'm0', title: 'ហួស', date: '2026-03-01' }], decisions: [{ id: 'c1', text: 'ឯកភាព', date: '2026-02-10' }], issues: [{ id: 'i1', text: 'សំណួរ' }, { id: 'i2', text: 'បិទ', done: true }] })];

test('morning briefing: today’s meetings, the week ahead, deadlines, overdue and follow-ups — cancelled meetings left out', () => {
  const b = B.dayBriefing({ events, tasks, projects, docs, today: TODAY, now: NOW });
  assert.deepEqual(b.meetings.map((o) => o.ev.id), ['e1']);
  assert.deepEqual(b.upcoming.map((o) => o.ev.id + '@' + o.date), ['e2@2026-03-12', 'e6@2026-03-16']);
  assert.deepEqual(b.deadlines.map((d) => d.kind + ':' + d.date), ['task:2026-03-10', 'event:2026-03-11', 'task:2026-03-13', 'milestone:2026-03-14']);
  assert.deepEqual(b.overdue.map((d) => d.kind + ':' + d.id), ['milestone:m0', 'followup:t1']);
  assert.deepEqual(b.followups.map((k) => k.id), ['t1']);
  assert.deepEqual(b.newDocs, ['d3'], 'saved recently and never opened; binned and old ones are not listed');
  assert.deepEqual(b.relevant, ['d1']);
  assert.equal(b.empty, false);
  assert.equal(B.dayBriefing({ today: TODAY, now: NOW }).empty, true);
});

test('priority inbox explains every entry and orders by urgency', () => {
  const list = B.priorityInbox({ docs, tasks, events, today: TODAY, now: NOW });
  const by = Object.fromEntries(list.map((x) => [x.id, x]));
  assert.deepEqual(list.map((x) => x.id), ['d1', 'd4', 'd3']);
  assert.deepEqual(by.d1.why.map((w) => w.k).sort(), ['meeting', 'task']);
  assert.deepEqual(by.d4.why, [{ k: 'followup', v: '2026-03-08' }, { k: 'awaiting' }]);
  assert.deepEqual(by.d3.why, [{ k: 'unread' }]);
  assert.ok(!by.d5 && !by.d6 && !by.d2, 'binned, old-unopened and plain documents are not in the inbox');
  assert.ok(list.every((x) => x.why.length > 0));
});

test('evening and weekly summaries count only what really happened', () => {
  const e = B.eveningBriefing({ events, tasks, today: TODAY });
  assert.deepEqual(e.done.map((k) => k.id), ['t4']);
  assert.deepEqual(e.held.map((o) => o.ev.id), ['e1']);
  assert.deepEqual(e.stillOpen.map((k) => k.id), ['t1', 't2']);
  assert.deepEqual(e.tomorrow.meetings.map((o) => o.ev.id), ['e4']);
  const w = B.weeklySummary({ events, tasks, docs, today: TODAY, now: NOW });
  assert.equal(w.from, '2026-03-04');
  assert.deepEqual(w.done.map((k) => k.id), ['t4']);
  assert.deepEqual(w.meetings.map((o) => o.ev.id + '@' + o.date), ['e6@2026-03-09', 'e1@2026-03-10']);
  assert.deepEqual(w.cancelled.map((x) => x.id), ['e5']);
  assert.equal(w.newDocs, 2, 'd1 and d3 (the binned one is not counted)');
  assert.equal(w.openTotal, 5);
});

test('meeting preparation gathers the invitation, earlier meetings, project documents, tasks, decisions and open issues', () => {
  const p = B.meetingPrep(events[0], { events, tasks, projects, docs });
  assert.equal(p.invitation.id, 'd1');
  assert.deepEqual(p.projects, [{ id: 'p1', name: 'ថវិកា ២០២៧' }]);
  assert.deepEqual(p.previous.map((e) => e.id), ['e3'], 'earlier meeting with a similar title');
  assert.deepEqual(p.docs, ['d1', 'd2', 'd6'], 'binned documents are left out');
  assert.deepEqual(p.tasks.map((k) => k.id), ['t2', 't3']);
  assert.deepEqual(p.decisions.map((d) => d.id), ['c1']);
  assert.deepEqual(p.issues.map((i) => i.id), ['i1']);
  const bare = B.meetingPrep(events[1], { events, tasks, projects, docs });
  assert.equal(bare.invitation, null); assert.equal(bare.docs.length, 0); assert.equal(bare.previous.length, 0);
});

test('a suggested task that is already there is recognised', () => {
  assert.equal(B.sameTask({ title: 'ដាក់របាយការណ៍ប្រចាំឆ្នាំ', due: '2026-04-01' }, { title: 'ដាក់របាយការណ៍ ប្រចាំឆ្នាំ', due: '2026-04-01' }), true);
  assert.equal(B.sameTask({ title: 'ដាក់របាយការណ៍ប្រចាំឆ្នាំ', due: '2026-04-01' }, { title: 'ដាក់របាយការណ៍ប្រចាំឆ្នាំ', due: '2026-05-01' }), false);
});
