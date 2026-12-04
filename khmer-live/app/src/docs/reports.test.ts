import { describe, expect, it } from 'vitest';
import type { Briefing } from '../intel/types';
import { assistantBody, buildBlocks, splitAssistantBody, textBlocks } from './blocks';
import { toDocx } from './docx';
import { LABELS_EN, LABELS_KM, SAMPLE_START, SAMPLE_TZ, sampleDoc } from './fixtures';
import { KIND_LABELS_EN, KIND_LABELS_KM } from './labels';
import type { Block, SavedDoc, Section } from './model';
import { BRIEFING_LABELS_EN, BRIEFING_LABELS_KM, buildBriefingBlocks, buildMultiMeetingBlocks } from './reports';
import type { BriefingLabels } from './reports';
import { toPlainText } from './text';
import { unzipStored, xmlProblem } from './testkit';

const env = { tzOffsetMinutes: SAMPLE_TZ };
const DAY = 86_400_000;
const headings = (blocks: Block[]) => blocks.filter((b) => b.t === 'h').map((b) => (b as { text: string }).text);
const after = (blocks: Block[], heading: string) => blocks[blocks.findIndex((b) => b.t === 'h' && b.text === heading) + 1];

function briefing(extra: Partial<Briefing> = {}): Briefing {
  const at = SAMPLE_START;
  const src = { docId: 'example-1', docTitle: 'EXAMPLE meeting A', meetingAt: at };
  return {
    kind: 'weekly',
    title: '',
    from: Date.UTC(2026, 10, 8, 17, 0), // 09/11 00:00 Phnom Penh
    to: Date.UTC(2026, 10, 15, 17, 0), // exclusive: 16/11 00:00
    generatedAt: Date.UTC(2026, 10, 14, 3, 30),
    meetings: [
      { id: 'example-2', title: 'EXAMPLE meeting B', startedAt: at + DAY, location: '', confidential: true },
      { id: 'example-1', title: 'EXAMPLE meeting A', startedAt: at, location: 'Room A', confidential: false },
    ],
    decisions: [{ ...src, text: 'Hold the workshop in January' }],
    agreements: [],
    actions: [
      { ...src, text: 'Send the draft programme', owner: 'M. C', deadline: 'next week' },
      { ...src, text: 'Prepare the budget estimate' },
    ],
    upcoming: [{ ...src, text: 'Send the draft programme', owner: 'M. C', deadline: 'next week', deadlineAt: Date.UTC(2026, 10, 19, 0, 0) }],
    unresolved: [{ ...src, text: 'Venue' }],
    followUps: [],
    ...extra,
  };
}

describe('label sets', () => {
  it('Khmer and English briefing labels have the same keys, none empty', () => {
    const keys = (l: BriefingLabels) => Object.keys(l).sort();
    expect(keys(BRIEFING_LABELS_KM)).toEqual(keys(BRIEFING_LABELS_EN));
    for (const l of [BRIEFING_LABELS_KM, BRIEFING_LABELS_EN]) {
      for (const [k, v] of Object.entries(l)) {
        if (typeof v === 'string') expect(v.trim(), k).not.toBe('');
        else for (const x of Object.values(v)) expect(String(x).trim()).not.toBe('');
      }
    }
    expect(Object.keys(KIND_LABELS_KM).sort()).toEqual(Object.keys(KIND_LABELS_EN).sort());
  });
});

