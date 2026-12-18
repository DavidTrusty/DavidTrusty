<?php
/**
 * Provider switching for free tiers — a small PHP counterpart of FreeLLMAPI's idea:
 * several services behind one endpoint, each used until its allowance is spent, then the next.
 *
 * Rules enforced here (see CLAUDE.md):
 *  - FREE mode never selects a provider whose tier is "paid". Nothing switches to a paid
 *    service by itself: the owner has to raise 'spending_mode' in config.php.
 *  - A confidential session only uses providers the owner marked 'confidential_ok'.
 *  - One account/key per provider. This code rotates between *different* services that the owner
 *    signed up for; it does not multiply quota with duplicate accounts.
 *
 * State (data/router.json): per provider, today's request/token/audio counters, a short window of
 * request times, a cool-down time after a refusal, and the last rate-limit headers the provider
 * sent ("reported" numbers, as opposed to our own "estimated" counters).
 */
declare(strict_types=1);

const KL_MODES = ['free' => 0, 'automatic' => 1, 'premium' => 2];

function kl_mode(array $cfg, ?string $requested): string {
    $ceiling = isset(KL_MODES[$cfg['spending_mode']]) ? $cfg['spending_mode'] : 'free';
    $req = isset(KL_MODES[$requested ?? '']) ? $requested : 'free';
    return KL_MODES[$req] <= KL_MODES[$ceiling] ? $req : $ceiling;
}

/** Normalised provider list for 'llm' or 'whisper'. */
function kl_providers(array $cfg, string $kind): array {
    $out = [];
    foreach ($cfg[$kind] as $i => $p) {
        if (!is_array($p) || empty($p['base_url']) || empty($p['model'])) continue;
        $p['name'] = (string) ($p['name'] ?? ($kind . ($i + 1)));
        $p['id'] = $kind . ':' . $p['name'];
        $p['tier'] = ($p['tier'] ?? 'free') === 'paid' ? 'paid' : 'free';
        $p['confidential_ok'] = !empty($p['confidential_ok']);
        $p['limits'] = array_merge(['rpm' => 0, 'rpd' => 0, 'tokens_per_day' => 0, 'audio_seconds_per_day' => 0], is_array($p['limits'] ?? null) ? $p['limits'] : []);
        $p['reset_tz'] = (string) ($p['reset_tz'] ?? 'UTC');
        $out[] = $p;
    }
    return $out;
}

function kl_tz(string $tz): DateTimeZone {
    try { return new DateTimeZone($tz); } catch (Throwable) { return new DateTimeZone('UTC'); }
}
function kl_day(string $tz, ?int $at = null): string { return (new DateTime('@' . ($at ?? time())))->setTimezone(kl_tz($tz))->format('Y-m-d'); }
/** Unix time of the provider's next daily reset. */
function kl_next_day(string $tz): int { return (new DateTime('tomorrow', kl_tz($tz)))->getTimestamp(); }
function kl_next_month(): int { return (new DateTime('first day of next month 00:00', new DateTimeZone('UTC')))->getTimestamp(); }

/** Today's state of one provider inside the locked store (rolls the day over). */
function &kl_pstate(array &$d, array $p): array {
    $day = kl_day($p['reset_tz']);
    $s = $d['prov'][$p['id']] ?? [];
    if (($s['day'] ?? '') !== $day) $s = ['day' => $day, 'req' => 0, 'tok' => 0, 'audio' => 0, 'strikes' => 0, 'cooldown' => ($s['cooldown'] ?? 0), 'win' => [], 'reported' => $s['reported'] ?? null, 'lastMs' => $s['lastMs'] ?? null, 'badKey' => $s['badKey'] ?? false, 'coolWhy' => $s['coolWhy'] ?? '', 'lastOkAt' => $s['lastOkAt'] ?? 0];
    $d['prov'][$p['id']] = $s;
    return $d['prov'][$p['id']];
}

