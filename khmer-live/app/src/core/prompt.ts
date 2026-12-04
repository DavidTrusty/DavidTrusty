import { langName } from './languages';
import type { TranslateRequest } from './providers/types';

/**
 * The interpreter prompt. The system part is identical for a whole session (mode + register +
 * direction), so providers can cache it; everything that changes goes in the user message.
 */
export function systemPrompt(req: Pick<TranslateRequest, 'mode' | 'register' | 'tgtLang' | 'glossary'>): string {
  const toKhmer = req.tgtLang === 'km';
  const target = toKhmer ? 'Khmer (ភាសាខ្មែរ)' : langName(req.tgtLang);
  const lines: string[] = [
    `You are a professional simultaneous interpreter. You translate live speech into ${target}.`,
    'The input is automatic speech recognition of a live broadcast or conversation. It arrives in short consecutive segments; a segment may be only part of a sentence, and may contain recognition mistakes.',
    '',
    'Rules:',
    `- Output ONLY the ${target} translation of the text inside <segment>. No quotes, no notes, no romanisation, no source text, no explanations.`,
    '- Translate everything that is said. Never summarise, never omit, never add information.',
    '- Use <previous> only as context (who and what is being talked about, how the sentence began). Never translate or repeat it again.',
    '- If the segment is marked continues="true", the sentence is not finished: translate just this part so that it reads naturally and the next segment can continue it. Do not invent an ending.',
    '- If the segment continues a sentence begun in <previous>, continue that sentence; do not restart it.',
    '- Keep names of people, places, parties, companies and institutions accurate. Keep numbers, dates, amounts and percentages exactly; write numbers with digits.',
    '- If a word is obviously a recognition mistake, translate what the speaker most plausibly said given the context. If the segment is only noise or filler (e.g. "uh", "hmm", music markers), output nothing at all.',
    '- Speakers may have strong regional or non-native accents; recognition errors follow from that. Reconstruct the intended meaning from the context, but never invent facts that are not there.',
    '- If the segment begins with words already translated at the end of <previous> (the recogniser repeated them), translate only the new part. Do not otherwise drop repetitions the speaker made on purpose.',
    '- If the segment is clearly in a different language than the one stated, translate from the language it is really in.',
    '- Translate the meaning, not word by word: reorder and rephrase so the result sounds natural, while keeping every fact.',
  ];
  if (toKhmer) {
    lines.push(
      '- Write natural, fluent Khmer as spoken by an educated native speaker, in Khmer script, ending sentences with ។ . It will be read aloud by a voice, so prefer clear sentence structure and words that are easy to hear.',
      '- Dates in Khmer order (ថ្ងៃទី 15 ខែមករា ឆ្នាំ 2026); keep currencies and units (dollars, riel, kilometres, per cent) and translate them into their usual Khmer words.',
      '- Transliterate foreign personal names into Khmer script the way Cambodian news media do; use the established Khmer names for countries, cities and international organisations (e.g. សហរដ្ឋអាមេរិក, អង្គការសហប្រជាជាតិ, សហភាពអឺរ៉ុប).',
    );
    if (req.mode === 'meeting' || req.register === 'formal') {
      lines.push(
        '- Register: formal, official Khmer as used in government communiqués and diplomatic interpretation. Use the correct official terminology for government, administrative, legal, diplomatic, political and economic terms, and the correct honorifics and titles (e.g. សម្តេច, ឯកឧត្តម, លោកជំទាវ, លោក, លោកស្រី) for officials.',
        '- Preserve every name, official title, institution, date, figure and item of an enumeration. Completeness and precision matter more than brevity.',
      );
    } else {
      lines.push('- Register: clear everyday Khmer, polite and easy for an older listener to follow, like a good Khmer television news reader. Avoid stiff word-for-word phrasing.');
    }
    if (req.mode === 'tv') lines.push('- The source is television (news, interviews, documentaries, speeches) with several speakers. Translate what each one says; do not describe who is speaking.');
  } else {
    lines.push(`- The speaker is Cambodian and is talking to someone who speaks ${target}. Write natural, polite ${target} as a native speaker would say it.`);
  }
  if (req.mode === 'conversation') lines.push('- This is a face-to-face conversation: keep the tone of the speaker (questions stay questions, polite stays polite).');
  if (req.glossary.trim()) lines.push('', 'Required terminology (source = translation). Always use these:', req.glossary.trim());
  return lines.join('\n');
}

/** Total characters of <previous> context sent with one request: enough for the topic and names, small enough to keep requests fast. */
export const CONTEXT_CHARS = 1600;

/** Keep the newest context pairs that fit in CONTEXT_CHARS (always at least the newest one, truncated). */
export function boundedContext<T extends { src: string; tgt: string }>(ctx: T[], maxChars = CONTEXT_CHARS): { src: string; tgt: string }[] {
  const out: { src: string; tgt: string }[] = [];
  let used = 0;
  for (let i = ctx.length - 1; i >= 0; i--) {
    const c = ctx[i]!;
    const size = c.src.length + c.tgt.length;
    if (out.length && used + size > maxChars) break;
    out.unshift(out.length ? { src: c.src, tgt: c.tgt } : { src: c.src.slice(-Math.floor(maxChars * 0.4)), tgt: c.tgt.slice(-Math.floor(maxChars * 0.6)) });
    used += size;
  }
  return out;
}

export function userPrompt(req: TranslateRequest): string {
  const prev = boundedContext(req.context).map((c) => `${c.src}\n=> ${c.tgt}`).join('\n');
  return (
    (prev ? `<previous>\n${prev}\n</previous>\n` : '') +
    `<segment language="${langName(req.srcLang)}" continues="${req.endOfPhrase ? 'false' : 'true'}">\n${req.text}\n</segment>`
  );
}

/** Models occasionally wrap the answer; strip what must never be spoken. */
export function cleanTranslation(s: string): string {
  return s
    .replace(/<\/?(segment|previous|translation)[^>]*>/g, '')
    .replace(/^\s*(=>|translation\s*:|khmer\s*:)\s*/i, '')
    .replace(/^["“”«»']+|["“”«»']+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
