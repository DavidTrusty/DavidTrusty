import type { Minutes, SavedDoc, TranscriptLine } from '../docs/model';
import type { SpendMode } from '../core/protocol';
import type { Api } from './phpProviders';

/**
 * Meeting minutes from a saved transcript, through api/summarize.php (the prompt and the clean-up
 * of the answer happen on the server). A long meeting is sent in parts: notes are taken from each
 * part, then the parts are combined. A confidential document is sent with the confidential flag,
 * so the server only uses approved providers and refuses when there are none.
 */
const PART_CHARS = 9000;
const MERGE_CHARS = 20000;

type Partial = Omit<Minutes, 'generatedAt' | 'provider'>;
interface Reply { minutes: Partial; provider: string }

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (at: number) => { const d = new Date(at); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** One transcript line as the server sees it: time, speaker if the user typed one, the Khmer text. */
export function lineText(l: TranscriptLine): string {
  const body = l.text || `(${l.src})`; // untranslated lines are passed as heard, in brackets
  return `[${clock(l.at)}]${l.speaker ? ` ${l.speaker}:` : ''} ${body}${l.uncertain ? ' (មិនច្បាស់)' : ''}`;
}

/** Cut the transcript into parts at line boundaries. */
export function parts(lines: TranscriptLine[], max = PART_CHARS): string[] {
  const out: string[] = [];
  let cur = '';
  for (const l of lines) {
    const t = lineText(l);
    if (cur && cur.length + t.length + 1 > max) { out.push(cur); cur = ''; }
    cur += (cur ? '\n' : '') + t.slice(0, max);
  }
  if (cur) out.push(cur);
  return out;
}

export async function generateMinutes(
  api: Api,
  doc: SavedDoc,
  opts: { spend: SpendMode; glossary: string; onProgress?: (done: number, total: number) => void },
): Promise<Minutes> {
  const chunks = parts(doc.lines.filter((l) => l.text || l.src));
  if (!chunks.length) throw new Error('empty');
  const total = chunks.length + (chunks.length > 1 ? 1 : 0);
  const base = { spend: opts.spend, confidential: doc.confidential, glossary: opts.glossary };
  const d = new Date(doc.startedAt);
  const meta = { title: doc.title, date: `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`, location: doc.location, participants: doc.participants.join(', ') };
  let done = 0, provider = '';
  let notes: Partial[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const r = await api.json<Reply>('summarize.php', 'POST', { ...base, stage: 'notes', text: chunks[i], meta: { ...meta, part: chunks.length > 1 ? `${i + 1}/${chunks.length}` : '' } });
    notes.push(r.minutes); provider = r.provider;
    opts.onProgress?.(++done, total);
  }
  // combine, in groups if the notes themselves are long
  while (notes.length > 1) {
    const groups: Partial[][] = [];
    let cur: Partial[] = [], size = 0;
    for (const n of notes) {
      const len = JSON.stringify(n).length;
      if (cur.length && size + len > MERGE_CHARS) { groups.push(cur); cur = []; size = 0; }
      cur.push(n); size += len;
    }
    if (cur.length) groups.push(cur);
    const next: Partial[] = [];
    for (const g of groups) {
      if (g.length === 1) { next.push(g[0]!); continue; }
      const r = await api.json<Reply>('summarize.php', 'POST', { ...base, stage: 'merge', text: g.map((n, i) => `--- ${i + 1} ---\n${JSON.stringify(n)}`).join('\n').slice(0, 24000), meta });
      next.push(r.minutes); provider = r.provider;
    }
    if (next.length >= notes.length) break; // cannot shrink further: keep the first set rather than loop
    notes = next;
  }
  opts.onProgress?.(total, total);
  return { ...notes[0]!, generatedAt: Date.now(), provider };
}

/** For the interface preview only: obviously sample minutes, labelled as such by the caller. */
export function exampleMinutes(): Minutes {
  return {
    summary: '(ឧទាហរណ៍) កិច្ចប្រជុំបានពិភាក្សាអំពីផែនការការងារ និងបានឯកភាពលើជំហានបន្ទាប់។',
    objectives: ['(ឧទាហរណ៍) ពិនិត្យវឌ្ឍនភាពការងារ'], keyPoints: ['(ឧទាហរណ៍) របាយការណ៍វឌ្ឍនភាពត្រូវបានបង្ហាញ'], statements: [],
    decisions: ['(ឧទាហរណ៍) បន្តអនុវត្តផែនការដដែល'], agreements: [], actions: [{ task: '(ឧទាហរណ៍) រៀបចំរបាយការណ៍បន្ទាប់', owner: '', deadline: '' }],
    unresolved: [], followUps: [], recommendations: [], generatedAt: Date.now(), provider: 'simulated',
  };
}
