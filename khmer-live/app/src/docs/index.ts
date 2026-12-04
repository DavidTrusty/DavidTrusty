/**
 * Meeting documents, generated on the device: SavedDoc → blocks → Word / PDF / HTML / plain text,
 * Word inside the owner's own template, briefings and multi-meeting reports. Nothing here talks
 * to a server. (`pdfAssets.ts` — the browser loader for the PDF fonts and shaper — is imported
 * directly by the app, not from here, because it `require`s font files.)
 */
import type { SavedDoc } from './model';
import { formatIsoDate } from './blocks';
import { stripBreaks } from './khmerBreak';

export * from './model';
export { buildBlocks, sectionsFor, formatDate, formatTime, formatIsoDate, textBlocks, assistantBody, splitAssistantBody, ASSISTANT_SEPARATOR } from './blocks';
export type { BuildEnv, DocSection } from './blocks';
export { KIND_LABELS_KM, KIND_LABELS_EN, kindLabelsFor } from './labels';
export type { KindLabels } from './labels';
export { buildBriefingBlocks, buildMultiMeetingBlocks, BRIEFING_LABELS_KM, BRIEFING_LABELS_EN } from './reports';
export type { BriefingLabels, MultiMeetingOptions, ReportOptions } from './reports';
export { toPdf, setPdfResourceLoader, PDF_MIME, PDF_PAGE } from './pdf';
export type { PdfMeta, PdfResources } from './pdf';
export { applyTemplate, TEMPLATE_PLACEHOLDER, TemplateError } from './template';
export { unzip, ZipError } from './unzip';
export type { UnzipEntry } from './unzip';
export { breakKhmer, stripBreaks, hasKhmer, ZWSP } from './khmerBreak';
export { zip, zipDeflated, crc32 } from './zip';
export type { ZipEntry } from './zip';
export { toDocx, DOCX_MIME, FONT_BODY, FONT_HEAD } from './docx';
export type { DocMeta } from './docx';
export { toHtml, KHMER_FONT_STACK } from './html';
export type { HtmlMeta } from './html';
export { toPlainText } from './text';

const MAX_NAME = 60;

/** Cut to at most `max` UTF-16 units without splitting a character cluster. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  try {
    const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: 'grapheme' }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
    if (typeof Seg === 'function') {
      let out = '';
      for (const g of new Seg('km', { granularity: 'grapheme' }).segment(text)) {
        if (out.length + g.segment.length > max) break;
        out += g.segment;
      }
      return out;
    }
  } catch { /* fall through */ }
  return Array.from(text).slice(0, max).join('');
}

/**
 * A safe file name: "<title>-<yyyy-mm-dd>.<ext>". Khmer (and any other) letters are kept; the
 * characters that Windows, Android or iOS refuse in a name (\ / : * ? " < > | and control
 * characters) are removed, spaces become "-". Falls back to "khmer-live" when no title is left.
 */
export function fileName(doc: Pick<SavedDoc, 'title' | 'startedAt'>, ext: string, tzOffsetMinutes?: number): string {
  let base = stripBreaks(doc.title ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F\\/:*?"<>|]/g, ' ')
    .replace(/[\u200E\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  base = cut(base, MAX_NAME).replace(/[-.]+$/g, '');
  const safeExt = ext.replace(/[^A-Za-z0-9]/g, '').toLowerCase() || 'txt';
  return `${base || 'khmer-live'}-${formatIsoDate(doc.startedAt, tzOffsetMinutes)}.${safeExt}`;
}
