<?php
/**
 * 4.2 Smart Voice Manager, server side: several Azure Speech resources and Gemini text-to-speech.
 *
 * AZURE RESOURCES
 *  - 'azure' (the 3.x block) stays resource number one ("primary"); 'azure_resources' adds more, each with its own
 *    name, key, region, plan, priority, enabled flag and allowance. They can be added or removed in config.php
 *    without a new APK: the phone only ever receives a 10-minute token and the resource's public name.
 *  - ALLOWANCES ARE COUNTED PER QUOTA GROUP, never per key. Two keys of the same Azure resource (KEY 1 / KEY 2)
 *    share ONE allowance: give them the same 'quota_group'. The same key listed twice is one group automatically.
 *    A second key never adds free capacity by itself, and this server never assumes it does.
 *  - Microsoft's rules decide how many free (F0) resources an account may hold (the free account is one per
 *    customer). This server does not create accounts or resources, never rotates keys to get around a limit,
 *    and treats a refusal by Azure as the truth even when its own count says something is left.
 *  - Paid (S0) resources are never used in 'free' spending mode or past the budget (rule 9).
 *  - Shared-quota detection: when Azure refuses two resources of different groups for quota within 24 hours while
 *    this server had counted little use on them, both are flagged 'sharedSuspect' for the dashboard.
 *
 * GEMINI TEXT-TO-SPEECH ('gemini_tts')
 *  - Free tier only: OFF unless enabled + a key + the owner's billing_disabled confirmation (the same rule as
 *    Gemini Live; when 'api_key' is empty the Gemini Live key and ITS confirmation are reused, because the key
 *    belongs to one Google project and the free tier is a property of that project).
 *  - Never for confidential sessions: Google may use free-tier content to improve its products.
 *  - Each model is a router provider ('gtts:<model>'), so per-minute limits, provider errors and real daily
 *    quotas are told apart by the 4.1.1 rules (kl_candidates / kl_record / kl_refuse).
 *  - Endpoint and JSON follow Google's speech-generation guide (Interactions API, read 18 Dec 2026). NEVER RUN
 *    against the real service in the build environment.
 *
 * Nothing here stores audio or text. Keys are never returned, logged or shown.
 */
declare(strict_types=1);

const KL_GTTS_DEFAULTS = [
    'enabled' => false,
    'api_key' => '',              // '' = reuse gemini_live.api_key (and its billing_disabled confirmation)
    'billing_disabled' => false,  // the owner's confirmation that this key's Google project has NO billing account
    'url' => 'https://generativelanguage.googleapis.com/v1beta/interactions',
    // tried in this order; each model has its own free-tier limits on Google's side
    'models' => ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'],
    // Google's prebuilt voices have no male/female labels: the user picks in Settings → Voice → Compare voices.
    // These names are from Google's voice list (speech-generation guide, 18 Dec 2026); '' = the first offered voice.
    'voices' => ['Kore', 'Charon', 'Aoede', 'Puck', 'Leda', 'Orus', 'Fenrir', 'Zephyr'],
    'voice_female' => '',
    'voice_male' => '',
    // per model: copy your project's numbers from aistudio.google.com/rate-limit (Google does not publish them)
    'limits' => ['rpm' => 0, 'rpd' => 0],
    'reset_tz' => 'America/Los_Angeles',
    'max_chars' => 500,           // one sentence or two; longer text is refused (the phone splits sentences)
    'daily_chars_cap' => 0,       // THIS SERVER'S safety cap per day, all devices together (0 = none)
    // session kinds that may use it: Live media only by default (public content). Never 'meeting' when confidential.
    'kinds' => ['tv'],
];

