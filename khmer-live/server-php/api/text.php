<?php
/**
 * POST {text (≤ 5000 characters), srcLang ("auto" or a code), tgtLang, register "formal"|"everyday",
 *       explain (bool), spend, confidential, glossary}
 *   -> JSON {translation, srcLang, provider, explanation?}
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

$text = trim(is_string($b['text'] ?? null) ? $b['text'] : '');
if ($text === '' || !mb_check_encoding($text, 'UTF-8') || mb_strlen($text) > 5000) kl_fail(400, 'bad_request', 'text');
$src = ($b['srcLang'] ?? 'auto') === 'auto' ? 'auto' : kl_tools_lang($b['srcLang'] ?? '');
if ($src === 'und') $src = 'auto';
$tgt = kl_tools_lang($b['tgtLang'] ?? 'km');
if ($tgt === 'und') $tgt = 'km';
$register = ($b['register'] ?? '') === 'formal' ? 'formal' : 'everyday';
$explain = !empty($b['explain']);
$glossary = kl_tools_glossary_text($cfg, $b['glossary'] ?? '');

$why = null;
$providers = kl_candidates($cfg, 'llm', $ctx['mode'], $ctx['confidential'], $why);
if (!$providers) kl_refuse($why);
@set_time_limit(90);

$system = kl_text_system($register, $tgt, $explain, $glossary);
$user = kl_text_user($text, $src);
$messages = [['role' => 'system', 'content' => $system], ['role' => 'user', 'content' => $user]];
$last = '';
foreach (array_slice($providers, 0, 4) as $p) {
    $r = kl_tools_chat($cfg, $p, $messages, 45, (int) ceil((strlen($system) + strlen($user)) / 3));
    $out = $r['status'] === 200 ? kl_text_clean($r['answer'], $explain, $src) : null;
    if ($out !== null) {
        kl_store('router', function (array &$d) { kl_day_state($d); $d['days'][gmdate('Y-m-d')]['llmRequests']++; });
        kl_json($out + ['provider' => $p['name']]);
    }
    $last = $p['name'] . ': HTTP ' . $r['status'];
    error_log('[khmer-live] text provider failed: ' . $last);
}
kl_fail(502, 'translate_failed', $last);
