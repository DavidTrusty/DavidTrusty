// v2.4 / v2.5 — project and task rules (public/assets/js/workcore.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../../public/assets/js/workcore.js';
import { merge3 } from '../../public/assets/js/syncmerge.js';

test('projects and tasks are normalised: bad values replaced, ids kept, duplicates dropped', () => {
  const w = W.normWork({ projects: [{ id: 'p1', name: ' ច្បាប់ ', status: 'x', ai: 'never', docs: ['a', 'a', 5, 'b'], milestones: [{ id: 'm1', title: 'T', date: '2026-13-40' }, { title: 'no id' }] }, { id: 'p1', name: 'dup' }],
    tasks: [{ id: 't1', title: 'x', due: 'tomorrow', prio: 9, repeat: 'weekly', remind: [60, 60, -5, 'a', 1440] }] });
  assert.equal(w.projects.length, 1);
  const p = w.projects[0];
  assert.equal(p.name, 'ច្បាប់'); assert.equal(p.status, 'active'); assert.equal(p.ai, 'never');
  assert.deepEqual(p.docs, ['a', 'b']);
  assert.equal(p.milestones.length, 1); assert.equal(p.milestones[0].date, '');
  const k = w.tasks[0];
  assert.equal(k.due, ''); assert.equal(k.prio, 2); assert.equal(k.repeat, '', 'no repeat without a due date'); assert.deepEqual(k.remind, [60, 1440]);
});

test('buckets: overdue, today, this week, later, no date, done', () => {
  const mk = (id, due, extra = {}) => W.normTask({ id, title: id, due, ...extra });
  const b = W.taskBuckets([mk('a', '2026-03-01'), mk('b', '2026-03-10'), mk('c', '2026-03-15'), mk('d', '2026-04-30'), mk('e', ''), mk('f', '2026-03-02', { done: true }), mk('g', '2026-03-10', { prio: 1 })], '2026-03-10');
  assert.deepEqual(b.overdue.map((x) => x.id), ['a']);
  assert.deepEqual(b.today.map((x) => x.id), ['g', 'b'], 'urgent first on the same day');
  assert.deepEqual(b.week.map((x) => x.id), ['c']); assert.deepEqual(b.later.map((x) => x.id), ['d']);
  assert.deepEqual(b.noDate.map((x) => x.id), ['e']); assert.deepEqual(b.done.map((x) => x.id), ['f']);
});

test('completing a repeating task keeps the finished one and opens the next (month end handled)', () => {
  const k = W.normTask({ id: 't', title: 'report', due: '2026-01-31', repeat: 'monthly', sub: [{ id: 's', title: 'x', done: true }] });
  const [done, next] = W.completeTask(k, 1000);
  assert.equal(done.done, true); assert.equal(done.repeat, '');
  assert.equal(next.due, '2026-02-28'); assert.equal(next.done, false); assert.notEqual(next.id, 't'); assert.equal(next.sub[0].done, false); assert.equal(next.repeat, 'monthly');
  assert.equal(W.completeTask(W.normTask({ id: 'w', title: 'w', due: '2026-12-28', repeat: 'weekly' }))[1].due, '2027-01-04');
  assert.equal(W.completeTask(W.normTask({ id: 'o', title: 'o', due: '2026-12-28' })).length, 1);
});

test('project dashboard numbers and time line (each date says what it is)', () => {
  const p = W.normProject({ id: 'p', name: 'Draft law', docs: ['d1', 'd2', 'gone'], events: ['e1'], milestones: [{ id: 'm', title: 'Council', date: '2026-04-01' }, { id: 'm2', title: 'old', date: '2026-01-01', done: true }],
    decisions: [{ id: 'c', text: 'agreed', date: '2026-03-05' }], issues: [{ id: 'i', text: 'open' }, { id: 'j', text: 'closed', done: true }] });
  const docs = [{ id: 'd1', title: 'A', docDate: '2026-02-01', createdAt: Date.UTC(2026, 2, 1) }, { id: 'd2', title: 'B', createdAt: Date.UTC(2026, 2, 3, 12) }];
  const tasks = [W.normTask({ id: 't1', title: 'reply', due: '2026-03-09', project: 'p' }), W.normTask({ id: 't2', title: 'x', due: '2026-03-20', project: 'p' }), W.normTask({ id: 't3', title: 'other', due: '2026-03-01', project: 'q' })];
  const s = W.projectStats(p, tasks, docs, '2026-03-10');
  assert.equal(s.docs, 2); assert.equal(s.missingDocs, 1); assert.equal(s.tasksOpen, 2); assert.equal(s.overdue, 1); assert.equal(s.issuesOpen, 1);
  assert.deepEqual(s.next, { date: '2026-03-20', kind: 'task', title: 'x' });
  const tl = W.projectTimeline(p, { docs, tasks, events: [{ id: 'e1', date: '2026-03-12', title: 'Meeting', start: '09:00' }] });
  assert.deepEqual(tl.map((e) => e.kind + ':' + e.date), ['milestone:2026-01-01', 'doc:2026-02-01', 'added:2026-03-03', 'decision:2026-03-05', 'task:2026-03-09', 'event:2026-03-12', 'task:2026-03-20', 'milestone:2026-04-01']);
});

test('AI rule: the stricter of the document label and its projects wins', () => {
  const ps = [W.normProject({ id: 'a', name: 'a', ai: 'ask', docs: ['d'] }), W.normProject({ id: 'b', name: 'b', ai: 'never', docs: ['x'] })];
  assert.equal(W.strictest('yes', ps, 'd'), 'ask');
  assert.equal(W.strictest('never', ps, 'd'), 'never');
  assert.equal(W.strictest('yes', ps, 'x'), 'never');
  assert.equal(W.strictest('ask', ps, 'other'), 'ask');
  assert.equal(W.strictest('yes', ps, 'other'), 'yes');
});

