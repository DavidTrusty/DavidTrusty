<?php
/**
 * GET -> the usage dashboard shown in the app's settings.
 * Every figure says where it comes from:
 *   "reported"  = the provider's own number (rate-limit headers of its last answer);
 *   "estimated" = counted by this server against the limits written in config.php.
 * No keys, no text, no audio.
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_live.php';
[$cfg] = kl_begin('GET');
$mode = kl_mode($cfg, isset($_GET['mode']) ? (string) $_GET['mode'] : null);
$now = time();

/** Average recording length used to turn "requests left" into "minutes left". */
const KL_AVG_CHUNK_SECONDS = 6;
/** Translation requests per minute of continuous speech (measured in tests with ~6 s units). */
const KL_LLM_REQ_PER_MINUTE = 10;
/**
 * 4.2 capacity: Khmer characters the voice speaks per hour of Live media, until this server has measured it.
 * = 9.8 Khmer characters per second of speech (measured on Google's FLEURS km_kh recordings, 326 clips, 18 Dec
 * 2026) × 50 % of the time with translated speech (an ASSUMPTION: films and news differ). Replaced by the measured
 * figure (characters spoken ÷ hours listened) once at least one hour has been listened this month.
 */
const KL_VOICE_CHARS_PER_HOUR_ASSUMED = 17600;