/** Gemini TTS configuration with the key/confirmation resolved. 'available' = may be offered at all. */
function kl_gtts_cfg(array $cfg): array {
    $g = array_merge(KL_GTTS_DEFAULTS, is_array($cfg['gemini_tts'] ?? null) ? $cfg['gemini_tts'] : []);
    $live = is_array($cfg['gemini_live'] ?? null) ? $cfg['gemini_live'] : [];
    if ((string) $g['api_key'] === '' && !empty($live['api_key'])) {
        $g['api_key'] = (string) $live['api_key'];
        // one key = one Google project = one billing state: the Live confirmation applies, and only it
        $g['billing_disabled'] = ($live['billing_disabled'] ?? false) === true;
    }
    $g['models'] = array_values(array_filter(array_map('strval', is_array($g['models']) ? $g['models'] : []), fn($m) => preg_match('/^[a-z0-9.\-]{3,60}$/', $m) === 1));
    $g['voices'] = array_values(array_unique(array_filter(array_map('strval', is_array($g['voices']) ? $g['voices'] : []), fn($v) => preg_match('/^[A-Za-z]{2,24}$/', $v) === 1)));
    foreach (['voice_female', 'voice_male'] as $k) {
        $v = (string) $g[$k];
        if ($v !== '' && preg_match('/^[A-Za-z]{2,24}$/', $v) === 1 && !in_array($v, $g['voices'], true)) $g['voices'][] = $v;
    }
    $g['reason'] = !$g['enabled'] ? 'off' : ((string) $g['api_key'] === '' ? 'no_key' : (($g['billing_disabled'] ?? false) !== true ? 'billing_unconfirmed' : (!$g['models'] ? 'no_model' : 'ok')));
    $g['available'] = $g['reason'] === 'ok';
    return $g;
}

/** The models as router providers (kind 'gtts'): free tier only, never confidential. */
function kl_gtts_providers(array $cfg): array {
    $g = kl_gtts_cfg($cfg);
    if (!$g['available']) return [];
    $limits = is_array($g['limits']) ? $g['limits'] : [];
    $out = [];
    foreach ($g['models'] as $m) {
        $L = is_array($limits[$m] ?? null) ? $limits[$m] : $limits; // one set for all, or per model
        $out[] = ['name' => $m, 'tier' => 'free', 'base_url' => (string) $g['url'], 'model' => $m, 'api_key' => (string) $g['api_key'],
            'limits' => ['rpm' => (int) ($L['rpm'] ?? 0), 'rpd' => (int) ($L['rpd'] ?? 0)], 'reset_tz' => (string) $g['reset_tz'], 'confidential_ok' => false];
    }
    return $out;
}

/** $cfg with the Gemini TTS models as provider kind 'gtts', for kl_candidates()/kl_providers(). */
function kl_with_gtts(array $cfg): array { $cfg['gtts'] = kl_gtts_providers($cfg); return $cfg; }

/** Gemini TTS chars spoken today (this server's count) and the safety cap. */
function kl_gtts_day(array &$d): array { kl_day_state($d); $t = $d['days'][gmdate('Y-m-d')]; return ['chars' => (int) ($t['gttsChars'] ?? 0), 'requests' => (int) ($t['gttsRequests'] ?? 0)]; }

/** Can Gemini TTS be offered for this session? (availability only; the router still decides per request) */
function kl_gtts_status(array $cfg, bool $confidential): array {
    $g = kl_gtts_cfg($cfg);
    if (!$g['available']) return ['available' => false, 'reason' => $g['reason']];
    if ($confidential) return ['available' => false, 'reason' => 'confidential'];
    $cap = (int) $g['daily_chars_cap'];
    $day = kl_store('router', fn(array &$d) => kl_gtts_day($d));
    if ($cap > 0 && $day['chars'] >= $cap) return ['available' => false, 'reason' => 'daily_cap', 'resetAt' => kl_next_day('UTC')];
    $why = null;
    $list = kl_candidates(kl_with_gtts($cfg), 'gtts', 'free', false, $why);
    if (!$list) return ['available' => false, 'reason' => (string) ($why['reason'] ?? 'none'), 'resetAt' => (int) ($why['resetAt'] ?? 0)];
    return ['available' => true, 'reason' => 'ok', 'models' => array_map(fn($p) => $p['name'], $list),
        'voices' => $g['voices'], 'voiceFemale' => $g['voice_female'] ?: ($g['voices'][0] ?? ''), 'voiceMale' => $g['voice_male'] ?: ($g['voices'][0] ?? ''),
        'genderSet' => $g['voice_female'] !== '' && $g['voice_male'] !== ''];
}

// ---- Azure resources -------------------------------------------------------------------------------------------

