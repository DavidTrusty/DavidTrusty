<?php
/**
 * POST {text (≤ 5000 characters), srcLang ("auto" or a code), tgtLang, register "everyday"(Natural)|"formal"|"casual"|"literal",
 *       explain (bool), alternatives (bool), romanize (bool), spend, confidential, glossary}
 *   -> JSON {translation, srcLang, provider, explanation?, alternatives?: [{text, meaning}], romanization?}
 *
 * 3.8: {segments: [string, …] (1–60, ≤ 5000 characters in all), srcLang, tgtLang, register, glossary, spend,
 *       confidential} -> {segments: [same number, same order], srcLang, provider}: the texts the phone's own
 *       recogniser read in one camera frame, translated in ONE request (the phone caches every answer).
 *
 * 3.7: alternatives (other translations / other meanings) are produced only for a short one-line phrase and a
 * romanisation only for targets with an established system (KL_TOOLS_ROMAN), both in the SAME request: no
 * extra call to the provider.
 *
 * Translation of WRITTEN text (pasted or typed), not live speech. Plain JSON, not streamed: the
 * answer carries the detected source language and, when asked, a short Khmer explanation of
 * difficult terms, so it is returned in one piece. "explanation" is present only when explain was
 * true (empty string = the model found nothing to explain).
 *
 * The prompt is built here (_tools_prompt.php); the router chooses the provider, so the spending
 * mode and the confidential rule apply exactly as for live translation.
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_tools_prompt.php';
[$cfg] = kl_begin('POST');
$b = kl_body(64 * 1024);
$ctx = kl_ctx($cfg, ['mode' => $b['spend'] ?? null, 'confidential' => $b['confidential'] ?? false]);

// ---- 3.8: segments read by the phone's on-device OCR ----
if (isset($b['segments'])) {
    $segs = $b['segments'];
    if (!is_array($segs) || !array_is_list($segs) || count($segs) < 1 || count($segs) > KL_SEGMENTS_MAX) kl_fail(400, 'bad_request', 'segments');
    $total = 0;
    foreach ($segs as $x) {
        if (!is_string($x) || trim($x) === '' || !mb_check_encoding($x, 'UTF-8') || mb_strlen($x) > 1000) kl_fail(400, 'bad_request', 'segments');
        $total += mb_strlen($x);
    }
    if ($total > 5000) kl_fail(400, 'bad_request', 'segments');
    $src = ($b['srcLang'] ?? 'auto') === 'auto' ? 'auto' : kl_tools_lang($b['srcLang'] ?? '');
    if ($src === 'und') $src = 'auto';
    $tgt = kl_tools_lang($b['tgtLang'] ?? 'km');
    if ($tgt === 'und') $tgt = 'km';
    $register = kl_register($b['register'] ?? '');
    $glossary = kl_tools_glossary_text($cfg, $b['glossary'] ?? '');
    $why = null;
    $providers = kl_candidates($cfg, 'llm', $ctx['mode'], $ctx['confidential'], $why);
    if (!$providers) kl_refuse($why);
    @set_time_limit(90);
    $system = kl_segments_system($register, $tgt, $glossary);
    $user = kl_segments_user($segs);
    $messages = [['role' => 'system', 'content' => $system], ['role' => 'user', 'content' => $user]];
    $last = '';
    foreach (array_slice($providers, 0, 4) as $p) {
        $r = kl_tools_chat($cfg, $p, $messages, 45, (int) ceil((strlen($system) + strlen($user)) / 3));
        $out = $r['status'] === 200 ? kl_segments_clean($r['answer'], count($segs), $src) : null;
        if ($out !== null) {
            kl_store('router', function (array &$d) { kl_day_state($d); $d['days'][gmdate('Y-m-d')]['llmRequests']++; });
            kl_json($out + ['provider' => $p['name']]);
        }
        $last = $p['name'] . ': HTTP ' . $r['status'];
        error_log('[khmer-live] segments provider failed: ' . $last);
    }
    kl_fail(502, 'translate_failed', $last, ['cause' => 'provider_error']);
}

$text = trim(is_string($b['text'] ?? null) ? $b['text'] : '');
if ($text === '' || !mb_check_encoding($text, 'UTF-8') || mb_strlen($text) > 5000) kl_fail(400, 'bad_request', 'text');
$src = ($b['srcLang'] ?? 'auto') === 'auto' ? 'auto' : kl_tools_lang($b['srcLang'] ?? '');
if ($src === 'und') $src = 'auto';
$tgt = kl_tools_lang($b['tgtLang'] ?? 'km');
if ($tgt === 'und') $tgt = 'km';
$register = kl_register($b['register'] ?? '');
$explain = !empty($b['explain']);
$alts = !empty($b['alternatives']) && mb_strlen($text) <= KL_TEXT_ALT_MAX && !str_contains($text, "\n");
$roman = !empty($b['romanize']) && isset(KL_TOOLS_ROMAN[$tgt]);
$glossary = kl_tools_glossary_text($cfg, $b['glossary'] ?? '');

$why = null;
$providers = kl_candidates($cfg, 'llm', $ctx['mode'], $ctx['confidential'], $why);
if (!$providers) kl_refuse($why);
@set_time_limit(90);

$system = kl_text_system($register, $tgt, $explain, $glossary, $alts, $roman);
$user = kl_text_user($text, $src);
$messages = [['role' => 'system', 'content' => $system], ['role' => 'user', 'content' => $user]];
$last = '';
foreach (array_slice($providers, 0, 4) as $p) {
    $r = kl_tools_chat($cfg, $p, $messages, 45, (int) ceil((strlen($system) + strlen($user)) / 3));
    $out = $r['status'] === 200 ? kl_text_clean($r['answer'], $explain, $src, $alts, $roman) : null;
    if ($out !== null) {
        kl_store('router', function (array &$d) { kl_day_state($d); $d['days'][gmdate('Y-m-d')]['llmRequests']++; });
        kl_json($out + ['provider' => $p['name']]);
    }
    $last = $p['name'] . ': HTTP ' . $r['status'];
    error_log('[khmer-live] text provider failed: ' . $last);
}
kl_fail(502, 'translate_failed', $last, ['cause' => 'provider_error']);
