import { describe, expect, it } from 'vitest';
import { buildBlocks, formatDate, formatTime, sectionsFor } from './blocks';
import { LABELS_EN, LABELS_KM, SAMPLE_TZ, sampleDoc } from './fixtures';
import type { Block, ExportOptions, Section, Template } from './model';
import { TEMPLATE_SECTIONS } from './model';

const L = LABELS_KM;
const env = { tzOffsetMinutes: SAMPLE_TZ };
const opts = (template: Template, extra: Partial<ExportOptions> = {}): ExportOptions => ({ template, labels: L, ...extra });
const build = (template: Template, change: (d: ReturnType<typeof sampleDoc>) => void = () => undefined, extra: Partial<ExportOptions> = {}) => {
  const doc = sampleDoc();
  change(doc);
  return buildBlocks(doc, opts(template, extra), env);
};
const headings = (blocks: Block[]) => blocks.filter((b) => b.t === 'h').map((b) => (b as { text: string }).text);
const after = (blocks: Block[], heading: string) => blocks[blocks.findIndex((b) => b.t === 'h' && b.text === heading) + 1];
const allText = (blocks: Block[]) => JSON.stringify(blocks);

describe('date and time', () => {
  it('formats dd/mm/yyyy and 24-hour HH:MM at the given offset', () => {
    const at = Date.UTC(2026, 0, 5, 23, 7); // 05/01 23:07 UTC
    expect(formatDate(at, 0)).toBe('05/01/2026');
    expect(formatTime(at, 0)).toBe('23:07');
    expect(formatDate(at, 420)).toBe('06/01/2026');
    expect(formatTime(at, 420)).toBe('06:07');
    expect(formatTime(at, -300)).toBe('18:07');
  });
  it('uses the device clock by default', () => {
    const at = Date.UTC(2026, 5, 1, 12, 0);
    const d = new Date(at);
    expect(formatTime(at)).toBe(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  });
});

describe('buildBlocks: every template', () => {
  it('minutes: all sections in order, title first, disclaimer last', () => {
    const b = build('minutes');
    expect(b[0]).toEqual({ t: 'title', text: sampleDoc().title });
    expect(b[b.length - 1]).toEqual({ t: 'footnote', text: L.disclaimer });
    expect(headings(b)).toEqual([L.summary, L.objectives, L.keyPoints, L.statements, L.decisions, L.agreements, L.actions, L.unresolved, L.followUps, L.recommendations, L.notes]);
    expect(b.some((x) => x.t === 'line')).toBe(false);
  });

  it('details table: date, time, duration, location, participants', () => {
    const meta = build('minutes').find((x) => x.t === 'meta');
    expect(meta).toEqual({
      t: 'meta',
      rows: [
        [L.date, '12/11/2026'],
        [L.time, '09:00 – 09:47'],
        [L.duration, `47 ${L.minutesUnit}`],
        [L.location, 'បន្ទប់ប្រជុំ ក (ឧទាហរណ៍)'],
        [L.participants, 'លោក ក, លោកស្រី ខ, Ms. B, M. C'],
      ],
    });
  });

  it('details table leaves out what is empty', () => {
    const meta = build('minutes', (d) => { d.location = '  '; d.participants = ['', ' ']; d.endedAt = null; }).find((x) => x.t === 'meta');
    expect(meta).toEqual({ t: 'meta', rows: [[L.date, '12/11/2026'], [L.time, '09:00']] });
  });

  it('khmer transcript: time, speaker, Khmer text; no original', () => {
    const b = build('khmer');
    expect(headings(b)).toEqual([L.transcript]);
    const lines = b.filter((x) => x.t === 'line');
    expect(lines).toHaveLength(sampleDoc().lines.length);
    expect(lines[1]).toEqual({ t: 'line', time: '09:01', speaker: 'Ms. B', text: sampleDoc().lines[1].text });
    expect(lines.every((l) => l.t === 'line' && l.sub === undefined)).toBe(true);
    expect(lines.map((l) => (l as { time: string }).time)).toEqual([...lines.map((l) => (l as { time: string }).time)].sort());
  });

  it('a failed translation shows the original words, flagged; never dropped', () => {
    const lines = build('khmer').filter((x) => x.t === 'line');
    expect(lines[7]).toEqual({ t: 'line', time: '09:11', speaker: '', text: `[${L.original}] and the room should have a projector <HDMI> & two microphones` });
    const bi = build('bilingual').filter((x) => x.t === 'line');
    expect(bi[7]).toEqual(lines[7]); // no "sub": the original is already the text
  });

  it('an uncertain line carries the unclear marker', () => {
    const line = build('khmer').filter((x) => x.t === 'line')[8];
    expect(line).toMatchObject({ uncertain: true });
    expect((line as { text: string }).text.endsWith(`[${L.unclear}]`)).toBe(true);
    expect(build('khmer').filter((x) => x.t === 'line' && x.uncertain)).toHaveLength(1);
  });

  it('bilingual: the original is the sub line', () => {
    const b = build('bilingual');
    expect(headings(b)).toHaveLength(1);
    expect(headings(b)[0]).toContain(L.transcript);
    const lines = b.filter((x) => x.t === 'line');
    expect(lines[2]).toMatchObject({ speaker: 'M. C', text: sampleDoc().lines[2].text, sub: sampleDoc().lines[2].src });
    // a line that was spoken in Khmer is not printed twice
    expect(lines[0]).toEqual({ t: 'line', time: '09:00', speaker: 'លោក ក', text: sampleDoc().lines[0].text });
    expect(lines.filter((l) => l.t === 'line' && l.sub)).toHaveLength(6);
  });

  it('summary and actions templates print only their sections', () => {
    expect(headings(build('summary'))).toEqual([L.summary, L.keyPoints, L.decisions]);
    expect(headings(build('actions'))).toEqual([L.actions, L.followUps]);
  });

  it('custom prints the ticked sections, once each, and nothing without sections', () => {
    const sections: Section[] = ['decisions', 'details', 'decisions', 'transcriptKhmer'];
    const b = build('custom', undefined, { sections });
    expect(sectionsFor(opts('custom', { sections }))).toEqual(['decisions', 'details', 'transcriptKhmer']);
    expect(headings(b)).toEqual([L.decisions, L.transcript]);
    expect(b.findIndex((x) => x.t === 'meta')).toBeGreaterThan(b.findIndex((x) => x.t === 'bullets'));
    const empty = build('custom');
    expect(empty.map((x) => x.t)).toEqual(['title', 'footnote']);
  });

  it('every template ends with the disclaimer and has exactly one title', () => {
    for (const t of Object.keys(TEMPLATE_SECTIONS) as Template[]) {
      const b = build(t);
      expect(b.filter((x) => x.t === 'title')).toHaveLength(1);
      expect(b.filter((x) => x.t === 'footnote')).toEqual([{ t: 'footnote', text: L.disclaimer }]);
      expect(b[b.length - 1].t).toBe('footnote');
    }
  });
});

describe('buildBlocks: nothing invented', () => {
  it('null minutes: minutes sections are skipped entirely, for every template', () => {
    for (const t of Object.keys(TEMPLATE_SECTIONS) as Template[]) {
      const b = build(t, (d) => { d.minutes = null; });
      const hs = headings(b);
      for (const label of [L.summary, L.objectives, L.keyPoints, L.statements, L.decisions, L.agreements, L.actions, L.unresolved, L.followUps, L.recommendations]) {
        expect(hs).not.toContain(label);
      }
      expect(b.some((x) => x.t === 'table')).toBe(false);
      expect(allText(b)).not.toContain(L.recommendationsNote);
      expect(b[b.length - 1].t).toBe('footnote');
    }
    expect(headings(build('minutes', (d) => { d.minutes = null; }))).toEqual([L.notes]);
    expect(build('khmer', (d) => { d.minutes = null; }).filter((x) => x.t === 'line')).toHaveLength(12);
  });

  it('an empty list prints the heading and the notStated label', () => {
    const b = build('minutes');
    expect(after(b, L.agreements)).toEqual({ t: 'note', text: L.notStated });
    const all = build('minutes', (d) => {
      const m = d.minutes!;
      m.summary = ' ';
      m.objectives = []; m.keyPoints = ['', '  ']; m.statements = []; m.decisions = []; m.agreements = [];
      m.actions = []; m.unresolved = []; m.followUps = []; m.recommendations = [];
    });
    for (const label of [L.summary, L.objectives, L.keyPoints, L.statements, L.decisions, L.agreements, L.actions, L.unresolved, L.followUps]) {
      expect(after(all, label), label).toEqual({ t: 'note', text: L.notStated });
    }
    expect(all.some((x) => x.t === 'bullets' || x.t === 'table')).toBe(false);
  });

  it('action items: a table; empty owner or deadline prints notStated, never a name', () => {
    const b = build('actions');
    expect(after(b, L.actions)).toEqual({
      t: 'table',
      head: [L.task, L.owner, L.deadline],
      rows: [
        ['រៀបចំបញ្ជីឈ្មោះសិក្ខាកាម', 'លោកស្រី ខ', L.notStated],
        ['ផ្ញើកម្មវិធីបណ្តោះអាសន្ន', 'M. C', 'សប្តាហ៍ក្រោយ'],
        ['រៀបចំការប៉ាន់ស្មានថវិកា', L.notStated, 'មុនដំណាច់ខែ'],
        ['បកប្រែឯកសារមេរៀនជាភាសាខ្មែរ', L.notStated, L.notStated],
      ],
    });
    // with no owner anywhere, no participant's name may appear in the table
    const none = build('actions', (d) => { d.minutes!.actions.forEach((a) => { a.owner = ''; a.deadline = ''; }); });
    const table = after(none, L.actions) as { rows: string[][] };
    for (const r of table.rows) expect(r.slice(1)).toEqual([L.notStated, L.notStated]);
    for (const name of sampleDoc().participants) expect(JSON.stringify(table)).not.toContain(name);
  });

  it('recommendations always follow the note that they are suggestions', () => {
    const b = build('minutes');
    const i = b.findIndex((x) => x.t === 'h' && x.text === L.recommendations);
    expect(b[i + 1]).toEqual({ t: 'note', text: L.recommendationsNote });
    expect(b[i + 2]).toMatchObject({ t: 'bullets', items: sampleDoc().minutes!.recommendations });
    const empty = build('minutes', (d) => { d.minutes!.recommendations = []; });
    const j = empty.findIndex((x) => x.t === 'h' && x.text === L.recommendations);
    expect(empty[j + 1]).toEqual({ t: 'note', text: L.recommendationsNote });
    expect(empty[j + 2]).toEqual({ t: 'note', text: L.notStated });
    // recommendations never leak into the decisions
    const decisions = after(b, L.decisions) as { items: string[] };
    for (const r of sampleDoc().minutes!.recommendations) expect(decisions.items).not.toContain(r);
  });

  it('header: printed only when the user typed one', () => {
    expect(build('minutes').some((x) => x.t === 'header')).toBe(false);
    expect(build('minutes', undefined, { header: '   \n ' }).some((x) => x.t === 'header')).toBe(false);
    const b = build('minutes', undefined, { header: ' អង្គភាពឧទាហរណ៍\nការិយាល័យ ក ' });
    expect(b[0]).toEqual({ t: 'header', text: 'អង្គភាពឧទាហរណ៍\nការិយាល័យ ក' });
    expect(b[1].t).toBe('title');
  });

  it('confidential badge only for confidential documents', () => {
    expect(build('minutes').some((x) => x.t === 'badge')).toBe(false);
    const b = build('minutes', (d) => { d.confidential = true; });
    expect(b[1]).toEqual({ t: 'badge', text: L.confidential });
  });

  it('no notes → no notes section; no title → the template name', () => {
    expect(headings(build('minutes', (d) => { d.notes = ''; }))).not.toContain(L.notes);
    expect(build('minutes', (d) => { d.title = ' '; })[0]).toEqual({ t: 'title', text: L.templateNames.minutes });
  });

  it('every printed word comes from the document or the labels', () => {
    const doc = sampleDoc();
    const source = JSON.stringify(doc) + JSON.stringify(L);
    for (const b of buildBlocks(doc, opts('minutes'), env)) {
      const texts = b.t === 'meta' ? b.rows.map((r) => r[1]) : b.t === 'bullets' ? b.items : b.t === 'table' ? b.rows.flat() : 'text' in b ? [b.text] : [];
      for (const text of texts) {
        if (b.t === 'meta') continue; // dates, times and the participant list are formatted
        expect(source, text).toContain(JSON.stringify(text).slice(1, -1));
      }
    }
  });

  it('works with English labels too', () => {
    const b = buildBlocks(sampleDoc(), { template: 'actions', labels: LABELS_EN }, env);
    expect(headings(b)).toEqual(['Action items', 'Follow-up']);
    expect((after(b, 'Action items') as { rows: string[][] }).rows[3]).toEqual(['បកប្រែឯកសារមេរៀនជាភាសាខ្មែរ', 'Not stated', 'Not stated']);
  });
});