/** Every configured Azure resource, primary first, sorted by priority. Keys stay in the returned array (server only). */
function kl_azure_resources(array $cfg): array {
    $base = $cfg['azure'];
    $raw = [];
    if ((string) ($base['key'] ?? '') !== '') $raw[] = ['name' => (string) ($base['name'] ?? 'primary')] + $base + ['priority' => 1];
    foreach (is_array($cfg['azure_resources'] ?? null) ? array_slice($cfg['azure_resources'], 0, 20) : [] as $i => $r) {
        if (!is_array($r) || (string) ($r['key'] ?? '') === '') continue;
        // a resource inherits the voices, allowances and list prices of the 'azure' block unless it sets its own
        $raw[] = array_merge($base, ['name' => 'resource' . ($i + 2), 'priority' => $i + 2, 'quota_group' => '', 'token_url' => null], $r);
    }
    $out = []; $seen = [];
    foreach ($raw as $i => $r) {
        $slug = substr(preg_replace('/[^a-z0-9-]+/', '-', strtolower((string) $r['name'])) ?: 'r', 0, 32);
        $id = 'az-' . trim($slug, '-'); $n = 2;
        while (isset($seen[$id])) $id = 'az-' . trim($slug, '-') . '-' . $n++;
        $seen[$id] = true;
        $key = (string) $r['key'];
        // same key = the same allowance, whatever the owner wrote; otherwise the owner's group, or the resource itself
        $group = (string) ($r['quota_group'] ?? '') !== '' ? 'g:' . substr(preg_replace('/[^A-Za-z0-9_-]+/', '', (string) $r['quota_group']), 0, 40) : 'k:' . substr(hash('sha256', $key), 0, 16);
        $plan = strtoupper((string) ($r['plan'] ?? 'F0')) === 'S0' ? 'S0' : 'F0';
        $out[] = [
            'id' => $id, 'name' => mb_substr((string) $r['name'], 0, 40), 'key' => $key, 'index' => $i,
            'region' => preg_replace('/[^a-z0-9]/', '', strtolower((string) ($r['region'] ?? 'southeastasia'))),
            'plan' => $plan, 'tier' => $plan === 'S0' ? 'paid' : 'free',
            'enabled' => ($r['enabled'] ?? true) !== false,
            'priority' => (int) ($r['priority'] ?? ($i + 1)),
            'group' => $group, 'groupNamed' => (string) ($r['quota_group'] ?? '') !== '',
            'voice' => !empty($r['voice']), 'recognition' => !empty($r['recognition']),
            'confidential_ok' => !empty($r['confidential_ok']),
            'free_tts_chars_per_month' => (float) ($r['free_tts_chars_per_month'] ?? 500000),
            'free_stt_seconds_per_month' => (float) ($r['free_stt_seconds_per_month'] ?? 18000),
            'token_url' => $r['token_url'] ?? null,
            'voice_female' => (string) ($r['voice_female'] ?? 'km-KH-SreymomNeural'), 'voice_male' => (string) ($r['voice_male'] ?? 'km-KH-PisethNeural'),
        ];
    }
    usort($out, fn($a, $b) => [$a['priority'], $a['index']] <=> [$b['priority'], $b['index']]);
    return $out;
}

/** This month's counter of one quota group (created on first use; the primary inherits the 3.x month counter). */
function &kl_azq(array &$d, string $group, bool $primary = false): array {
    $m = gmdate('Y-m');
    foreach (array_keys($d['azq'] ?? []) as $k) if ($k < gmdate('Y-m', time() - 70 * 86400)) unset($d['azq'][$k]);
    if (!isset($d['azq'][$m][$group])) {
        $legacy = $primary && empty($d['azq'][$m]) ? kl_month_state($d) : null; // 4.1.x counted the single resource here
        $d['azq'][$m][$group] = ['tts' => (int) ($legacy['azureTtsChars'] ?? 0), 'stt' => (float) ($legacy['azureSttSeconds'] ?? 0), 'out' => ['tts' => 0, 'stt' => 0], 'outAt' => 0, 'outCounted' => 0];
    }
    return $d['azq'][$m][$group];
}

/** Per-resource state (cool-downs, failures, last success). */
function &kl_azs(array &$d, string $id): array {
    $d['az'][$id] ??= ['cooldown' => 0, 'coolWhy' => '', 'badKey' => false, 'lastOkAt' => 0, 'lastFailAt' => 0, 'lastStatus' => 0, 'tokens' => 0, 'sharedSuspect' => false];
    return $d['az'][$id];
}

/**
 * One resource's state for a use ('tts' | 'stt'): [usable, state, availableAt, left].
 * state: ok | off | not_approved | paid_blocked | bad_key | cooldown | exhausted
 */
