// v3.2 automatic backups and retention (pure rules). Synthetic records only.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as AB from '../../public/assets/js/autobackup.js';

const DAY = 86400000;
test('due: off never; first time due; daily after ~a day (an hour early allowed); weekly after a week', () => {
  const now = Date.UTC(2026, 11, 4, 12);
  assert.equal(AB.isDue(now, 0, AB.PERIODS.off), false);
  assert.equal(AB.isDue(now, 0, AB.PERIODS.daily), true);
  assert.equal(AB.isDue(now, now - 22 * 3600000, AB.PERIODS.daily), false);
  assert.equal(AB.isDue(now, now - 23.5 * 3600000, AB.PERIODS.daily), true);
  assert.equal(AB.isDue(now, now - 3 * DAY, AB.PERIODS.weekly), false);
  assert.equal(AB.isDue(now, now - 7 * DAY, AB.PERIODS.weekly), true);
});

test('names sort by time; pruning keeps the newest N automatic backups and never touches other files', () => {
  const n = AB.autoName(new Date(2026, 11, 4, 9, 5, 7));
  assert.equal(n, 'chandydocument-auto-20261204-090507.masbackup');
  assert.ok(AB.NAME_RE.test(n));
  const names = ['meeting-assistant-backup-2026-12-01.masbackup', 'notes.txt',
    'chandydocument-auto-20261201-080000.masbackup', 'chandydocument-auto-20261203-080000.masbackup',
    'chandydocument-auto-20261202-080000.masbackup', 'chandydocument-auto-20261204-080000.masbackup'];
  assert.deepEqual(AB.toPrune(names, 2), ['chandydocument-auto-20261201-080000.masbackup', 'chandydocument-auto-20261202-080000.masbackup']);
  assert.deepEqual(AB.toPrune(names, 7), []);
  assert.deepEqual(AB.toPrune(names, 0), [], 'keep 0 means do not prune');
});

test('bin retention: off by default; only expired items covered by a newer checked backup are removed', () => {
  const now = Date.UTC(2026, 11, 4);
  const docs = [
    { id: 'live' },
    { id: 'old', binnedAt: now - 40 * DAY },
    { id: 'old2', binnedAt: now - 35 * DAY },
    { id: 'recent', binnedAt: now - 5 * DAY },
  ];
  assert.deepEqual(AB.binDecision(docs, now, 0, now), { purge: [], waiting: 0 });
  assert.deepEqual(AB.binDecision(docs, now, 30, 0), { purge: [], waiting: 2 }, 'no backup: nothing removed');
  assert.deepEqual(AB.binDecision(docs, now, 30, now - 38 * DAY), { purge: ['old'], waiting: 1 }, 'backup older than the second item');
  assert.deepEqual(AB.binDecision(docs, now, 30, now - DAY), { purge: ['old', 'old2'], waiting: 0 });
  assert.deepEqual(AB.binDecision(docs, now, 90, now), { purge: [], waiting: 0 });
});