$out = kl_store('router', function (array &$d) use ($cfg, $mode, $now) {
    $row = function (array $p, string $kind) use (&$d, $now, $mode) {
        $s = kl_pstate($d, $p);
        [$ok, $state, $at] = kl_pavail($p, $s, $now);
        if ($p['tier'] === 'paid' && $mode === 'free') $state = 'not_in_free_mode';
        $L = $p['limits'];
        $rep = $s['reported'] ?? null;
        // a reported number older than the provider's own reset time says nothing about now
        if ($rep && isset($rep['resetRequestsAt']) && $rep['resetRequestsAt'] < $now) $rep = null;
        $estReq = $L['rpd'] > 0 ? max(0, $L['rpd'] - $s['req']) : null;
        $remReq = $rep['remainingRequests'] ?? $estReq;
        $minutes = null;
        if ($kind === 'whisper') {
            $byReq = $remReq !== null ? $remReq * KL_AVG_CHUNK_SECONDS / 60 : null;
            $byAudio = $L['audio_seconds_per_day'] > 0 ? max(0, $L['audio_seconds_per_day'] - $s['audio']) / 60 : null;
            $minutes = $byReq !== null && $byAudio !== null ? min($byReq, $byAudio) : ($byReq ?? $byAudio);
        } elseif ($remReq !== null) {
            $minutes = $remReq / KL_LLM_REQ_PER_MINUTE;
            if ($L['tokens_per_day'] > 0) $minutes = min($minutes, max(0, $L['tokens_per_day'] - $s['tok']) / (KL_LLM_REQ_PER_MINUTE * 700));
        }
        return [
            'name' => $p['name'], 'tier' => $p['tier'], 'confidentialOk' => $p['confidential_ok'],
            'state' => $state, 'availableAt' => $at ?: null,
            'requests' => ['used' => $s['req'], 'limit' => $L['rpd'] ?: null],
            'tokens' => $kind === 'llm' ? ['used' => $s['tok'], 'limit' => $L['tokens_per_day'] ?: null] : null,
            'audioSeconds' => $kind === 'whisper' ? ['used' => round($s['audio']), 'limit' => $L['audio_seconds_per_day'] ?: null] : null,
            'remainingRequests' => $remReq,
            'remainingMinutes' => $minutes !== null ? (int) floor($minutes) : null,
            'source' => isset($rep['remainingRequests']) ? 'reported' : ($estReq !== null ? 'estimated' : 'unknown'),
            'reportedAt' => $rep['at'] ?? null,
            'resetAt' => $rep['resetRequestsAt'] ?? kl_next_day($p['reset_tz']),
            'lastMs' => $s['lastMs'] ?? null,
            'lastUsedAt' => ($s['lastOkAt'] ?? 0) ?: null,
        ];
    };
    $whisper = array_map(fn($p) => $row($p, 'whisper'), kl_providers($cfg, 'whisper'));
    $llm = array_map(fn($p) => $row($p, 'llm'), kl_providers($cfg, 'llm'));
    $azS = kl_azure($cfg, $d, 'stt'); $azT = kl_azure($cfg, $d, 'tts');
    $usable = fn(array $r) => in_array($r['state'], ['ok', 'busy'], true) && $r['remainingMinutes'] !== null;
    $sum = fn(array $rows) => array_sum(array_map(fn($r) => $r['remainingMinutes'], array_filter($rows, $usable)));
    $unknown = fn(array $rows) => (bool) array_filter($rows, fn($r) => in_array($r['state'], ['ok', 'busy'], true) && $r['remainingMinutes'] === null);
    $azureInMode = fn(array $a) => $a['enabled'] && ($a['tier'] === 'free' || $mode !== 'free');
    $day = kl_day_state($d); $month = kl_month_state($d);
    // the provider that answered most recently (within the last 10 minutes) is "in use now"
    $current = function (array $rows) use ($now) {
        $best = null;
        foreach ($rows as $r) if ($r['lastUsedAt'] && $r['lastUsedAt'] > $now - 600 && (!$best || $r['lastUsedAt'] > $best['lastUsedAt'])) $best = $r;
        return $best['name'] ?? null;
    };
    return [
        'current' => ['recognition' => $current($whisper), 'translation' => $current($llm)],
        'now' => $now, 'mode' => $mode, 'modeCeiling' => $cfg['spending_mode'], 'simulated' => kl_simulated($cfg),
        'recognition' => [
            'providers' => $whisper,
            'azure' => $azS['enabled'] ? [
                'plan' => strtoupper((string) $cfg['azure']['plan']), 'tier' => $azS['tier'], 'usedSeconds' => round($azS['used']), 'limitSeconds' => $azS['limit'] ?: null,
                'remainingMinutes' => is_finite($azS['left']) ? (int) floor($azS['left'] / 60) : null, 'source' => 'estimated', 'resetAt' => $azS['resetAt'], 'inMode' => $azureInMode($azS),
            ] : null,
            // today's remaining minutes across the recording-based recognisers usable in this mode
            'remainingMinutesToday' => $unknown($whisper) ? null : (int) $sum($whisper),
        ],
        'voice' => [
            'azure' => $azT['enabled'] ? [
                'plan' => strtoupper((string) $cfg['azure']['plan']), 'tier' => $azT['tier'], 'usedChars' => (int) $azT['used'], 'limitChars' => $azT['limit'] ?: null,
                'remainingChars' => is_finite($azT['left']) ? (int) $azT['left'] : null,
                // about 900 Khmer characters per minute of continuous speech
                'remainingMinutes' => is_finite($azT['left']) ? (int) floor($azT['left'] / 900) : null,
                'source' => 'estimated', 'resetAt' => $azT['resetAt'], 'inMode' => $azureInMode($azT),
            ] : null,
            'device' => !empty($cfg['device_voice']),
            // 4.2: every Azure resource (public facts only), the Gemini voice and what each provider spoke
            'azureResources' => kl_azure_rows($cfg, $d, $mode),
            'gemini' => (function () use (&$d, $cfg, $row) {
                $g = kl_gtts_cfg($cfg);
                $t = kl_gtts_day($d);
                return ['available' => $g['available'], 'reason' => $g['reason'], 'models' => array_map(fn($p) => $row($p, 'gtts'), kl_providers(kl_with_gtts($cfg), 'gtts')),
                    'todayChars' => $t['chars'], 'todayRequests' => $t['requests'], 'dailyCharsCap' => (int) $g['daily_chars_cap'] ?: null,
                    'limitsSource' => array_filter((array) $g['limits']) ? 'owner' : 'unknown'];
            })(),
            'byProvider' => [
                'today' => (array) ($d['days'][gmdate('Y-m-d')]['voice'] ?? []) + ['gemini' => (int) ($d['days'][gmdate('Y-m-d')]['gttsChars'] ?? 0)],
                'month' => (array) ($d['months'][gmdate('Y-m')]['voice'] ?? []),
            ],
            'switches' => ['today' => (int) ($d['days'][gmdate('Y-m-d')]['voiceSwitches'] ?? 0), 'month' => (int) ($d['months'][gmdate('Y-m')]['voiceSwitches'] ?? 0)],
            'capacity' => (function () use (&$d, $azT) {
                $m = $d['months'][gmdate('Y-m')] ?? [];
                $hours = (float) ($m['listenSeconds'] ?? 0) / 3600;
                $spoken = array_sum(array_map('intval', (array) ($m['voice'] ?? [])));
                $measured = $hours >= 1 && $spoken > 0;
                $perHour = $measured ? (int) round($spoken / $hours) : KL_VOICE_CHARS_PER_HOUR_ASSUMED;
                $left = is_finite($azT['left']) ? $azT['left'] : null;
                $daysLeft = max(1, (int) ceil((kl_next_month() - time()) / 86400));
                return [
                    'charsPerHour' => $perHour, 'charsPerHourSource' => $measured ? 'measured' : 'assumed', 'listenedHoursThisMonth' => round($hours, 1),
                    'azureHoursLeft' => $left !== null ? round($left / $perHour, 1) : null,
                    'azureHoursPerDayLeft' => $left !== null ? round($left / $perHour / $daysLeft, 2) : null,
                    // what 5–6 hours a day would need from the natural voices: a target, not a promise
                    'charsFor150Hours' => 150 * $perHour, 'charsFor180Hours' => 180 * $perHour,
                    'freeAzureChars' => (int) $azT['limit'],
                ];
            })(),
        ],
        'translation' => [
            'providers' => $llm,
            'remainingMinutesToday' => $unknown($llm) ? null : (int) $sum($llm),
        ],
        'usage' => [
            'today' => ['listenMinutes' => round($day['listenSeconds'] / 60, 1), 'recognitionRequests' => $day['sttRequests'], 'translationRequests' => $day['llmRequests'], 'voiceChars' => $day['ttsChars'], 'paidUsd' => round($day['paidUsd'], 4)],
            'month' => ['listenMinutes' => round($month['listenSeconds'] / 60, 1), 'azureRecognitionMinutes' => round($month['azureSttSeconds'] / 60, 1), 'azureVoiceChars' => (int) $month['azureTtsChars'], 'paidUsd' => round($month['paidUsd'], 4)],
            'budget' => ['dailyUsd' => (float) $cfg['budget']['daily_usd'], 'monthlyUsd' => (float) $cfg['budget']['monthly_usd']],
        ],
        'resets' => ['dailyAt' => kl_next_day('UTC'), 'monthlyAt' => kl_next_month()],
    ];
});
// 3.5: the experimental direct engine. Minutes are THIS SERVER'S estimate; Google does not report a remaining allowance.
$out['geminiLive'] = kl_live_status($cfg, 'tv', false);
kl_json($out);
