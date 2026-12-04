import { describe, expect, it } from 'vitest';
import { Library, memoryVault } from '../docs/library';
import { answerFromMinutes, classify, periodOf } from './answers';
import { briefingRange, briefingSections, briefingSnippets, briefingText, buildBriefing } from './briefing';
import { clearHistory, conversationFor, getKeepHistory, loadHistory, saveHistory, setKeepHistory, snippetsFromHits, type ChatMessage } from './assistant';
import { findDates, isTentative, parseDeadline } from './dates';
import { buildIndex, locateLine, periodRange, search } from './retrieve';
import { intelStrings } from './strings';
import { latinDigits, tokenize } from './text';
import { NOW, at, library } from './fixtures.test-util';

describe('tokenisation', () => {
  it('splits Khmer into words with Intl.Segmenter, drops question words, normalises digits', () => {
    const t = tokenize('តើកិច្ចប្រជុំម្សិលមិញបានសម្រេចអ្វីខ្លះ? ថវិកា ២០២៧');
    expect(t).toContain('កិច្ចប្រជុំ');
    expect(t).toContain('ម្សិលមិញ');
    expect(t).toContain('សម្រេច'); // «បានសម្រេច» also yields the bare verb
    expect(t).toContain('2027');
    expect(t).not.toContain('តើ');
    expect(latinDigits('១៥/០១/២០២៧')).toBe('15/01/2027');
  });
  it('Latin words are lower-cased without stop words', () => {
    expect(tokenize('What was DECIDED about the Budget?')).toEqual(['decided', 'budget']);
  });
  it('falls back to Khmer character bigrams without a segmenter', () => {
    const t = tokenize('ថវិកា budget', { segmenter: null });
    expect(t).toContain('budget');
    expect(t).toContain('ថវ');
    expect(t.length).toBeGreaterThan(2);
  });
});

describe('meeting memory (BM25 retrieval)', () => {
  const docs = library();
  const idx = buildIndex(docs);

  it('never indexes the recycle bin', () => {
    expect(JSON.stringify(search(idx, 'SECRET deleted'))).not.toContain('SECRET');
    expect(idx.docs.has('trashed')).toBe(false);
  });

  it('ranks the passage that matches best first and keeps its source', () => {
    const hits = search(idx, 'របាយការណ៍ហិរញ្ញវត្ថុ', {}, { now: NOW });
    expect(hits[0]!.docId).toBe('budget');
    expect(['action', 'line']).toContain(hits[0]!.field);
    const line = hits.find((h) => h.field === 'line')!;
    expect(line).toMatchObject({ docTitle: 'ប្រជុំថវិកាក្រសួង', lineIndex: 1, at: at(3, 9, 10), original: 'Mrs Chan will prepare the financial report.', confidential: false });
  });

  it('a rare word outranks a common one (IDF)', () => {
    const hits = search(idx, 'vaccines meeting');
    expect(hits[0]!.docId).toBe('health');
    expect(hits[0]!.confidential).toBe(true);
  });

  it('searches the original words too, and works with the bigram fallback', () => {
    expect(search(idx, 'financial report')[0]!.lineIndex).toBe(1);
    const fb = buildIndex(docs, { segmenter: null });
    expect(search(fb, 'ថវិកាឆ្នាំ')[0]!.docId).toBe('budget');
  });

  it('filters: period, meeting, participant, keywords, decisions only, action items only', () => {
    expect(new Set(search(idx, '', { period: 'yesterday' }, { now: NOW }).map((h) => h.docId))).toEqual(new Set(['budget']));
    expect(new Set(search(idx, '', { period: 'thisWeek' }, { now: NOW }).map((h) => h.docId))).toEqual(new Set(['budget', 'health']));
    expect(search(idx, '', { period: 'lastWeek' }, { now: NOW })).toEqual([]);
    expect(new Set(search(idx, 'decision', { period: 'any' }).map((h) => h.docId))).toContain('old');
    expect(search(idx, '', { docIds: ['health'] }).every((h) => h.docId === 'health')).toBe(true);
    const chan = search(idx, '', { participant: 'ចាន់' });
    expect(chan.length).toBeGreaterThan(0);
    expect(chan.filter((h) => h.field === 'line').every((h) => h.speaker === 'លោកស្រី ចាន់')).toBe(true);
    expect(search(idx, '', { participant: 'សុខ' }).some((h) => h.field === 'line' && h.lineIndex === 0)).toBe(true); // named diarised speaker
    expect(search(idx, '', { only: 'decisions' }).every((h) => h.field === 'decision' || h.field === 'agreement')).toBe(true);
    expect(search(idx, '', { only: 'actions' }).every((h) => h.field === 'action')).toBe(true);
    expect(search(idx, '', { keywords: 'vaccine vaccines' }).every((h) => h.docId === 'health')).toBe(true);
    const [a, b] = periodRange('custom', NOW, { from: at(1), to: at(2) });
    expect(search(idx, '', { period: 'custom', from: a, to: b }).every((h) => h.docId === 'health')).toBe(true);
  });

  it('recommendations are not searchable as meeting facts', () => {
    expect(search(idx, 'គណៈកម្មការ').some((h) => h.text.includes('គណៈកម្មការ'))).toBe(false);
  });

  it('locates the transcript line behind a minutes item only when it clearly matches', () => {
    expect(locateLine(docs[0]!, 'រៀបចំរបាយការណ៍ហិរញ្ញវត្ថុ')).toBe(1);
    expect(locateLine(docs[0]!, 'something unrelated entirely')).toBeUndefined();
  });

  it('snippets for the AI carry numbered sources and the confidential flag', () => {
    const { snippets, sources, confidential } = snippetsFromHits(search(idx, 'vaccines'));
    expect(snippets[0]!.id).toBe('S1');
    expect(sources.S1!.docId).toBe('health');
    expect(confidential).toBe(true);
    expect(snippetsFromHits(search(idx, 'ថវិកា', { docIds: ['budget'] })).confidential).toBe(false);
  });
});

