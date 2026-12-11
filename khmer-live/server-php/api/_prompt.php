<?php
/**
 * The interpreter prompt. A line-for-line port of app/src/core/prompt.ts — a test
 * (tools/test-php.mjs) fails if the two ever produce different text.
 */
declare(strict_types=1);

const KL_LANG_NAMES = [
    'km' => 'Khmer', 'fr' => 'French', 'en' => 'English', 'zh' => 'Chinese', 'yue' => 'Cantonese', 'vi' => 'Vietnamese', 'th' => 'Thai',
    'ja' => 'Japanese', 'ko' => 'Korean', 'ru' => 'Russian', 'de' => 'German', 'es' => 'Spanish',
];

/** The register line for a target other than Khmer (identical in app/src/core/prompt.ts). */
const KL_REGISTER_OTHER = [
    'formal' => 'formal and polite, with correct official titles and terminology.',
    'casual' => 'relaxed and informal, as friends talk.',
    'literal' => 'close to the wording and order of the source as far as the grammar allows (this replaces the rule about rephrasing).',
];

function kl_lang_name(string $code): string { return KL_LANG_NAMES[$code] ?? $code; }

function kl_system_prompt(string $mode, string $register, string $tgtLang, string $glossary): string {
    $toKhmer = $tgtLang === 'km';
    $target = $toKhmer ? 'Khmer (ភាសាខ្មែរ)' : kl_lang_name($tgtLang);
    $lines = [
        "You are a professional simultaneous interpreter. You translate live speech into {$target}.",
        'The input is automatic speech recognition of a live broadcast or conversation. It arrives in short consecutive segments; a segment may be only part of a sentence, and may contain recognition mistakes.',
        '',
        'Rules:',
        "- Output ONLY the {$target} translation of the text inside <segment>. No quotes, no notes, no romanisation, no source text, no explanations.",
        '- Translate everything that is said. Never summarise, never omit, never add information.',
        '- Use <previous> only as context (who and what is being talked about, how the sentence began). Never translate or repeat it again.',
        '- If the segment is marked continues="true", the sentence is not finished: translate just this part so that it reads naturally and the next segment can continue it. Do not invent an ending.',
        '- If the segment continues a sentence begun in <previous>, continue that sentence; do not restart it.',
        '- Keep names of people, places, parties, companies and institutions accurate. Spell a name that already appears in <previous> exactly as it was translated there, every time. Keep numbers, dates, amounts and percentages exactly; write numbers with digits.',
        '- If a word is obviously a recognition mistake, translate what the speaker most plausibly said given the context. If the segment is only noise or filler (e.g. "uh", "hmm", music markers), output nothing at all.',
        '- Speakers may have strong regional or non-native accents; recognition errors follow from that. Reconstruct the intended meaning from the context, but never invent facts that are not there.',
        '- If the segment begins with words already translated at the end of <previous> (the recogniser repeated them), translate only the new part. Do not otherwise drop repetitions the speaker made on purpose.',
        '- If the segment is clearly in a different language than the one stated, translate from the language it is really in.',
        '- Translate the meaning, not word by word: reorder and rephrase so the result sounds natural, while keeping every fact.',
        '- Idioms, proverbs, slang, informal expressions and jokes: use the natural equivalent in the target language that carries the same meaning and effect. If there is none, say plainly what is meant. Never translate them word by word.',
        '- Keep the emotion and intent of the speaker (anger, irony, warmth, urgency, humour, hesitation) through word choice and sentence form; never soften, exaggerate or explain it.',
        '- Technical terms: use the established term of the field in the target language; if there is none, keep the original term.',
        '- Numbers, dates, times, currencies and measurements keep exactly the same values; never convert units or currencies.',
    ];
    if ($toKhmer) {
        $lines[] = '- Write natural, fluent Khmer as spoken by an educated native speaker, in Khmer script, ending sentences with ។ . It will be read aloud by a voice, so prefer clear sentence structure and words that are easy to hear.';
        $lines[] = '- Dates in Khmer order (ថ្ងៃទី 15 ខែមករា ឆ្នាំ 2026); keep currencies and units (dollars, riel, kilometres, per cent) and translate them into their usual Khmer words.';
        $lines[] = '- Transliterate foreign personal names into Khmer script the way Cambodian news media do; use the established Khmer names for countries, cities and international organisations (e.g. សហរដ្ឋអាមេរិក, អង្គការសហប្រជាជាតិ, សហភាពអឺរ៉ុប).';
        $lines[] = '- Film and series dialogue: short spoken lines stay short and natural, like good Khmer subtitles; render forms of address with the natural Khmer kinship or courtesy term (e.g. បង, អូន, លោក, លោកស្រី, ពូ, មីង, លោកតា), not a literal translation.';
        if ($mode === 'meeting' || $register === 'formal') {
            $lines[] = '- Register: formal, official Khmer as used in government communiqués and diplomatic interpretation. Use the correct official terminology for government, administrative, legal, diplomatic, political and economic terms, and the correct honorifics and titles (e.g. សម្តេច, ឯកឧត្តម, លោកជំទាវ, លោក, លោកស្រី) for officials.';
            $lines[] = '- Preserve every name, official title, institution, date, figure and item of an enumeration. Completeness and precision matter more than brevity.';
        } elseif ($register === 'casual') {
            $lines[] = '- Register: relaxed, informal spoken Khmer, as friends and family talk; keep slang and a casual tone, but never be vulgar unless the speaker is.';
        } elseif ($register === 'literal') {
            $lines[] = '- Register: a close, literal translation that follows the wording and order of the source as far as Khmer grammar allows (this replaces the rule about rephrasing); still correct Khmer, nothing added.';
        } else {
            $lines[] = '- Register: clear everyday Khmer, polite and easy for an older listener to follow, like a good Khmer television news reader. Avoid stiff word-for-word phrasing.';
            $lines[] = "- Follow the speaker's own level: casual speech stays casual and friendly, formal speech stays formal. Do not make films, shows or chats sound like official announcements.";
        }
        if ($mode === 'tv') $lines[] = '- The source is television (news, interviews, documentaries, speeches) with several speakers. Translate what each one says; do not describe who is speaking.';
    } else {
        $lines[] = "- The speaker is Cambodian and is talking to someone who speaks {$target}. Write natural, polite {$target} as a native speaker would say it.";
        if ($register !== 'everyday') $lines[] = '- Register: ' . (KL_REGISTER_OTHER[$register] ?? KL_REGISTER_OTHER['formal']);
    }
    if ($mode === 'conversation') $lines[] = '- This is a face-to-face conversation: keep the tone of the speaker (questions stay questions, polite stays polite).';
    if (trim($glossary) !== '') { $lines[] = ''; $lines[] = 'Required terminology (source = translation). Always use these:'; $lines[] = trim($glossary); }
    return implode("\n", $lines);
}

/** Same as boundedContext() in app/src/core/prompt.ts: newest pairs that fit in 1600 characters (at least the newest one, cut). */
function kl_bounded_context(array $ctx, int $max = 1600): array {
    $out = []; $used = 0;
    for ($i = count($ctx) - 1; $i >= 0; $i--) {
        $c = $ctx[$i];
        $size = mb_strlen($c['src']) + mb_strlen($c['tgt']);
        if ($out && $used + $size > $max) break;
        array_unshift($out, $out ? $c : ['src' => mb_substr($c['src'], -intdiv($max * 4, 10)), 'tgt' => mb_substr($c['tgt'], -intdiv($max * 6, 10))]);
        $used += $size;
    }
    return $out;
}

function kl_user_prompt(string $text, string $srcLang, bool $endOfPhrase, array $context): string {
    $prev = implode("\n", array_map(fn($c) => $c['src'] . "\n=> " . $c['tgt'], $context));
    return ($prev !== '' ? "<previous>\n{$prev}\n</previous>\n" : '')
        . '<segment language="' . kl_lang_name($srcLang) . '" continues="' . ($endOfPhrase ? 'false' : 'true') . "\">\n{$text}\n</segment>";
}