describe('buildBriefingBlocks', () => {
  const L = BRIEFING_LABELS_EN;
  const b = buildBriefingBlocks(briefing(), L, env);

  it('title, period (exclusive end), counts, sections in order, disclaimer last', () => {
    expect(b[0]).toEqual({ t: 'title', text: L.kindNames.weekly });
    expect(b[1]).toEqual({ t: 'badge', text: L.confidential }); // one meeting is confidential
    expect(b[2]).toEqual({ t: 'meta', rows: [[L.period, '09/11/2026 – 15/11/2026'], [L.meetingCount, '2'], [L.generated, '14/11/2026 10:30']] });
    expect(headings(b)).toEqual([L.meetings, L.decisions, L.agreements, L.actions, L.upcoming, L.unresolved, L.followUps]);
    expect(b[b.length - 1]).toEqual({ t: 'footnote', text: L.disclaimer });
  });

  it('meetings oldest first, confidential marked, missing location = not stated', () => {
    expect(after(b, L.meetings)).toEqual({
      t: 'table',
      head: [L.title, L.date, L.location],
      rows: [['EXAMPLE meeting A', '12/11/2026 09:00', 'Room A'], [`EXAMPLE meeting B [${L.confidential}]`, '13/11/2026 09:00', L.notStated]],
    });
  });

  it('every item names its meeting and date; nothing is filled in', () => {
    expect(after(b, L.decisions)).toEqual({ t: 'bullets', items: ['Hold the workshop in January (Source: EXAMPLE meeting A, 12/11/2026)'] });
    expect(after(b, L.agreements)).toEqual({ t: 'note', text: L.none });
    expect(after(b, L.actions)).toEqual({
      t: 'table',
      head: [L.task, L.owner, L.deadline, L.source],
      rows: [
        ['Send the draft programme', 'M. C', 'next week', 'EXAMPLE meeting A, 12/11/2026'],
        ['Prepare the budget estimate', L.notStated, L.notStated, 'EXAMPLE meeting A, 12/11/2026'],
      ],
    });
    // upcoming: the written deadline and the date it was read as
    expect((after(b, L.upcoming) as { rows: string[][] }).rows[0][2]).toBe('next week (19/11/2026)');
  });

  it('the AI summary is only printed when present, headed and labelled as AI-written', () => {
    expect(b.some((x) => x.t === 'h' && x.text === L.aiSummary)).toBe(false);
    const withAi = buildBriefingBlocks(briefing({ aiSummary: 'First paragraph.\nSecond paragraph.', aiProvider: 'example-model' }), L, env);
    const i = withAi.findIndex((x) => x.t === 'h' && x.text === L.aiSummary);
    expect(i).toBeGreaterThan(0);
    expect(withAi[i + 1]).toEqual({ t: 'note', text: `${L.aiWritten} ${L.aiProvider}: example-model` });
    expect(withAi[i + 2]).toEqual({ t: 'p', text: 'First paragraph.' });
    expect(withAi[i + 3]).toEqual({ t: 'p', text: 'Second paragraph.' });
  });

  it('a selection without a period prints no period row; Khmer uses ៖', () => {
    const k = buildBriefingBlocks(briefing({ kind: 'selection', from: NaN, to: NaN, title: 'EXAMPLE' }), BRIEFING_LABELS_KM, { ...env, header: 'អង្គភាពឧទាហរណ៍' });
    expect(k[0]).toEqual({ t: 'header', text: 'អង្គភាពឧទាហរណ៍' });
    expect(k[1]).toEqual({ t: 'title', text: 'EXAMPLE' });
    const meta = k.find((x) => x.t === 'meta') as { rows: [string, string][] };
    expect(meta.rows.map((r) => r[0])).toEqual([BRIEFING_LABELS_KM.meetingCount, BRIEFING_LABELS_KM.generated]);
    expect(JSON.stringify(k)).toContain(`${BRIEFING_LABELS_KM.source}៖ EXAMPLE meeting A`);
  });

  it('renders to Word and text like any document', () => {
    for (const f of unzipStored(toDocx(b, { title: 'x', lang: 'en', pageLabel: 'Page' }))) expect(xmlProblem(f.text), f.name).toBeNull();
    const txt = toPlainText(b);
    expect(txt).toContain('Hold the workshop in January (Source: EXAMPLE meeting A, 12/11/2026)');
    expect(txt.trimEnd().endsWith(L.disclaimer)).toBe(true);
  });
});

