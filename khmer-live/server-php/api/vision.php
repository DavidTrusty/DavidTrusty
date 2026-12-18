<?php
/**
 * POST {image: "data:image/jpeg|png|webp;base64,…" (≤ 4 MB decoded), task: "read"|"translate",
 *       tgtLang (default "km"), register, spend, confidential, glossary}
 *   -> {blocks: [{text, lang}], translation, srcLang, uncertain, provider}
 *
 * Camera / photo / screenshot translation. Only translation providers the owner marked
 * 'vision' => true in config.php are used (a model that cannot see images would invent text).
 * Selection still goes through the router (kl_candidates), so FREE never uses a paid provider and a
 * confidential request only goes to providers marked 'confidential_ok'.
 *
 * The image is sent in the OpenAI-compatible multimodal format (a content part
 * {"type":"image_url","image_url":{"url": <data URL>}}). The prompt is built here and the answer is
 * reduced to the fixed shape above; raw model text never reaches the phone.
 *
 * Privacy: the image is held in memory for this request only. It is never written to disk and never
 * logged (error_log receives only the provider name and HTTP status).
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_tools_prompt.php';
[$cfg] = kl_begin('POST');
const KL_VISION_MAX = 4 * 1024 * 1024;
$b = kl_body(6 * 1024 * 1024); // base64 of 4 MB is 5.6 MB, plus the other fields
$ctx = kl_ctx($cfg, ['mode' => $b['spend'] ?? null, 'confidential' => $b['confidential'] ?? false]);

// ---- validate the image (the app downscales, but the server checks again) ----
$url = is_string($b['image'] ?? null) ? $b['image'] : '';
if (!preg_match('#^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$#', $url, $m)) kl_fail(400, 'bad_image', 'JPEG, PNG or WebP data URL expected');
$bin = base64_decode($m[2], true);
if ($bin === false || strlen($bin) < 64) kl_fail(400, 'bad_image', 'image');
if (strlen($bin) > KL_VISION_MAX) kl_fail(413, 'image_too_large', 'at most 4 MB');
$magic = ['jpeg' => str_starts_with($bin, "\xFF\xD8\xFF"), 'png' => str_starts_with($bin, "\x89PNG\r\n\x1A\n"), 'webp' => substr($bin, 0, 4) === 'RIFF' && substr($bin, 8, 4) === 'WEBP'];
if (!$magic[$m[1]]) kl_fail(400, 'bad_image', 'content does not match the declared type');
$dataUrl = 'data:image/' . $m[1] . ';base64,' . base64_encode($bin);
unset($bin, $url, $m, $b['image']);

$task = ($b['task'] ?? '') === 'read' ? 'read' : 'translate';
$tgt = kl_tools_lang($b['tgtLang'] ?? 'km');
if ($tgt === 'und') $tgt = 'km';
$register = kl_register($b['register'] ?? '');
$glossary = kl_tools_glossary_text($cfg, $b['glossary'] ?? '');

// ---- providers: only those configured as vision-capable, chosen by the router ----
// array_filter keeps the original keys, so unnamed providers keep the same router id ("llm<n>").
$vcfg = $cfg;
$vcfg['llm'] = array_filter($cfg['llm'], fn($p) => is_array($p) && !empty($p['vision']));
if (!kl_providers($vcfg, 'llm')) kl_fail(503, 'no_vision_provider', "No translation provider is configured with 'vision' => true");
$why = null;
$providers = kl_candidates($vcfg, 'llm', $ctx['mode'], $ctx['confidential'], $why);
if (!$providers) kl_refuse($why);

@set_time_limit(150);
$system = kl_vision_system($task, $tgt, $register, $glossary);
$messages = [
    ['role' => 'system', 'content' => $system],
    ['role' => 'user', 'content' => [
        ['type' => 'text', 'text' => kl_vision_user($task, $tgt)],
        ['type' => 'image_url', 'image_url' => ['url' => $dataUrl]],
    ]],
];
// estimate when the provider reports no usage: prompt text plus a flat 1500 tokens for the image
$estimateIn = (int) ceil(strlen($system) / 3) + 1500;
$last = '';
foreach (array_slice($providers, 0, 3) as $p) {
    $r = kl_tools_chat($cfg, $p, $messages, 60, $estimateIn);
    $out = $r['status'] === 200 ? kl_vision_clean($r['answer'], $task) : null;
    if ($out !== null) {
        kl_store('router', function (array &$d) { kl_day_state($d); $d['days'][gmdate('Y-m-d')]['llmRequests']++; });
        kl_json($out + ['provider' => $p['name']]);
    }
    $last = $p['name'] . ': HTTP ' . $r['status'];
    error_log('[khmer-live] vision provider failed: ' . $last); // never the image or the answer
}
kl_fail(502, 'vision_failed', $last, ['cause' => 'provider_error']);