describe('structured answers (no AI)', () => {
  const docs = library();
  const km = intelStrings.km;

  it('recognises the five example questions and English equivalents', () => {
    expect(classify(km.a_q1)).toBe('decisions');
    expect(classify(km.a_q2)).toBe('owner');
    expect(classify(km.a_q3)).toBe('deadline');
    expect(classify(km.a_q4)).toBe('unresolved');
    expect(classify(km.a_q5)).toBe('summary');
    expect(classify('Who is responsible for the report?')).toBe('owner');
    expect(classify('When is the deadline for the schedule?')).toBe('deadline');
    expect(classify('What issues are still unresolved?')).toBe('unresolved');
    expect(classify('What was decided last week?')).toBe('decisions');
    expect(classify('Tell me a joke')).toBeNull();
    expect(periodOf(km.a_q1)).toBe('yesterday');
    expect(periodOf(km.a_q5)).toBe('thisWeek');
  });

  it('what was decided yesterday: decisions and agreements quoted with their source', () => {
    const a = answerFromMinutes(docs, km.a_q1, { now: NOW })!;
    expect(a.found).toBe(true);
    expect(a.items.map((i) => i.text)).toEqual(['អនុម័តថវិកាឆ្នាំ 2027', 'ឯកភាពលើការកាត់បន្ថយចំណាយ']);
    expect(a.items[0]!.source).toMatchObject({ docId: 'budget', docTitle: 'ប្រជុំថវិកាក្រសួង', meetingAt: at(3), field: 'decision', lineIndex: 0 });
    expect(a.text).toContain('03/12/2026');
    expect(a.text).not.toContain('គណៈកម្មការ'); // the recommendation is not a decision
  });

  it('who is responsible: only owners that were stated; topic narrows; unknown topic → not found', () => {
    const all = answerFromMinutes(docs, km.a_q2, { now: NOW })!;
    expect(all.items.map((i) => i.owner)).toEqual(['លោកស្រី ចាន់', 'លោក សុខ', 'Dr. Vann', 'Ministry']);
    const report = answerFromMinutes(docs, 'Who is responsible for the distribution schedule?', { now: NOW, lang: 'en' })!;
    expect(report.items.map((i) => i.owner)).toEqual(['Dr. Vann']);
    const none = answerFromMinutes(docs, 'Who is responsible for the airport?', { now: NOW, lang: 'en' })!;
    expect(none.found).toBe(false);
    expect(none.text).toBe(intelStrings.en.s_noOwnerFound);
    expect(answerFromMinutes(docs, km.a_q2, { now: NOW, filters: { period: 'lastWeek' } })!.found).toBe(false);
  });

  it('when is the deadline: deadlines exactly as written', () => {
    const a = answerFromMinutes(docs, 'When is the deadline for the financial report?', { now: NOW, lang: 'en' })!;
    expect(a.items).toHaveLength(0); // the task is written in Khmer
    const k = answerFromMinutes(docs, 'តើកាលបរិច្ឆេទកំណត់សម្រាប់របាយការណ៍ហិរញ្ញវត្ថុគឺនៅពេលណា?', { now: NOW })!;
    expect(k.items.map((i) => i.deadline)).toEqual(['10/12/2026']);
    expect(k.text).toContain('10/12/2026');
    const all = answerFromMinutes(docs, km.a_q3, { now: NOW })!;
    expect(all.items.map((i) => i.deadline)).toContain('សប្តាហ៍ក្រោយ'); // unparsed text is still listed as written
  });

  it('what is unresolved, and the honest "not found" sentence', () => {
    const a = answerFromMinutes(docs, km.a_q4, { now: NOW })!;
    expect(a.items.map((i) => i.text)).toEqual(['ទីតាំងអគារថ្មីមិនទាន់សម្រេច']);
    const none = answerFromMinutes(docs, km.a_q4, { now: NOW, filters: { docIds: ['health'] } })!;
    expect(none.found).toBe(false);
    expect(none.text).toBe('មិនមានព័ត៌មាននេះនៅក្នុងកិច្ចប្រជុំដែលបានរក្សាទុកទេ។');
    expect(none.items).toEqual([]);
  });

  it('summarise this week: the saved summaries per meeting, nothing written new', () => {
    const a = answerFromMinutes(docs, km.a_q5, { now: NOW })!;
    expect(a.items.map((i) => i.text)).toEqual(['កិច្ចប្រជុំបានអនុម័តថវិកាឆ្នាំ 2027។', 'Partners discussed vaccine delivery.']);
    expect(a.items.every((i) => i.source.docId)).toBe(true);
  });

  it('"last meeting" means the most recent one', () => {
    const a = answerFromMinutes(docs, 'What was decided in the last meeting?', { now: NOW, lang: 'en' })!;
    expect(a.items.map((i) => i.source.docId)).toEqual(['budget', 'budget']);
  });
});