describe('buildMultiMeetingBlocks', () => {
  const second = (): SavedDoc => {
    const d = sampleDoc();
    d.id = 'example-2';
    d.title = 'EXAMPLE — follow-up meeting';
    d.startedAt += 7 * DAY;
    d.endedAt = d.startedAt + 30 * 60_000;
    d.confidential = true;
    d.minutes = { ...d.minutes!, decisions: ['Venue: provincial hall (EXAMPLE)'], actions: [{ task: 'Book the hall', owner: '', deadline: '' }], unresolved: [], agreements: [] };
    return d;
  };
  const opts = { labels: LABELS_EN, report: BRIEFING_LABELS_EN, env };
  const b = buildMultiMeetingBlocks([second(), sampleDoc()], opts);
  const R = BRIEFING_LABELS_EN;

  it('each meeting (oldest first) with its details and minutes, then combined lists with sources', () => {
    const titles = b.filter((x) => x.t === 'title').map((x) => (x as { text: string }).text);
    expect(titles).toEqual([R.multiTitle, `1. ${sampleDoc().title}`, `2. EXAMPLE — follow-up meeting`, R.combined]);
    expect(b[1]).toEqual({ t: 'badge', text: R.confidential });
    expect(b[2]).toEqual({ t: 'meta', rows: [[R.period, '12/11/2026 – 19/11/2026'], [R.meetingCount, '2']] });
    expect(b.filter((x) => x.t === 'meta').length).toBe(3); // report + one per meeting
    // recommendations are not repeated by default
    expect(headings(b)).not.toContain(LABELS_EN.recommendations);
    const combined = b.slice(b.findIndex((x) => x.t === 'title' && x.text === R.combined));
    expect(after(combined, R.decisions)).toEqual({
      t: 'bullets',
      items: [
        ...sampleDoc().minutes!.decisions.map((d) => `${d} (Source: ${sampleDoc().title}, 12/11/2026)`),
        'Venue: provincial hall (EXAMPLE) (Source: EXAMPLE — follow-up meeting, 19/11/2026)',
      ],
    });
    const actions = after(combined, R.actions) as { head: string[]; rows: string[][] };
    expect(actions.head).toEqual([R.task, R.owner, R.deadline, R.source]);
    expect(actions.rows[actions.rows.length - 1]).toEqual(['Book the hall', R.notStated, R.notStated, 'EXAMPLE — follow-up meeting, 19/11/2026']);
    expect(after(combined, R.agreements)).toEqual({ t: 'note', text: R.none });
    expect(b.filter((x) => x.t === 'footnote')).toEqual([{ t: 'footnote', text: LABELS_EN.disclaimer }]);
    expect(b[b.length - 1].t).toBe('footnote');
  });

  it('one meeting: no combined part; sections can be chosen', () => {
    const one = buildMultiMeetingBlocks([sampleDoc()], { ...opts, sections: ['details', 'decisions'] as Section[], title: 'EXAMPLE report' });
    expect(one[0]).toEqual({ t: 'title', text: 'EXAMPLE report' });
    expect(headings(one)).toEqual([LABELS_EN.decisions]);
  });
});