function kl_az_state(array $r, array &$d, string $use, string $mode, bool $confidential, ?string $budget, int $now): array {
    if (!$r['enabled'] || !$r[$use === 'tts' ? 'voice' : 'recognition']) return [false, 'off', 0, 0.0];
    if ($confidential && !$r['confidential_ok']) return [false, 'not_approved', 0, 0.0];
    if ($r['tier'] === 'paid' && ($mode === 'free' || $budget !== null)) return [false, 'paid_blocked', 0, INF];
    $s = kl_azs($d, $r['id']);
    $q = kl_azq($d, $r['group'], $r['index'] === 0);
    $limit = $use === 'tts' ? $r['free_tts_chars_per_month'] : $r['free_stt_seconds_per_month'];
    // stop a little before the provider's own cap: our count is an estimate reported by the phones
    $left = $r['tier'] === 'free' ? max(0.0, $limit * 0.97 - (float) $q[$use]) : INF;
    if ($r['tier'] === 'free' && (!empty($q['out'][$use]) || $left <= 0)) return [false, 'exhausted', kl_next_month(), 0.0];
    if (!empty($s['badKey']) && $s['cooldown'] > $now) return [false, 'bad_key', (int) $s['cooldown'], $left];
    if ($s['cooldown'] > $now) return [false, 'cooldown', (int) $s['cooldown'], $left];
    return [true, 'ok', 0, $left];
}

/**
 * Resources usable now for $use, in priority order, and — when none — why (same reasons as kl_candidates:
 * exhausted | busy | unavailable | not_approved | budget | none) with the earliest time something comes back.
 */
function kl_azure_pick(array $cfg, array &$d, string $use, string $mode, bool $confidential, ?array &$why = null): array {
    $now = time(); $budget = kl_budget_block($cfg, $d);
    $ok = []; $why = ['reason' => 'none', 'resetAt' => 0];
    $soonBrief = 0; $soonFault = 0; $sawQuota = false; $sawNotApproved = false; $sawPaid = false; $any = false;
    $earlier = fn(int $cur, int $at): int => $at > 0 && ($cur === 0 || $at < $cur) ? $at : $cur;
    foreach (kl_azure_resources($cfg) as $r) {
        [$usable, $state, $at] = kl_az_state($r, $d, $use, $mode, $confidential, $budget, $now);
        if ($state === 'off') continue;
        $any = true;
        if ($usable) { $ok[] = $r; continue; }
        $s = kl_azs($d, $r['id']);
        if ($state === 'not_approved') $sawNotApproved = true;
        elseif ($state === 'paid_blocked') $sawPaid = true;
        elseif ($state === 'exhausted') $sawQuota = true;
        elseif ($state === 'bad_key' || ($s['coolWhy'] ?? '') === 'error') $soonFault = $earlier($soonFault, $at);
        else $soonBrief = $earlier($soonBrief, $at);
    }
    if (!$ok && $any) {
        if ($soonFault) $why = ['reason' => 'unavailable', 'resetAt' => $soonBrief && $soonBrief < $soonFault ? $soonBrief : $soonFault];
        elseif ($soonBrief) $why = ['reason' => 'busy', 'resetAt' => $soonBrief];
        elseif ($sawQuota) $why = ['reason' => 'exhausted', 'resetAt' => kl_next_month()];
        elseif ($sawPaid) $why = ['reason' => $budget !== null && $mode !== 'free' ? 'budget' : 'exhausted', 'resetAt' => kl_next_month()];
        elseif ($sawNotApproved) $why = ['reason' => 'not_approved', 'resetAt' => 0];
    }
    return $ok;
}

