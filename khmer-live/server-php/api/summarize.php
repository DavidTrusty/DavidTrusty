<?php
/**
 * POST {stage: "notes"|"merge", text, meta{title,date,location,participants,part}, spend, confidential, glossary}
 *   -> {minutes: {...}, provider}
 *
 * Writes meeting minutes from a transcript. Long meetings are sent by the app in parts
 * ("notes" for each part, then "merge"). The prompt is built here; the answer is reduced to the
 * fixed minutes shape before it is returned. Uses the same provider router as translation, so the
 * spending mode and the confidential rule apply: a confidential meeting only goes to providers the
 * owner approved, and is refused when there are none.
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_minutes.php';
[$cfg] = kl_begin('POST');
$b = kl_body(64 * 1024);
$ctx = kl_ctx($cfg, ['mode' => $b['spend'] ?? null, 'confidential' => $b['confidential'] ?? false]);
$stage = ($b['stage'] ?? '') === 'merge' ? 'merge' : 'notes';
$text = trim((string) ($b['text'] ?? ''));
if ($text === '' || mb_strlen($text) > 24000) kl_fail(400, 'bad_request', 'text');
$meta = is_array($b['meta'] ?? null) ? $b['meta'] : [];
$glossary = implode("\n", array_filter([trim((string) $cfg['glossary']), trim(mb_substr((string) ($b['glossary'] ?? ''), 0, 2000))], fn($g) => $g !== ''));

$why = null;
$providers = kl_candidates($cfg, 'llm', $ctx['mode'], $ctx['confidential'], $why);
if (!$providers) kl_refuse($why);
@set_time_limit(120);

$system = kl_minutes_system($stage, $glossary);
$user = kl_minutes_user($stage, $meta, $text);
$last = '';
foreach (array_slice($providers, 0, 4) as $p) {
    $r = kl_post(rtrim($p['base_url'], '/') . '/chat/completions',
        ['Content-Type: application/json', 'Authorization: Bearer ' . ($p['api_key'] ?? '')],
        json_encode(['model' => $p['model'], 'messages' => [['role' => 'system', 'content' => $system], ['role' => 'user', 'content' => $user]]]
            + (isset($p['extra']) && is_array($p['extra']) ? $p['extra'] : []), JSON_UNESCAPED_UNICODE),
        90);
    $j = json_decode($r['body'], true);
    $answer = is_array($j) ? (string) ($j['choices'][0]['message']['content'] ?? '') : '';
    $minutes = $r['status'] === 200 ? kl_minutes_clean(kl_json_from_text($answer)) : null;
    $in = (int) ($j['usage']['prompt_tokens'] ?? ceil((strlen($system) + strlen($user)) / 3));
    $out = (int) ($j['usage']['completion_tokens'] ?? ceil(strlen($answer) / 2));
    $usd = ($in * (float) ($p['price_in'] ?? 0) + $out * (float) ($p['price_out'] ?? 0)) / 1e6;
    // an answer that is not usable minutes counts as a failed call for the router's bookkeeping only
    // when the provider itself failed; a 200 with unusable text is recorded as a success (it was billed)
    kl_record($cfg, $p, $r['status'] === 200 ? 200 : ($r['status'] ?: 599), $r['headers'], $r['ms'], $r['status'] === 200 ? ['tokens' => $in + $out, 'usd' => $usd] : [], $r['body'] ?? '');
    if ($minutes) kl_json(['minutes' => $minutes, 'provider' => $p['name']]);
    $last = $p['name'] . ': HTTP ' . $r['status'] . ' ' . $r['error'];
    error_log('[khmer-live] summarize provider failed: ' . $last);
}
kl_fail(502, 'summarize_failed', $last, ['cause' => 'provider_error']);