describe('buildBlocks: 3.0 kinds', () => {
  const base = (kind: SavedDoc['kind'], change: (d: SavedDoc) => void = () => undefined) => {
    const d = sampleDoc();
    d.kind = kind;
    d.minutes = null;
    d.notes = '';
    change(d);
    return buildBlocks(d, { template: 'minutes', labels: LABELS_EN }, env);
  };
  const K = KIND_LABELS_EN;

  it('speaker names come from doc.speakers, else the typed name, else "Speaker N"', () => {
    const b = buildBlocks(
      { ...sampleDoc(), speakers: { '1': 'Chair (EXAMPLE)' }, lines: sampleDoc().lines.slice(0, 3).map((l, i) => ({ ...l, speaker: i === 1 ? 'Ms. B' : '', speakerId: i === 1 ? undefined : String(i + 1 === 1 ? 1 : 3) })) },
      { template: 'khmer', labels: LABELS_EN },
      env,
    );
    expect(b.filter((x) => x.t === 'line').map((x) => (x as { speaker: string }).speaker)).toEqual(['Chair (EXAMPLE)', 'Ms. B', `${K.speaker} 3`]);
  });

  it("custom template 'speakers' section: statements grouped per speaker", () => {
    const d = sampleDoc();
    const b = buildBlocks(d, { template: 'custom', sections: ['speakers'] as unknown as Section[], labels: LABELS_EN }, env);
    expect(headings(b)).toEqual([K.speakers]);
    const i = b.findIndex((x) => x.t === 'p' && x.text === 'Ms. B:');
    expect(i).toBeGreaterThan(0);
    const items = (b[i + 1] as { items: string[] }).items;
    expect(items[0]).toBe(`09:01 ${d.lines[1].text}`);
    expect(items.some((t) => t.includes(`[${LABELS_EN.unclear}]`))).toBe(true);
    // the line without a speaker is not attributed to anyone
    expect(JSON.stringify(b)).not.toContain('projector');
  });

  it('audio: details and timestamped transcript (template-driven)', () => {
    const b = buildBlocks({ ...sampleDoc(), kind: 'audio', minutes: null }, { template: 'bilingual', labels: LABELS_EN }, env);
    expect(b.filter((x) => x.t === 'line').length).toBe(sampleDoc().lines.length);
    expect((b.find((x) => x.t === 'line') as { time: string }).time).toBe('09:00');
  });

  it('camera / text: original and translation', () => {
    const b = base('camera', (d) => { d.lines = [{ at: d.startedAt, speaker: '', src: 'Bonjour', srcLang: 'fr', text: 'សួស្តី', tgtLang: 'km' }, { at: d.startedAt, speaker: '', src: 'Merci', srcLang: 'fr', text: '', tgtLang: 'km' }]; });
    expect(headings(b)).toEqual([LABELS_EN.original, LABELS_EN.translation]);
    expect(after(b, LABELS_EN.original)).toEqual({ t: 'p', text: 'Bonjour' });
    const i = b.findIndex((x) => x.t === 'h' && x.text === LABELS_EN.translation);
    expect(b.slice(i + 1, i + 3)).toEqual([{ t: 'p', text: 'សួស្តី' }, { t: 'p', text: `[${LABELS_EN.original}] Merci` }]);
    const t = base('text', (d) => { d.lines = []; d.body = 'Translated body'; });
    expect(after(t, LABELS_EN.original)).toEqual({ t: 'note', text: LABELS_EN.notStated });
    expect(after(t, LABELS_EN.translation)).toEqual({ t: 'p', text: 'Translated body' });
    expect(t[t.length - 1]).toEqual({ t: 'footnote', text: LABELS_EN.disclaimer });
  });

  it('assistant: question and answer, the answer labelled as AI-written', () => {
    const body = assistantBody('What was decided?', 'Two things:\n- a workshop in January\n- translation into Khmer');
    expect(splitAssistantBody(body)).toEqual({ question: 'What was decided?', answer: 'Two things:\n- a workshop in January\n- translation into Khmer' });
    const b = base('assistant', (d) => { d.lines = []; d.body = body; });
    expect(headings(b)).toEqual([K.question, K.answer]);
    expect(after(b, K.answer)).toEqual({ t: 'note', text: K.aiWritten });
    const i = b.findIndex((x) => x.t === 'h' && x.text === K.answer);
    expect(b.slice(i + 2, i + 4)).toEqual([{ t: 'p', text: 'Two things:' }, { t: 'bullets', items: ['a workshop in January', 'translation into Khmer'] }]);
    expect(splitAssistantBody('only an answer')).toEqual({ question: '', answer: 'only an answer' });
  });

  it('moments: the lines with the user\'s notes', () => {
    const b = base('moments', (d) => { d.lines = [{ ...d.lines[1], bookmarked: true, note: 'check the dates' }, { ...d.lines[2], bookmarked: true }]; });
    expect(headings(b)).toEqual([K.moments]);
    const i = b.findIndex((x) => x.t === 'h');
    expect(b[i + 1].t).toBe('line');
    expect(b[i + 2]).toEqual({ t: 'note', text: `${LABELS_EN.notes}: check the dates` });
    expect(b[i + 3].t).toBe('line');
  });

  it('note / report: body paragraphs; Khmer labels picked from Khmer DocLabels', () => {
    const b = base('note', (d) => { d.lines = []; d.body = 'Line one\n\nLine two'; });
    expect(headings(b)).toEqual([K.content]);
    expect(b.filter((x) => x.t === 'p')).toEqual([{ t: 'p', text: 'Line one' }, { t: 'p', text: 'Line two' }]);
    const km = buildBlocks({ ...sampleDoc(), kind: 'report', minutes: null, notes: '', body: 'ក' }, { template: 'minutes', labels: LABELS_KM }, env);
    expect(headings(km)).toEqual([KIND_LABELS_KM.content]);
    expect(km[km.length - 1]).toEqual({ t: 'footnote', text: LABELS_KM.disclaimer });
  });

  it('textBlocks: paragraphs and bullet lists', () => {
    expect(textBlocks('a\n- b\n* c\n\n1. d\ne')).toEqual([{ t: 'p', text: 'a' }, { t: 'bullets', items: ['b', 'c'] }, { t: 'bullets', items: ['d'] }, { t: 'p', text: 'e' }]);
    expect(textBlocks('')).toEqual([]);
  });
});