/** What happened when this server (or a phone) used a resource. $kind: ok | quota | rate | auth | error */
function kl_azure_note(array $cfg, array &$d, string $id, string $kind, string $use = 'tts'): void {
    $r = null;
    foreach (kl_azure_resources($cfg) as $x) if ($x['id'] === $id) $r = $x;
    if (!$r) return;
    $now = time();
    $s = &kl_azs($d, $id);
    $s['lastStatus'] = ['ok' => 200, 'quota' => 403, 'rate' => 429, 'auth' => 401, 'error' => 500][$kind] ?? 0;
    if ($kind === 'ok') { $s['lastOkAt'] = $now; $s['cooldown'] = 0; $s['coolWhy'] = ''; $s['badKey'] = false; return; }
    $s['lastFailAt'] = $now;
    if ($kind === 'auth') { $s['badKey'] = true; $s['cooldown'] = $now + 3600; $s['coolWhy'] = 'key'; return; }
    if ($kind === 'rate') { $s['cooldown'] = $now + 60; $s['coolWhy'] = 'limit'; return; }
    if ($kind === 'error') { $s['cooldown'] = $now + 30; $s['coolWhy'] = 'error'; return; }
    if ($kind === 'quota' && $r['tier'] === 'free') {
        // Azure's word wins over this server's count: the group is out until next month
        $q = &kl_azq($d, $r['group'], $r['index'] === 0);
        $limit = $use === 'tts' ? $r['free_tts_chars_per_month'] : $r['free_stt_seconds_per_month'];
        $q['out'][$use] = 1;
        $q['outAt'] = $now;
        $q['outCounted'] = $limit > 0 ? round((float) $q[$use] / $limit, 3) : 0;
        // Shared-quota detection: refused for quota while this server had counted under half the allowance, and
        // another group was refused the same way in the last 24 h: they probably share one allowance.
        if ($q['outCounted'] < 0.5) {
            foreach ($d['azq'][gmdate('Y-m')] ?? [] as $g => $other) {
                if ($g === $r['group'] || empty($other['outAt']) || $other['outAt'] < $now - 86400 || ($other['outCounted'] ?? 1) >= 0.5) continue;
                foreach (kl_azure_resources($cfg) as $x) if ($x['group'] === $g || $x['group'] === $r['group']) { $t = &kl_azs($d, $x['id']); $t['sharedSuspect'] = true; unset($t); }
            }
        }
    }
}

/** Characters / seconds a phone used on a resource (the phone talks to Azure directly and reports them). */
function kl_azure_count(array $cfg, array &$d, ?string $id, int $chars, float $seconds): void {
    $list = kl_azure_resources($cfg);
    if (!$list) return;
    $r = $list[0];
    foreach ($list as $x) if ($x['id'] === $id) $r = $x;
    if ($id === null || $id === '') { foreach ($list as $x) if ($x['index'] === 0) $r = $x; }
    $q = &kl_azq($d, $r['group'], $r['index'] === 0);
    $q['tts'] += $chars; $q['stt'] += $seconds;
    if ($r['tier'] === 'paid') {
        $usd = $seconds / 3600 * (float) ($cfg['azure']['stt_per_hour_usd'] ?? 1.0) + $chars / 1e6 * (float) ($cfg['azure']['tts_per_million_chars_usd'] ?? 15.0);
        kl_day_state($d); kl_month_state($d);
        $d['days'][gmdate('Y-m-d')]['paidUsd'] += $usd; $d['months'][gmdate('Y-m')]['paidUsd'] += $usd;
    }
}

/** Dashboard rows: public facts only (no key, no group hash). */
function kl_azure_rows(array $cfg, array &$d, string $mode): array {
    $now = time(); $budget = kl_budget_block($cfg, $d); $rows = []; $groups = [];
    $label = []; $n = 0;
    foreach (kl_azure_resources($cfg) as $r) {
        $label[$r['group']] ??= $r['groupNamed'] ? substr($r['group'], 2) : 'allowance ' . (++$n);
        [, $state, $at, $left] = kl_az_state($r, $d, 'tts', $mode, false, $budget, $now);
        $q = kl_azq($d, $r['group'], $r['index'] === 0);
        $s = kl_azs($d, $r['id']);
        $rows[] = [
            'id' => $r['id'], 'name' => $r['name'], 'region' => $r['region'], 'plan' => $r['plan'], 'tier' => $r['tier'],
            'priority' => $r['priority'], 'enabled' => $r['enabled'], 'voice' => $r['voice'], 'recognition' => $r['recognition'],
            'quotaGroup' => $label[$r['group']], 'state' => $state, 'availableAt' => $at ?: null,
            'usedChars' => (int) $q['tts'], 'limitChars' => $r['tier'] === 'free' ? (int) $r['free_tts_chars_per_month'] : null,
            'remainingChars' => is_finite($left) ? (int) floor($left) : null,
            'usedSeconds' => round((float) $q['stt']), 'refusedForQuota' => !empty($q['out']['tts']),
            'source' => !empty($q['out']['tts']) ? 'reported' : 'estimated',
            'resetAt' => kl_next_month(), 'lastOkAt' => ($s['lastOkAt'] ?? 0) ?: null, 'lastFailAt' => ($s['lastFailAt'] ?? 0) ?: null,
            'sharedSuspect' => !empty($s['sharedSuspect']),
        ];
        $groups[$r['group']] = true;
    }
    return ['resources' => $rows, 'allowances' => count($groups)];
}