describe('deadline dates', () => {
  it('reads Khmer and Latin complete dates', () => {
    const d = (y: number, m: number, day: number) => new Date(y, m - 1, day).getTime();
    expect(parseDeadline('10/12/2026')).toBe(d(2026, 12, 10));
    expect(parseDeadline('១០/១២/២០២៦')).toBe(d(2026, 12, 10));
    expect(parseDeadline('2027-01-15')).toBe(d(2027, 1, 15));
    expect(parseDeadline('ថ្ងៃទី 15 ខែមករា ឆ្នាំ 2027')).toBe(d(2027, 1, 15));
    expect(parseDeadline('ថ្ងៃទី ១៥ ខែកុម្ភៈ ឆ្នាំ ២០២៧')).toBe(d(2027, 2, 15));
    expect(parseDeadline('15 January 2027')).toBe(d(2027, 1, 15));
    expect(parseDeadline('by January 8, 2027')).toBe(d(2027, 1, 8));
    expect(parseDeadline('the 3rd of Feb 2027')).toBe(d(2027, 2, 3));
  });
  it('leaves ambiguous or incomplete deadlines alone', () => {
    for (const t of ['សប្តាហ៍ក្រោយ', 'next week', '15 January', '15/01', '15/01/27', '31/02/2027', '10/12/2026 or 12/12/2026', 'soon', '', 'ខែមករា']) expect(parseDeadline(t), t).toBeUndefined();
    expect(findDates('10/12/2026 and 10/12/2026')).toHaveLength(1);
  });
  it('flags tentative wording', () => {
    expect(isTentative('ប្រហែលជាប្រជុំ')).toBe(true);
    expect(isTentative('maybe on Friday')).toBe(true);
    expect(isTentative('យើងនឹងប្រជុំ')).toBe(false);
  });
});