/** [available?, state word, unix time it becomes available again (0 = now/unknown)] */
function kl_pavail(array $p, array $s, int $now): array {
    if (!empty($s['badKey']) && ($s['cooldown'] ?? 0) > $now) return [false, 'bad_key', (int) $s['cooldown']];
    if (($s['cooldown'] ?? 0) > $now) return [false, 'cooldown', (int) $s['cooldown']];
    $L = $p['limits'];
    $tomorrow = kl_next_day($p['reset_tz']);
    if ($L['rpd'] > 0 && $s['req'] >= $L['rpd']) return [false, 'exhausted', $tomorrow];
    if ($L['tokens_per_day'] > 0 && $s['tok'] >= $L['tokens_per_day']) return [false, 'exhausted', $tomorrow];
    if ($L['audio_seconds_per_day'] > 0 && $s['audio'] >= $L['audio_seconds_per_day']) return [false, 'exhausted', $tomorrow];
    if ($L['rpm'] > 0) {
        $recent = array_values(array_filter($s['win'] ?? [], fn($t) => $t > $now - 60));
        if (count($recent) >= $L['rpm']) return [false, 'busy', min($recent) + 60];
    }
    return [true, 'ok', 0];
}

function kl_month_state(array &$d): array {
    $m = gmdate('Y-m');
    $d['months'][$m] ??= ['paidUsd' => 0.0, 'azureSttSeconds' => 0.0, 'azureTtsChars' => 0, 'listenSeconds' => 0.0];
    foreach (array_keys($d['months']) as $k) if ($k < gmdate('Y-m', time() - 400 * 86400)) unset($d['months'][$k]);
    return $d['months'][$m];
}
function kl_day_state(array &$d): array {
    $day = gmdate('Y-m-d');
    $d['days'][$day] ??= ['paidUsd' => 0.0, 'listenSeconds' => 0.0, 'sttRequests' => 0, 'llmRequests' => 0, 'ttsChars' => 0];
    foreach (array_keys($d['days']) as $k) if ($k < gmdate('Y-m-d', time() - 62 * 86400)) unset($d['days'][$k]);
    return $d['days'][$day];
}

/** null = paid services may be used; otherwise why not. */
function kl_budget_block(array $cfg, array &$d): ?string {
    $b = $cfg['budget'];
    if ($b['daily_usd'] > 0 && kl_day_state($d)['paidUsd'] >= $b['daily_usd']) return 'daily budget reached';
    if ($b['monthly_usd'] > 0 && kl_month_state($d)['paidUsd'] >= $b['monthly_usd']) return 'monthly budget reached';
    return null;
}

/**
 * Azure as a provider-like record, summed over every configured resource (4.2: several resources, counted per
 * quota group in _voice.php). tier = 'free' while a free allowance is left, else 'paid' when a paid resource exists.
 * used / limit / left: free allowances only, each quota group counted once.
 */
function kl_azure(array $cfg, array &$d, string $use): array {
    $now = time(); $used = 0.0; $limit = 0.0; $left = 0.0; $groups = [];
    $enabled = false; $conf = false; $paid = false;
    foreach (kl_azure_resources($cfg) as $r) {
        if (!$r['enabled'] || !$r[$use === 'stt' ? 'recognition' : 'voice']) continue;
        $enabled = true; $conf = $conf || $r['confidential_ok'];
        if ($r['tier'] === 'paid') { $paid = true; continue; }
        if (isset($groups[$r['group']])) continue;
        $groups[$r['group']] = true;
        [, $state, , $l] = kl_az_state($r, $d, $use, 'free', false, null, $now);
        $q = kl_azq($d, $r['group'], $r['index'] === 0);
        $used += (float) $q[$use];
        $limit += $use === 'stt' ? $r['free_stt_seconds_per_month'] : $r['free_tts_chars_per_month'];
        if ($state !== 'exhausted') $left += is_finite($l) ? $l : 0.0;
    }
    $tier = $left > 0 || !$paid ? 'free' : 'paid';
    return ['enabled' => $enabled, 'tier' => $tier, 'confidential_ok' => $conf, 'used' => $used, 'limit' => $limit,
        'left' => $tier === 'paid' ? INF : $left, 'resetAt' => kl_next_month()];
}

/**
 * Ordered list of providers that may serve this request right now.
 * $why receives, when the list is empty: 'none' (nothing configured), 'not_approved'
 * (confidential and nothing approved), 'exhausted' (allowances used up) or 'budget'; and the
 * earliest time something becomes available again.
 */
/** 3.6.1: a service blocked for at most this long (seconds) is "busy for a moment", not "used up". */
const KL_BRIEF_WAIT = 900;

/**
 * 3.6.1: what a refusal's body says about waiting. Google puts it in the body ("retryDelay": "37s", and a quota id
 * naming "PerDay" when the daily allowance is gone); Groq and others use the Retry-After header. [seconds, daily]
 */
