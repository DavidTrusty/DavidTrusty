<?php
/**
 * POST {messages: [{role: "user"|"assistant", content}], snippets: [{id: "S1", docTitle, date, text}],
 *       mode: "language"|"general"|"memory", task, spend, confidential, glossary, lang: "km"|"en"}
 *   -> {answer, paragraphs: [{text, kind, citations}], citations: ["S1", …], kind, notFound, provider}
 *
 * Since 3.1 this is the AI LANGUAGE assistant (mode "language", the default): explaining foreign
 * words and translated sentences, better Khmer wording, formal terminology, pronunciation,
 * alternative translations, formal vs conversational register. It is not a general assistant.
 * The 3.0 modes "general" and "memory" (questions about saved meetings) are archived: refused with
 * 403 feature_disabled unless config.php sets 'legacy_assistant' => true.
 *
 * The AI assistant. The system prompt is built here (_assistant_prompt.php); the model's answer is
 * reduced to the fixed shape there (unknown citations and fields removed). In "memory" mode the
 * model may answer only from the snippets the phone found in its own encrypted library; with no
 * snippets the answer is "not found" and no provider is asked.
 *
 * Same router as everywhere: FREE never selects a paid provider, a confidential request (any snippet
 * from a confidential document) goes only to approved providers and is refused — with nothing sent
 * — when there are none. Nothing is stored or logged except the router's counters.
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_minutes.php'; // kl_json_from_text
require __DIR__ . '/_assistant_prompt.php';
[$cfg] = kl_begin('POST');
$b = kl_body(96 * 1024);
$ctx = kl_ctx($cfg, ['mode' => $b['spend'] ?? null, 'confidential' => $b['confidential'] ?? false]);
$mode = in_array($b['mode'] ?? 'language', ['language', 'general', 'memory'], true) ? ($b['mode'] ?? 'language') : 'language';
if ($mode !== 'language' && empty($cfg['legacy_assistant'])) kl_fail(403, 'feature_disabled', 'assistant mode');
$task = kl_assistant_task($b['task'] ?? null);
$lang = ($b['lang'] ?? '') === 'en' ? 'en' : 'km';
$messages = kl_assistant_messages($b['messages'] ?? null);
if ($messages === null) kl_fail(400, 'bad_request', 'messages');
$snippets = kl_assistant_snippets($b['snippets'] ?? null);
if ($snippets === null) kl_fail(400, 'bad_request', 'snippets');
if ($mode !== 'memory') $snippets = [];
$glossary = implode("\n", array_filter([trim((string) $cfg['glossary']), trim(mb_substr((string) ($b['glossary'] ?? ''), 0, 2000))], fn($g) => $g !== ''));

// a memory question with nothing found on the phone: the honest answer needs no model
if ($mode === 'memory' && !$snippets) {
    $nf = kl_assistant_not_found($lang);
    kl_json(['answer' => $nf, 'paragraphs' => [['text' => $nf, 'kind' => 'document', 'citations' => []]], 'citations' => [], 'kind' => 'document', 'notFound' => true, 'provider' => '']);
}

$why = null;
$providers = kl_candidates($cfg, 'llm', $ctx['mode'], $ctx['confidential'], $why);
if (!$providers) kl_refuse($why);
@set_time_limit(120);

$system = $mode === 'language' ? kl_language_system($task, $lang, $glossary) : kl_assistant_system($mode, $lang, $glossary, $snippets);
$chat = array_merge([['role' => 'system', 'content' => $system]], $messages);
$size = strlen($system) + array_sum(array_map(fn($m) => strlen($m['content']), $messages));
$last = '';
foreach (array_slice($providers, 0, 4) as $p) {
    $r = kl_post(rtrim($p['base_url'], '/') . '/chat/completions',
        ['Content-Type: application/json', 'Authorization: Bearer ' . ($p['api_key'] ?? '')],
        json_encode(['model' => $p['model'], 'messages' => $chat] + (isset($p['extra']) && is_array($p['extra']) ? $p['extra'] : []), JSON_UNESCAPED_UNICODE),
        90);
    $j = json_decode($r['body'], true);
    $raw = is_array($j) ? (string) ($j['choices'][0]['message']['content'] ?? '') : '';
    $clean = $r['status'] === 200 ? kl_assistant_clean($raw, $snippets, $mode, $lang) : null;
    $in = (int) ($j['usage']['prompt_tokens'] ?? ceil($size / 3));
    $out = (int) ($j['usage']['completion_tokens'] ?? ceil(strlen($raw) / 2));
    $usd = ($in * (float) ($p['price_in'] ?? 0) + $out * (float) ($p['price_out'] ?? 0)) / 1e6;
    kl_record($cfg, $p, $r['status'] === 200 ? 200 : ($r['status'] ?: 599), $r['headers'], $r['ms'], $r['status'] === 200 ? ['tokens' => $in + $out, 'usd' => $usd] : [], $r['body'] ?? '');
    if ($clean) kl_json($clean + ['provider' => $p['name']]);
    $last = $p['name'] . ': HTTP ' . $r['status'] . ' ' . $r['error'];
    error_log('[khmer-live] assistant provider failed: ' . $last);
}
kl_fail(502, 'assistant_failed', $last, ['cause' => 'provider_error']);
