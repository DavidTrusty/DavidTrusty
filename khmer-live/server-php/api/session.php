<?php
/**
 * GET ?mode=free|automatic|premium&confidential=0|1&kind=tv|meeting|conversation
 * Decides which engines this session may use — within the spending mode the owner allows and,
 * for confidential sessions, only with approved providers. Called when the user presses Start.
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_live.php';
[$cfg, $who] = kl_begin('GET');
kl_guard_minutes($cfg);
$ctx = kl_ctx($cfg, $_GET);
$mode = $ctx['mode']; $conf = $ctx['confidential'];
$sim = kl_simulated($cfg);
$kind = in_array($_GET['kind'] ?? '', ['tv', 'meeting', 'conversation'], true) ? $_GET['kind'] : 'tv';

// ---- recognition ----------------------------------------------------------------------------------
$whyW = null;
$whisper = kl_candidates($cfg, 'whisper', $mode, $conf, $whyW);
[$azStt, $azTts, $budget] = kl_store('router', fn(array &$d) => [kl_azure($cfg, $d, 'stt'), kl_azure($cfg, $d, 'tts'), kl_budget_block($cfg, $d)]);
$azureOk = fn(array $a) => $a['enabled'] && (!$conf || $a['confidential_ok']) && $a['left'] > 0
    && ($a['tier'] === 'free' || ($mode !== 'free' && $budget === null));
$stt = 'demo';
if (kl_has_stt($cfg)) {
    $az = $azureOk($azStt);
    // premium: live streaming first. Otherwise the free recording-based recogniser first — except in
    // a two-way conversation, where Khmer itself must be recognised: Whisper-type recognisers are
    // poor at Khmer speech, so Azure is used whenever this mode may use it (its free plan included).
    if (($mode === 'premium' || $kind === 'conversation') && $az) $stt = 'azure';
    elseif ($whisper) $stt = 'whisper';
    elseif ($az) $stt = 'azure';
    else {
        $anyApproved = !$conf || $azStt['confidential_ok'] && $azStt['enabled'] || array_filter(kl_providers($cfg, 'whisper'), fn($p) => $p['confidential_ok']);
        if (!$anyApproved) kl_refuse(['reason' => 'not_approved']);
        $reset = array_filter([$whyW['resetAt'] ?? 0, $azStt['enabled'] && $azStt['left'] <= 0 ? $azStt['resetAt'] : 0]);
        // 4.1.1: pass the real reason on. A service that is only busy (429) or failing for a moment (503) must not be
        // answered with "free allowance used up" (402): that stopped Live media during a short provider hiccup.
        if (in_array($whyW['reason'] ?? '', ['budget', 'busy', 'unavailable'], true)) kl_refuse($whyW);
        kl_refuse(['reason' => 'exhausted', 'resetAt' => $reset ? min($reset) : 0]);
    }
}

// ---- translation ----------------------------------------------------------------------------------
$whyL = null;
$translate = 'demo';
if (count(kl_providers($cfg, 'llm'))) {
    if (!kl_candidates($cfg, 'llm', $mode, $conf, $whyL)) kl_refuse($whyL);
    $translate = 'server';
}

// ---- voice: every engine the phone may use, best first. The phone drops what it cannot do. ---------
$tts = [];
if ($azureOk($azTts)) $tts[] = 'azure';
// 4.2: Gemini text-to-speech (free tier, public content only: Live media unless the owner allows more kinds)
$gtts = kl_gtts_status($cfg, $conf);
$gttsKinds = (array) (kl_gtts_cfg($cfg)['kinds'] ?? ['tv']);
if ($gtts['available'] && !in_array($kind, $gttsKinds, true)) $gtts = ['available' => false, 'reason' => 'media_only'];
if ($gtts['available']) $tts[] = 'gemini';
if (!empty($cfg['device_voice'])) $tts[] = 'device';
if ($sim && !$tts) $tts[] = 'demo';

// 4.1.1: renew a device token that expires within 30 days (only a token kl_begin() verified gets here, so a
// removed code or a revoked device still fails). Same payload, fresh expiry. Never logged.
$renew = [];
$life = (int) $cfg['token_days'] * 86400;
if ($life > 0 && (int) ($who['exp'] ?? 0) - time() < 30 * 86400) {
    $renew['renewToken'] = kl_sign($cfg, array_merge($who, ['exp' => time() + $life]));
}

kl_json($renew + [
    'v' => KL_VERSION, 'simulated' => $sim, 'mode' => $mode, 'modeCeiling' => $cfg['spending_mode'], 'confidential' => $conf,
    'stt' => $stt, 'translate' => $translate, 'tts' => $sim && $stt === 'demo' ? ['demo'] : $tts,
    'azure' => ['region' => $cfg['azure']['region'], 'voiceFemale' => $cfg['azure']['voice_female'], 'voiceMale' => $cfg['azure']['voice_male']],
    'spellNumbers' => (bool) $cfg['spell_numbers'],
    // can the recogniser chosen for this session understand spoken Khmer well?
    // 3.5: may this session use the experimental direct engine (public media only, free only)? Facts only, never a key.
    'geminiLive' => kl_live_status($cfg, $kind, $conf),
    // 4.2: the Gemini voice's public facts (preset names, the owner's male/female choice) — never a key
    'geminiVoice' => $gtts,
    'khmerRecognition' => $stt === 'azure' ? 'good' : ($stt === 'demo' ? 'simulated' : 'weak'),
]);