function kl_retry_hint(string $body): array {
    $sec = 0.0;
    if (preg_match('/"retryDelay"\s*:\s*"([\d.]+)s"/', $body, $m)) $sec = (float) $m[1];
    $daily = (bool) preg_match('/PerDay/i', $body);
    return [$sec, $daily];
}

/**
 * 4.1.1: why one service is blocked: 'quota' (allowance gone), 'brief' (a short limit) or 'fault'
 * (it failed or refused our key). $why is the cause kl_record() remembered ('limit' | 'error' | 'key').
 */
function kl_block_class(string $state, string $why, int $inSeconds): string {
    if ($state === 'exhausted') return 'quota';
    if ($state === 'bad_key') return 'fault';
    if ($state === 'busy') return 'brief';
    if ($why === 'error' || $why === 'key') return 'fault';
    // 'limit' (and a cool-down recorded before 4.1.1): short = wait a moment, long = the provider's allowance
    return $inSeconds > 0 && $inSeconds <= KL_BRIEF_WAIT ? 'brief' : 'quota';
}

function kl_candidates(array $cfg, string $kind, string $mode, bool $confidential, ?array &$why = null): array {
    $all = kl_providers($cfg, $kind);
    return kl_store('router', function (array &$d) use ($cfg, $all, $mode, $confidential, &$why) {
        $now = time();
        $why = ['reason' => 'none', 'resetAt' => 0];
        if (!$all) return [];
        $approved = array_values(array_filter($all, fn($p) => !$confidential || $p['confidential_ok']));
        if (!$approved) { $why['reason'] = 'not_approved'; return []; }
        $budget = kl_budget_block($cfg, $d);
        $free = []; $paid = []; $soonest = 0; $sawPaidBlocked = false;
        // 3.6.1 / 4.1.1: say honestly WHY nothing can serve. Each blocked service is one of:
        //  quota — its allowance is really gone (this server's daily count, or a long refusal by the provider);
        //  brief — its per-minute window or a short refusal (≤ KL_BRIEF_WAIT): "wait a moment" (429);
        //  fault — it failed (5xx, timeout) or refused our key (401/403): "not answering right now" (503).
        // Only when EVERY blocked service is out of quota is the answer "the free allowance is used up" (402),
        // which ends Live media. Before 4.1.1 a 5xx or a refused key could be answered with 402.
        $soonBrief = 0; $soonFault = 0; $sawBrief = false; $sawFault = false;
        $earlier = fn(int $cur, int $at): int => $at > 0 && ($cur === 0 || $at < $cur) ? $at : $cur;
        foreach ($approved as $p) {
            if ($p['tier'] === 'paid' && ($mode === 'free' || $budget !== null)) { $sawPaidBlocked = $sawPaidBlocked || $mode !== 'free'; continue; }
            $st = kl_pstate($d, $p);
            [$ok, $state, $at] = kl_pavail($p, $st, $now);
            if (!$ok) {
                $soonest = $earlier($soonest, $at);
                $class = kl_block_class($state, (string) ($st['coolWhy'] ?? ''), $at - $now);
                if ($class === 'brief') { $sawBrief = true; $soonBrief = $earlier($soonBrief, $at); }
                elseif ($class === 'fault') { $sawFault = true; $soonFault = $earlier($soonFault, $at); }
                continue;
            }
            if ($p['tier'] === 'paid') $paid[] = $p; else $free[] = $p;
        }
        $list = $mode === 'premium' ? array_merge($paid, $free) : array_merge($free, $paid);
        if (!$list) {
            if ($sawPaidBlocked && $budget !== null) $why = ['reason' => 'budget', 'resetAt' => $soonest];
            elseif ($sawFault) $why = ['reason' => 'unavailable', 'resetAt' => $sawBrief && $soonBrief < $soonFault ? $soonBrief : $soonFault];
            elseif ($sawBrief) $why = ['reason' => 'busy', 'resetAt' => $soonBrief];
            else $why = ['reason' => 'exhausted', 'resetAt' => $soonest];
        }
        return $list;
    });
}

/** "1h2m3.5s", "250ms", "17" -> seconds. */
function kl_duration(string $v): float {
    $v = trim($v);
    if ($v === '') return 0.0;
    if (is_numeric($v)) return (float) $v;
    $s = 0.0;
    if (preg_match_all('/([\d.]+)(ms|h|m|s)/', $v, $m, PREG_SET_ORDER)) {
        foreach ($m as $x) $s += (float) $x[1] * ['h' => 3600, 'm' => 60, 's' => 1, 'ms' => 0.001][$x[2]];
    }
    return $s;
}