describe('briefings', () => {
  const docs = library();

  it('daily: only today; weekly: this week, sources kept, owners/deadlines only as written', () => {
    const [f, t] = briefingRange('weekly', NOW);
    const b = buildBriefing(docs, 'weekly', f, t, { now: NOW });
    expect(b.meetings.map((m) => m.id)).toEqual(['health', 'budget']);
    expect(b.decisions.map((d) => [d.text, d.docId, d.meetingAt])).toEqual([['Approve the vaccine distribution plan', 'health', at(1, 14)], ['អនុម័តថវិកាឆ្នាំ 2027', 'budget', at(3)]]);
    const noOwner = b.actions.find((a) => a.text === 'ពិនិត្យកិច្ចសន្យាអគារ')!;
    expect(noOwner.owner).toBeUndefined(); // never defaulted
    expect(noOwner.deadline).toBe('សប្តាហ៍ក្រោយ');
    expect(noOwner.deadlineAt).toBeUndefined();
    expect(b.actions.find((a) => a.text === 'ផ្ញើលិខិតទៅក្រសួង')!.deadline).toBeUndefined();
    expect(JSON.stringify(b)).not.toContain('គណៈកម្មការ'); // recommendations are not briefing facts
    expect(JSON.stringify(b)).not.toContain('SECRET');
    expect(b.aiSummary).toBeUndefined();
    const [df, dt] = briefingRange('daily', NOW);
    expect(buildBriefing(docs, 'daily', df, dt, { now: NOW }).meetings).toEqual([]);
  });

  it('upcoming: parsed deadlines within 14 days from ALL meetings, soonest first; past ones left out', () => {
    const b = buildBriefing(docs, 'daily', ...briefingRange('daily', NOW), { now: NOW });
    expect(b.upcoming.map((u) => [u.text, u.deadline])).toEqual([
      ['Fix the road', '05/12/2026'], // from an October meeting, due tomorrow
      ['រៀបចំរបាយការណ៍ហិរញ្ញវត្ថុ', '10/12/2026'],
    ]);
  });

  it('nothing is added: every item text exists in the minutes it points to', () => {
    const b = buildBriefing(docs, 'selection', -Infinity, Infinity, { now: NOW });
    const byId = new Map(docs.map((d) => [d.id, d]));
    for (const i of [...b.decisions, ...b.agreements, ...b.actions, ...b.unresolved, ...b.followUps]) {
      expect(JSON.stringify(byId.get(i.docId)!.minutes)).toContain(i.text);
    }
    const text = briefingText(b, 'km');
    expect(text).toContain('អនុម័តថវិកាឆ្នាំ 2027');
    expect(briefingSections(b, 'en').map((s) => s.key)).toEqual(['meetings', 'decisions', 'agreements', 'actions', 'upcoming', 'unresolved', 'followUps']);
    expect(briefingSnippets(b).length).toBeLessThanOrEqual(30);
    expect(briefingSnippets(b)[0]!.id).toBe('S1');
  });
});

describe('assistant history (opt-in, encrypted, never confidential)', () => {
  const msg = (id: string, confidential: boolean): ChatMessage => ({ id, role: 'user', text: id, at: 1, mode: 'memory', confidential });

  it('is kept only when switched on, never stores confidential messages, and clears', async () => {
    const lib = await Library.open(memoryVault());
    await saveHistory(lib, [msg('a', false)]);
    expect(await loadHistory(lib)).toEqual([]); // off by default
    await setKeepHistory(lib, true);
    expect(await getKeepHistory(lib)).toBe(true);
    await saveHistory(lib, [msg('a', false), msg('secret', true)]);
    expect((await loadHistory(lib)).map((m) => m.id)).toEqual(['a']);
    expect((await lib.listRecords('assistant:')).map((r) => r.key).sort()).toEqual(['assistant:history', 'assistant:keep']);
    await clearHistory(lib);
    expect(await loadHistory(lib)).toEqual([]);
    await saveHistory(lib, [msg('b', false)]);
    await setKeepHistory(lib, false);
    expect(await lib.getRecord('assistant:history')).toBeNull();
  });

  it('a conversation that used a confidential document stays confidential', () => {
    expect(conversationFor([msg('a', false)], 'q').confidential).toBe(false);
    const c = conversationFor([msg('a', true), msg('b', false)], 'q');
    expect(c.confidential).toBe(true);
    expect(c.messages.at(-1)).toEqual({ role: 'user', content: 'q' });
  });
});
