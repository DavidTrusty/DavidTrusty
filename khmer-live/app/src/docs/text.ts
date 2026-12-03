/**
 * Blocks → clean plain text (UTF-8, "\n" line ends, no zero-width spaces): for .txt export,
 * copying and sharing. Same content and order as the Word and PDF documents.
 */
import type { Block } from './model';
import { stripBreaks } from './khmerBreak';

const one = (s: string) => stripBreaks(s).replace(/[ \t]*\r?\n[ \t]*/g, ' ').trim();

function blockText(b: Block): string {
  switch (b.t) {
    case 'header':
      return stripBreaks(b.text).split(/\r\n?|\n/).map((l) => l.trim()).filter(Boolean).join('\n');
    case 'title':
      return one(b.text);
    case 'badge':
      return `[${one(b.text)}]`;
    case 'meta':
      return b.rows.map(([k, v]) => `${one(k)}: ${one(v)}`).join('\n');
    case 'h':
      return `\n${one(b.text)}\n${'-'.repeat(24)}`;
    case 'note':
      return `(${one(b.text)})`;
    case 'p':
      return one(b.text);
    case 'bullets':
      return b.items.map((i) => `- ${one(i)}`).join('\n');
    case 'table':
      // one numbered entry per row: the first column, then "column name: value" lines
      return b.rows
        .map((r, n) => {
          const rest = b.head.slice(1).map((head, i) => `   ${one(head)}: ${one(r[i + 1] ?? '')}`);
          return [`${n + 1}. ${one(r[0] ?? '')}`, ...rest].join('\n');
        })
        .join('\n');
    case 'line': {
      const head = `[${one(b.time)}] ${b.speaker ? `${one(b.speaker)}: ` : ''}${one(b.text)}`;
      return b.sub ? `${head}\n        ${one(b.sub)}` : head;
    }
    case 'footnote':
      return `\n${'-'.repeat(24)}\n${one(b.text)}`;
  }
}

export function toPlainText(blocks: Block[]): string {
  const out: string[] = [];
  blocks.forEach((b, i) => {
    const prev = blocks[i - 1];
    // transcript lines follow each other closely; everything else gets a blank line between
    if (prev && !(prev.t === 'line' && b.t === 'line') && !(prev.t === 'h')) out.push('');
    out.push(blockText(b));
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