/** Rate-limit information the provider itself reported in response headers, if any. */
function kl_reported(array $h, int $now): ?array {
    $r = [];
    foreach (['requests', 'tokens'] as $k) {
        if (isset($h["x-ratelimit-remaining-$k"])) $r["remaining" . ucfirst($k)] = (int) $h["x-ratelimit-remaining-$k"];
        if (isset($h["x-ratelimit-limit-$k"])) $r["limit" . ucfirst($k)] = (int) $h["x-ratelimit-limit-$k"];
        if (isset($h["x-ratelimit-reset-$k"])) $r["reset" . ucfirst($k) . 'At'] = $now + (int) ceil(kl_duration($h["x-ratelimit-reset-$k"]));
    }
    if (isset($h['x-ratelimit-remaining']) && !isset($r['remainingRequests'])) $r['remainingRequests'] = (int) $h['x-ratelimit-remaining'];
    if (isset($h['x-ratelimit-limit']) && !isset($r['limitRequests'])) $r['limitRequests'] = (int) $h['x-ratelimit-limit'];
    if (isset($h['x-ratelimit-reset']) && !isset($r['resetRequestsAt'])) { $v = (float) $h['x-ratelimit-reset']; $r['resetRequestsAt'] = (int) ($v > 1e11 ? $v / 1000 : ($v > 1e9 ? $v : $now + $v)); }
    if (!$r) return null;
    $r['at'] = $now;
    return $r;
}

/**
 * Record the outcome of one call. $use: ['tokens' => n, 'audio' => seconds, 'usd' => paid cost].
 * A refusal puts the provider on a cool-down so the next request goes straight to the next one.
 */
function kl_record(array $cfg, array $p, int $status, array $headers, float $ms, array $use = [], string $body = ''): void {
    kl_store('router', function (array &$d) use ($cfg, $p, $status, $headers, $ms, $use, $body) {
        $now = time();
        $s = &kl_pstate($d, $p);
        $s['win'] = array_values(array_filter($s['win'] ?? [], fn($t) => $t > $now - 60));
        $s['win'][] = $now;
        $s['req']++;
        $s['lastStatus'] = $status; $s['lastAt'] = $now;
        if ($status === 200) $s['lastOkAt'] = $now;
        $rep = kl_reported($headers, $now);
        if ($rep) $s['reported'] = $rep;
        $retry = isset($headers['retry-after']) ? kl_duration($headers['retry-after']) : 0.0;
        [$bodyRetry, $daily] = $status === 200 ? [0.0, false] : kl_retry_hint($body);
        if ($retry <= 0) $retry = $bodyRetry;
        // the provider's own count says nothing is left today
        $noneLeft = isset($headers['x-ratelimit-remaining-requests']) && (int) $headers['x-ratelimit-remaining-requests'] === 0
            && isset($headers['x-ratelimit-limit-requests']) && (int) $headers['x-ratelimit-limit-requests'] >= 500;
        if ($status === 200) {
            $s['strikes'] = 0; $s['badKey'] = false; $s['cooldown'] = 0; $s['coolWhy'] = ''; $s['lastMs'] = (int) round($ms);
            $s['tok'] += (int) ($use['tokens'] ?? 0);
            $s['audio'] += (float) ($use['audio'] ?? 0);
            $usd = $p['tier'] === 'paid' ? (float) ($use['usd'] ?? 0) : 0.0;
            if ($usd > 0) {
                kl_day_state($d); kl_month_state($d);
                $d['days'][gmdate('Y-m-d')]['paidUsd'] += $usd;
                $d['months'][gmdate('Y-m')]['paidUsd'] += $usd;
            }
        } elseif ($status === 401 || $status === 403) {
            $s['badKey'] = true; $s['cooldown'] = $now + 3600; $s['coolWhy'] = 'key';
        } elseif ($status === 429 || $status === 402) {
            $s['strikes'] = ($s['strikes'] ?? 0) + 1;
            $s['coolWhy'] = 'limit';
            // The provider's own answer wins. The daily allowance counts as gone only when the provider SAYS so
            // (a per-day quota in its answer, or its own counter at 0). 3.6.1: before, four refusals of a
            // per-minute limit in a row were taken for "used up until tomorrow", which stopped Live media.
            if ($daily || ($noneLeft && $retry <= 0)) $s['cooldown'] = kl_next_day($p['reset_tz']);
            else {
                $wait = $retry > 0 ? min($retry, 26 * 3600) : [30, 60, 120, 300, 600][min($s['strikes'], 5) - 1];
                $s['cooldown'] = $now + (int) ceil(max(5, $wait));
            }
        } else {
            $s['cooldown'] = $now + 30; // server error or timeout: try the others for half a minute
            $s['coolWhy'] = 'error';
        }
    });
}