test('advanced search combines fields; Khmer matches ignore spaces; says where it matched', () => {
  const doc = { id: 'd', title: 'លិខិតអញ្ជើញ', category: 'invitation', status: 'review', tags: ['ថវិកា'], docDate: '2026-03-12' };
  const x = { doc, text: 'ក្រសួង សេដ្ឋកិច្ច និងហិរញ្ញវត្ថុ លោក សុខ វិបុល លេខ ៣៤៧ សជណ', number: '៣៤៧ សជណ', subject: 'ការប្រជុំ អន្តរក្រសួង', notes: 'ត្រូវឆ្លើយតប', projectDocs: new Set(['d']) };
  assert.deepEqual(W.advMatch({ institution: 'ក្រសួងសេដ្ឋកិច្ច', person: 'សុខ វិបុល', number: '៣៤៧', subject: 'ប្រជុំអន្តរក្រសួង', notes: 'ឆ្លើយ', category: 'invitation', tag: 'ថវិកា', project: 'p', from: '2026-03-01', to: '2026-03-31' }, x),
    ['number', 'subject', 'institution', 'person', 'notes']);
  assert.equal(W.advMatch({ institution: 'ក្រសួងអប់រំ' }, x), null);
  assert.equal(W.advMatch({ from: '2026-04-01' }, x), null);
  assert.equal(W.advMatch({ status: 'final' }, x), null);
  assert.equal(W.advMatch({ project: 'p' }, { ...x, projectDocs: new Set() }), null);
  assert.deepEqual(W.advNeeds({ title: 'x', status: 'review' }), { text: false, state: false });
  assert.deepEqual(W.advNeeds({ person: 'x', notes: 'y' }), { text: true, state: true });
});

test('text of notes and answers is collected from a document state; pen coordinates are not', () => {
  const s = { annotations: [{ id: 'a1', type: 'text', text: 'ពិនិត្យឡើងវិញ', strokes: [{ pts: [{ nx: 0.1, ny: 0.2 }] }] }], selections: [{ id: 's', text: 'selected words', brief: 'brief answer', rectsN: [[0, 0, 1, 1]] }], chats: [{ msgs: [{ role: 'user', text: 'question?' }] }], bookmarks: [{ page: 2, label: 'ទំព័រសំខាន់' }] };
  const tx = W.stateText(s);
  for (const w of ['ពិនិត្យឡើងវិញ', 'selected words', 'brief answer', 'question?', 'ទំព័រសំខាន់']) assert.ok(tx.includes(w), w);
  assert.ok(!tx.includes('0.1'));
});

test('two devices editing different projects and tasks merge without loss', () => {
  const base = W.normWork({ projects: [{ id: 'p1', name: 'One', docs: ['a'], createdAt: 1, updatedAt: 1 }], tasks: [{ id: 't1', title: 'T', createdAt: 1, updatedAt: 1 }] });
  const local = structuredClone(base), remote = structuredClone(base);
  local.projects[0].docs.push('b'); local.tasks.push(W.normTask({ id: 't2', title: 'here', createdAt: 2, updatedAt: 2 }));
  remote.projects[0].docs.push('c'); remote.projects.push(W.normProject({ id: 'p2', name: 'Two', createdAt: 3, updatedAt: 3 })); remote.tasks[0].done = true; remote.tasks[0].doneAt = 5;
  const { value, conflicts } = merge3(base, local, remote);
  const w = W.normWork(value);
  assert.deepEqual([...w.projects[0].docs].sort(), ['a', 'b', 'c']);
  assert.deepEqual(w.projects.map((p) => p.id).sort(), ['p1', 'p2']);
  assert.deepEqual(w.tasks.map((k) => k.id).sort(), ['t1', 't2']);
  assert.equal(w.tasks.find((k) => k.id === 't1').done, true);
  assert.equal(conflicts.length, 0);
});

test('v3.1 task reminders: fire once at due time minus the chosen minutes (08:00 without a time), not for done tasks', async () => {
  const { zonedEpoch } = await import('../../public/assets/js/calcore.js');
  const ep = (d, hm) => zonedEpoch(d, hm);
  const k = W.normTask({ id: 'k1', title: 'SYNTHETIC report', due: '2026-12-10', time: '14:00', remind: [60] });
  const at = ep('2026-12-10', '13:00');
  assert.equal(W.dueTaskReminders([k], {}, at - 60000, at - 1000, ep).length, 0);
  const due = W.dueTaskReminders([k], {}, at - 60000, at + 1000, ep);
  assert.equal(due.length, 1); assert.equal(due[0].minutesBefore, 60); assert.ok(due[0].key.startsWith('t:k1@2026-12-10#60'));
  assert.equal(W.dueTaskReminders([k], { [due[0].key]: 1 }, at - 60000, at + 1000, ep).length, 0, 'fires once');
  assert.equal(W.dueTaskReminders([{ ...k, done: true }], {}, at - 60000, at + 1000, ep).length, 0, 'done tasks are quiet');
  const noTime = W.normTask({ id: 'k2', title: 'x', due: '2026-12-10', remind: [1440] });
  const at2 = ep('2026-12-09', '08:00');
  assert.equal(W.dueTaskReminders([noTime], {}, at2 - 1000, at2 + 1000, ep).length, 1, '1 day before at 08:00');
  assert.equal(W.dueTaskReminders([noTime], {}, at2 - 1000, at2 + 7 * 3600000, ep).length, 0, 'more than 6 hours late: not shown');
});
