<?php
/**
 * Meeting minutes: prompts and strict clean-up of what the model returns.
 *
 * The model is asked for JSON in a fixed shape. Whatever comes back is reduced to that shape here:
 * unknown fields are dropped, everything is a plain string, lists are capped. The app never shows
 * raw model output as minutes.
 */
declare(strict_types=1);

const KL_MINUTES_LISTS = ['objectives', 'keyPoints', 'statements', 'decisions', 'agreements', 'unresolved', 'followUps', 'recommendations'];

function kl_minutes_system(string $stage, string $glossary): string {
    $lines = [
        'You are a professional minute-taker for official meetings in Cambodia. You write in formal, correct Khmer (ភាសាខ្មែរផ្លូវការ) as used in government and administrative documents.',
        $stage === 'merge'
            ? 'You are given several partial sets of notes, in order, taken from consecutive parts of ONE meeting. Combine them into one set of minutes for the whole meeting: merge duplicates, keep the order of events, keep every distinct decision, agreement and action item.'
            : 'You are given part of the transcript of a meeting (automatic speech recognition, translated into Khmer; it may contain recognition mistakes). Extract notes from THIS part only.',
        '',
        'Absolute rules:',
        '- Use ONLY what is written in the input. Never invent or guess a name, a statement, a decision, a responsible person, a date, a figure or a deadline.',
        '- If something was not stated, leave it out: use an empty string "" or an empty list []. An empty field is correct; a guessed one is a serious error.',
        '- A decision or an agreement is only what the participants actually decided or agreed. A proposal, an opinion or a question is not a decision.',
        '- An action item needs a task that someone was asked or offered to do. "owner" is the responsible person or body ONLY if it was said; "deadline" ONLY if a date or time limit was said. Otherwise "".',
        '- Keep names, official titles, institutions, dates, amounts and legal terms exactly as they appear. Write numbers with digits.',
        '- If a passage is unclear or looks like a recognition mistake, do not interpret it; if it matters, mention it under "unresolved" as unclear (មិនច្បាស់).',
        '- "recommendations" are YOUR suggestions for follow-up. They must be clearly useful, few (at most 3), and must not repeat or contradict the decisions. If you have none, use [].',
        '- Write everything in Khmer except names and terms that were given in another language.',
        '',
        'Answer with ONE JSON object and nothing else (no explanations, no code fences), exactly these keys:',
        '{"summary": "a short executive summary, 2-5 sentences", "objectives": ["stated purpose of the meeting"], "keyPoints": ["main points discussed"], "statements": ["important statements, with who said them only if the transcript says who"], "decisions": ["decisions actually taken"], "agreements": ["agreements reached"], "actions": [{"task": "", "owner": "", "deadline": ""}], "unresolved": ["open or unclear issues"], "followUps": ["follow-up that was said to be needed"], "recommendations": ["your suggestions, kept separate from decisions"]}',
    ];
    if (trim($glossary) !== '') { $lines[] = ''; $lines[] = 'Required terminology (source = Khmer). Always use these:'; $lines[] = trim($glossary); }
    return implode("\n", $lines);
}

function kl_minutes_user(string $stage, array $meta, string $body): string {
    $head = [];
    foreach (['title' => 'Title', 'date' => 'Date', 'location' => 'Location', 'participants' => 'Participants (as entered by the user)', 'part' => 'Part'] as $k => $label) {
        $v = trim((string) ($meta[$k] ?? ''));
        if ($v !== '') $head[] = "{$label}: " . mb_substr($v, 0, 300);
    }
    $tag = $stage === 'merge' ? 'notes' : 'transcript';
    return ($head ? "<meeting>\n" . implode("\n", $head) . "\n</meeting>\n" : '') . "<{$tag}>\n{$body}\n</{$tag}>";
}

/** Reduce any decoded model answer to the minutes shape. Returns null when it is not usable. */
function kl_minutes_clean(mixed $j): ?array {
    if (!is_array($j)) return null;
    $str = fn($v, int $max) => is_string($v) || is_numeric($v) ? trim(mb_substr(preg_replace('/\s+/u', ' ', (string) $v), 0, $max)) : '';
    $out = ['summary' => $str($j['summary'] ?? '', 3000)];
    foreach (KL_MINUTES_LISTS as $k) {
        $list = [];
        foreach (is_array($j[$k] ?? null) ? $j[$k] : [] as $item) {
            $t = $str($item, 1200);
            if ($t !== '') $list[] = $t;
            if (count($list) >= 60) break;
        }
        $out[$k] = $list;
    }
    $out['actions'] = [];
    foreach (is_array($j['actions'] ?? null) ? $j['actions'] : [] as $a) {
        if (!is_array($a)) continue;
        $task = $str($a['task'] ?? '', 1200);
        if ($task === '') continue;
        $out['actions'][] = ['task' => $task, 'owner' => $str($a['owner'] ?? '', 200), 'deadline' => $str($a['deadline'] ?? '', 200)];
        if (count($out['actions']) >= 60) break;
    }
    $out['recommendations'] = array_slice($out['recommendations'], 0, 5);
    $empty = $out['summary'] === '' && !array_filter(array_map(fn($k) => count($out[$k]), array_merge(KL_MINUTES_LISTS, ['actions'])));
    return $empty ? null : $out;
}

/** Models sometimes wrap JSON in a code fence or add a sentence around it. */
function kl_json_from_text(string $text): mixed {
    $text = trim($text);
    $j = json_decode($text, true);
    if (is_array($j)) return $j;
    $a = strpos($text, '{'); $b = strrpos($text, '}');
    if ($a === false || $b === false || $b <= $a) return null;
    return json_decode(substr($text, $a, $b - $a + 1), true);
}