/**
 * 3.4, latency: on PHP 8.5+ the connections to the AI services (DNS, TLS session, the connection itself)
 * are kept between requests of the same PHP worker, so a request does not pay a new TLS handshake each
 * time. Older PHP has no such thing: nothing happens there. Never fatal. NOT run on PHP 8.5 here.
 */
function kl_share_connections($ch): void {
    static $share = null, $tried = false;
    if (!$tried) {
        $tried = true;
        try {
            if (function_exists('curl_share_init_persistent')) {
                $share = curl_share_init_persistent([CURL_LOCK_DATA_DNS, CURL_LOCK_DATA_CONNECT, CURL_LOCK_DATA_SSL_SESSION]);
            }
        } catch (\Throwable $e) { $share = null; }
    }
    if ($share) { try { curl_setopt($ch, CURLOPT_SHARE, $share); } catch (\Throwable $e) { /* keep the plain handle */ } }
}

/** POST with response headers captured. $onData (optional) receives the body as it arrives. */
function kl_post(string $url, array $headers, string $body, int $timeout, ?callable $onData = null): array {
    $h = []; $buf = '';
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true, CURLOPT_HTTPHEADER => $headers, CURLOPT_POSTFIELDS => $body,
        CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => $timeout,
        CURLOPT_HEADERFUNCTION => function ($ch, string $line) use (&$h) {
            $i = strpos($line, ':');
            if ($i !== false) $h[strtolower(trim(substr($line, 0, $i)))] = trim(substr($line, $i + 1));
            return strlen($line);
        },
        CURLOPT_WRITEFUNCTION => function ($ch, string $data) use (&$buf, $onData) {
            $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            if ($onData && $status === 200) $onData($data); elseif (strlen($buf) < 200000) $buf .= $data;
            return strlen($data);
        },
    ]);
    curl_setopt($ch, CURLOPT_TCP_NODELAY, true);
    kl_share_connections($ch);
    $t0 = microtime(true);
    curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    return ['status' => $status, 'headers' => $h, 'body' => $buf, 'error' => $err, 'ms' => (microtime(true) - $t0) * 1000];
}

/** HTTP reply when no provider can serve the request. Never falls through to a paid one. */
function kl_refuse(array $why): never {
    $at = (int) ($why['resetAt'] ?? 0);
    match ($why['reason']) {
        'not_approved' => kl_json(['error' => 'not_approved', 'message' => 'No provider is approved for confidential use'], 403),
        'budget' => kl_json(['error' => 'limit_reached', 'message' => 'The approved budget is used up', 'resetAt' => $at], 402),
        'exhausted' => kl_json(['error' => 'free_exhausted', 'message' => 'The free allowance is used up', 'resetAt' => $at], 402),
        // 3.6.1: every free service is only at its per-minute limit or briefly cooling down: wait, do not stop
        'busy' => (function () use ($at) {
            $after = max(1, min(KL_BRIEF_WAIT, $at - time()));
            header('Retry-After: ' . $after);
            kl_json(['error' => 'rate_limited', 'cause' => 'rate_limit', 'message' => 'The free services are busy for a moment', 'resetAt' => $at, 'retryAfter' => $after], 429);
        })(),
        // 4.1.1: the services failed (5xx, timeout) or refused the key: an outage, not a used-up allowance and
        // not a rate limit. The app waits and tries again; resetAt/retryAfter tell it this passes by itself.
        'unavailable' => (function () use ($at) {
            $after = max(1, min(KL_BRIEF_WAIT, $at - time()));
            header('Retry-After: ' . $after);
            kl_json(['error' => 'provider_unavailable', 'cause' => 'provider_error', 'message' => 'The free translation services are not answering right now', 'resetAt' => time() + $after, 'retryAfter' => $after], 503);
        })(),
        default => kl_json(['error' => 'provider_unavailable', 'message' => 'No provider is configured'], 503),
    };
}
