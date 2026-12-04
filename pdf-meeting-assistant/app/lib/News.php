<?php
declare(strict_types=1);

require_once __DIR__ . '/NewsFeeds.php';
require_once __DIR__ . '/NewsRank.php';
require_once __DIR__ . '/NewsAi.php';
require_once __DIR__ . '/NewsImages.php';

/**
 * v3.4 Global Intelligence Centre (មជ្ឈមណ្ឌលព័ត៌មានពិភពលោក) — orchestration.
 *
 * - The morning edition is generated ONCE per day on the server by the cron script (app/bin/news-cron.php), from
 *   the collection time (default 05:00 Asia/Phnom_Penh), and stored as storage/news/editions/YYYY-MM-DD.json.
 *   Every device reads the same stored edition: no AI cost per device or per visit.
 * - A failed run is retried automatically with growing gaps until the cut-off; meanwhile the previous edition is
 *   shown with its real date and a notice. An edition is never invented: a story exists only if it came from a feed.
 * - Breaking news: cheap periodic feed checks; AI only for a few genuinely significant new stories; stored apart
 *   (breaking.json) so the morning edition is never overwritten.
 * - Spending: a news budget (daily/monthly) on top of the app's global budget and request limits. Paid processing
 *   stays OFF until the owner switches 'news_ai_enabled' on after reviewing the cost estimate; without it the
 *   edition lists the original headlines and links only (no Khmer summaries).
 * - Nothing from the library, the account or the user is ever sent to news providers.
 */
final class News
{
    public const VERSION = 1;
    private const MAX_MORNING_ATTEMPTS = 8;

    // ------------------------------------------------------------------ configuration and settings
    public static function cfg(): array
    {
        $c = app_config();
        $s = self::settings();
        $num = static fn ($v, $d, $lo, $hi) => max($lo, min($hi, is_numeric($v) ? (float) $v : $d));
        $time = static fn ($v, $d) => is_string($v) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $v) ? $v : $d;
        $collect = $time($s['collect_time'] ?? null, $time($c['news_collect_time'] ?? null, '05:00'));
        $dayCap = (float) ($c['news_daily_budget_usd'] ?? 1.5);
        $monCap = (float) ($c['news_monthly_budget_usd'] ?? 30);
        return [
            'enabled' => !empty($c['news_enabled']),
            'ai' => !empty($c['news_ai_enabled']),
            'tz' => (string) ($c['news_timezone'] ?? 'Asia/Phnom_Penh'),
            'collect' => $collect,
            'ready_by' => $time($c['news_ready_by'] ?? null, '06:00'),
            'cutoff_hours' => (int) $num($c['news_retry_hours'] ?? 5, 5, 1, 12),
            'top' => (int) $num($s['story_count'] ?? ($c['news_story_count'] ?? 15), 15, 5, 20),
            'extra' => (int) $num($s['extra_count'] ?? ($c['news_extra_count'] ?? 12), 12, 0, 30),
            'window' => (int) $num($c['news_window_hours'] ?? 30, 30, 12, 72),
            'cats_off' => array_values(array_intersect((array) ($s['categories_off'] ?? []), NewsRank::CATEGORIES)),
            'focus' => NewsAi::list($s['focus_countries'] ?? [], 12, 60),
            'breaking' => !empty($c['news_breaking_enabled']) && ($s['breaking'] ?? true) !== false,
            'breaking_minutes' => (int) $num($c['news_breaking_minutes'] ?? 30, 30, 10, 240),
            'breaking_max' => (int) $num($c['news_breaking_max_per_day'] ?? 6, 6, 0, 30),
            'breaking_hours' => [(int) $num($c['news_breaking_from'] ?? 6, 6, 0, 23), (int) $num($c['news_breaking_to'] ?? 22, 22, 1, 24)],
            'retention' => (int) $num($s['retention_days'] ?? ($c['news_retention_days'] ?? 365), 365, 30, 1825),
            // the owner may lower the news budget in the app, never raise it above config.php
            'day_cap' => min($dayCap, (float) $num($s['daily_budget'] ?? $dayCap, $dayCap, 0, $dayCap)),
            'month_cap' => min($monCap, (float) $num($s['monthly_budget'] ?? $monCap, $monCap, 0, $monCap)),
            'm_select' => (string) (($c['news_model_select'] ?? '') ?: 'claude-haiku-5-5'),
            'm_summary' => (string) (($c['news_model_summary'] ?? '') ?: 'claude-sonnet-5-5'),
            'm_overview' => (string) (($c['news_model_overview'] ?? '') ?: (($c['news_model_summary'] ?? '') ?: 'claude-sonnet-5-5')),
            'm_ask' => (string) (($c['news_model_ask'] ?? '') ?: 'claude-sonnet-5-5'),
            'effort' => in_array($c['news_effort'] ?? '', ['low', 'medium', 'high'], true) ? (string) $c['news_effort'] : 'low',
            'article_fetch' => ($c['news_article_fetch'] ?? true) !== false,
        ];
    }

    public static function settings(): array
    {
        return self::readJson('settings.json', []);
    }

    /** Owner settings from the app (validated; cost caps can only be lowered). */
    public static function saveSettings(array $in): array
    {
        $s = self::settings();
        if (isset($in['collect_time']) && is_string($in['collect_time']) && preg_match('/^(0[3-9]):[0-5]\d$/', $in['collect_time'])) {
            $s['collect_time'] = $in['collect_time'];
        }
        foreach (['story_count' => [5, 20], 'extra_count' => [0, 30], 'retention_days' => [30, 1825]] as $k => [$lo, $hi]) {
            if (isset($in[$k]) && is_numeric($in[$k])) {
                $s[$k] = max($lo, min($hi, (int) $in[$k]));
            }
        }
        foreach (['daily_budget', 'monthly_budget'] as $k) {
            if (array_key_exists($k, $in)) {
                $s[$k] = is_numeric($in[$k]) ? max(0, round((float) $in[$k], 2)) : null;
            }
        }
        if (isset($in['categories_off']) && is_array($in['categories_off'])) {
            $s['categories_off'] = array_values(array_intersect($in['categories_off'], array_diff(NewsRank::CATEGORIES, ['top'])));
        }
        if (isset($in['sources_off']) && is_array($in['sources_off'])) {
            $ids = array_map(static fn ($x) => $x['id'], NewsFeeds::sources([]));
            $s['sources_off'] = array_values(array_intersect($in['sources_off'], $ids));
        }
        if (isset($in['focus_countries'])) {
            $s['focus_countries'] = NewsAi::list($in['focus_countries'], 12, 60);
        }
        if (isset($in['breaking'])) {
            $s['breaking'] = (bool) $in['breaking'];
        }
        self::writeJson('settings.json', $s);
        return $s;
    }

    public static function tz(): DateTimeZone
    {
        try {
            return new DateTimeZone(self::cfg()['tz']);
        } catch (\Throwable) {
            return new DateTimeZone('Asia/Phnom_Penh');
        }
    }

    public static function localDate(int $ts): string
    {
        return (new DateTimeImmutable('@' . $ts))->setTimezone(self::tz())->format('Y-m-d');
    }

    /** Unix time of HH:MM on the local date of $ts. */
    public static function at(int $ts, string $hhmm, int $dayOffset = 0): int
    {
        $d = (new DateTimeImmutable('@' . $ts))->setTimezone(self::tz());
        [$h, $m] = array_map('intval', explode(':', $hhmm));
        return $d->setTime($h, $m)->modify(($dayOffset >= 0 ? '+' : '') . $dayOffset . ' day')->getTimestamp();
    }

    public static function nextBriefing(int $now): int
    {
        $c = self::cfg();
        $today = self::at($now, $c['ready_by']);
        $st = self::state();
        $done = ($st['morning']['date'] ?? '') === self::localDate($now) && in_array($st['morning']['status'] ?? '', ['done', 'partial'], true);
        return ($now < $today && !$done) ? $today : self::at($now, $c['ready_by'], 1);
    }

    // ------------------------------------------------------------------ storage (storage/news/…)
    public static function dir(string $sub = ''): string
    {
        $d = storage_dir() . '/news' . ($sub !== '' ? '/' . $sub : '');
        if (!is_dir($d)) {
            @mkdir($d, 0700, true);
        }
        return $d;
    }

    public static function readJson(string $rel, array $default = []): array
    {
        $f = self::dir() . '/' . $rel;
        if (!is_file($f)) {
            return $default;
        }
        $d = json_decode((string) @file_get_contents($f), true);
        return is_array($d) ? $d : $default;
    }

    /** Atomic write (temporary file + rename): a reader never sees half a file. */
    public static function writeJson(string $rel, array $data): void
    {
        $f = self::dir() . '/' . $rel;
        if (!is_dir(dirname($f))) {
            @mkdir(dirname($f), 0700, true);
        }
        $tmp = $f . '.tmp' . bin2hex(random_bytes(4));
        if (@file_put_contents($tmp, json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)) === false) {
            throw new RuntimeException('storage_not_writable');
        }
        @chmod($tmp, 0600);
        if (!@rename($tmp, $f)) {
            @unlink($tmp);
            throw new RuntimeException('storage_not_writable');
        }
    }

    /** Read-modify-write under an exclusive lock. */
    public static function updateJson(string $rel, callable $fn, array $default = []): array
    {
        $lock = @fopen(self::dir() . '/' . $rel . '.lock', 'c');
        if ($lock) {
            flock($lock, LOCK_EX);
        }
        try {
            $new = $fn(self::readJson($rel, $default));
            self::writeJson($rel, $new);
            return $new;
        } finally {
            if ($lock) {
                flock($lock, LOCK_UN);
                fclose($lock);
            }
        }
    }

    public static function state(): array
    {
        return self::readJson('state.json', []);
    }

    private static function setState(callable $fn): array
    {
        return self::updateJson('state.json', $fn);
    }

    public static function edition(string $date): ?array
    {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            return null;
        }
        $e = self::readJson('editions/' . $date . '.json', []);
        return $e ?: null;
    }

    /** Dates of stored editions, newest first. */
    public static function dates(): array
    {
        $out = [];
        foreach (glob(self::dir('editions') . '/*.json') ?: [] as $f) {
            $b = basename($f, '.json');
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $b)) {
                $out[] = $b;
            }
        }
        rsort($out);
        return $out;
    }

    public static function latest(): ?array
    {
        foreach (self::dates() as $d) {
            $e = self::edition($d);
            if ($e) {
                return $e;
            }
        }
        return null;
    }

    // ------------------------------------------------------------------ spending
    public static function usage(int $now): array
    {
        $u = self::readJson('usage.json', []);
        $day = self::localDate($now);
        $month = substr($day, 0, 7);
        $c = self::cfg();
        return [
            'day' => ($u['day'] ?? '') === $day ? (float) ($u['day_usd'] ?? 0) : 0.0,
            'month' => ($u['month'] ?? '') === $month ? (float) ($u['month_usd'] ?? 0) : 0.0,
            'calls_day' => ($u['day'] ?? '') === $day ? (int) ($u['day_calls'] ?? 0) : 0,
            'calls_month' => ($u['month'] ?? '') === $month ? (int) ($u['month_calls'] ?? 0) : 0,
            'day_cap' => $c['day_cap'],
            'month_cap' => $c['month_cap'],
            'history' => array_slice((array) ($u['history'] ?? []), -62),
        ];
    }

    private static function recordUsage(float $usd, int $now): void
    {
        $day = self::localDate($now);
        $month = substr($day, 0, 7);
        self::updateJson('usage.json', static function (array $u) use ($usd, $day, $month) {
            if (($u['day'] ?? '') !== $day) {
                if (!empty($u['day'])) {
                    $u['history'][] = ['d' => $u['day'], 'usd' => round((float) ($u['day_usd'] ?? 0), 4), 'calls' => (int) ($u['day_calls'] ?? 0)];
                    $u['history'] = array_slice($u['history'], -400);
                }
                $u['day'] = $day;
                $u['day_usd'] = 0.0;
                $u['day_calls'] = 0;
            }
            if (($u['month'] ?? '') !== $month) {
                $u['month'] = $month;
                $u['month_usd'] = 0.0;
                $u['month_calls'] = 0;
            }
            $u['day_usd'] = round($u['day_usd'] + $usd, 6);
            $u['month_usd'] = round($u['month_usd'] + $usd, 6);
            $u['day_calls']++;
            $u['month_calls']++;
            return $u;
        });
    }

    /** May a call costing up to $reserve start? Checks the news budget, then the app's global limits. */
    public static function canSpend(float $reserve, int $now, bool $countGlobal = true): string
    {
        $u = self::usage($now);
        if ($u['day'] + $reserve > $u['day_cap']) {
            return 'news_budget_day';
        }
        if ($u['month'] + $reserve > $u['month_cap']) {
            return 'news_budget_month';
        }
        if ($countGlobal) {
            $lim = Limits::checkAndCount($reserve);
            if (!$lim['ok']) {
                return (string) ($lim['error'] ?? 'budget');
            }
        }
        return '';
    }

    /** One structured AI call under both budgets. Returns data or ['_error' => code]. */
    public static function ai(array $params, array $schema, string $kind, float $reserve, int $now): array
    {
        if (app_api_key() === '') {
            return ['_error' => 'api_not_configured'];
        }
        $why = self::canSpend($reserve, $now);
        if ($why !== '') {
            return ['_error' => $why];
        }
        require_once APP_DIR . '/vendor/autoload.php';
        require_once APP_DIR . '/lib/AiCall.php';
        if (!preg_match('/^claude-(opus|sonnet|fable|mythos)/', (string) $params['model'])) {
            unset($params['fallbacks'], $params['betas']);
        }
        $r = AiCall::jsonTry($params, $schema, $kind);
        $usd = (float) ($r['_meta']['usd'] ?? 0);
        if ($usd > 0 || !isset($r['_error'])) {
            self::recordUsage($usd, $now);
        }
        return $r;
    }

    private static function params(string $model, string $system, string $user, int $maxTokens): array
    {
        require_once APP_DIR . '/vendor/autoload.php';
        require_once APP_DIR . '/lib/AiCall.php';
        $p = AiCall::base($system, self::cfg()['effort']);
        $p['model'] = $model;
        $p['maxTokens'] = $maxTokens;
        $p['messages'] = [['role' => 'user', 'content' => $user]];
        return $p;
    }

    /** Rough worst-case reserve for a call (USD), from the configured prices. */
    private static function reserve(string $model, int $in, int $out): float
    {
        return Limits::costUsd($model, $in, $out, 0, 0) * 1.3 + 0.002;
    }

    // ------------------------------------------------------------------ scheduling (called by the cron script every ~10 minutes)
    /** What is due now: ['morning'] / ['breaking'] / [] — no side effects. */
    public static function due(int $now): array
    {
        $c = self::cfg();
        if (!$c['enabled']) {
            return [];
        }
        $out = [];
        $st = self::state();
        $today = self::localDate($now);
        $m = (($st['morning']['date'] ?? '') === $today) ? $st['morning'] : ['status' => 'pending', 'attempts' => 0];
        if (($m['status'] ?? '') === 'running' && $now - (int) ($m['last_try'] ?? 0) > 1200) {
            $m['status'] = 'error';                         // a run that died (host killed it): try again
        }
        $start = self::at($now, $c['collect']);
        $cutoff = $start + $c['cutoff_hours'] * 3600;
        if ($now >= $start && $now < $cutoff) {
            $wantRetry = in_array($m['status'], ['pending', 'error'], true)
                || ($m['status'] === 'partial' && $c['ai'] && (int) ($m['attempts'] ?? 0) < self::MAX_MORNING_ATTEMPTS);
            if ($wantRetry && (int) ($m['attempts'] ?? 0) < self::MAX_MORNING_ATTEMPTS && $now >= (int) ($m['next_try'] ?? 0)) {
                $out[] = 'morning';
            }
        }
        $h = (int) (new DateTimeImmutable('@' . $now))->setTimezone(self::tz())->format('G');
        if ($c['breaking'] && $h >= $c['breaking_hours'][0] && $h < $c['breaking_hours'][1]
            && $now - (int) ($st['breaking_at'] ?? 0) >= $c['breaking_minutes'] * 60 - 30
            && !in_array('morning', $out, true) && $now >= self::at($now, $c['ready_by'])) {
            $out[] = 'breaking';
        }
        return $out;
    }

    /**
     * Entry point of the cron script. Runs what is due under a non-blocking lock so two runs never overlap.
     * @return array log lines (metadata only)
     */
    public static function cron(int $now, array $opt = []): array
    {
        $lock = @fopen(self::dir() . '/cron.lock', 'c');
        if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
            return ['skip: another run is in progress'];
        }
        @set_time_limit(900);
        $log = [];
        try {
            $due = !empty($opt['force']) ? ['morning'] : self::due($now);
            if (!empty($opt['breaking'])) {
                $due[] = 'breaking';
            }
            if (!$due) {
                $log[] = 'nothing due';
            }
            foreach (array_unique($due) as $job) {
                $r = $job === 'morning' ? self::runMorning($now, !empty($opt['force'])) : self::runBreaking($now, false);
                $log[] = $job . ': ' . json_encode($r, JSON_UNESCAPED_SLASHES);
            }
            if (in_array('morning', $due, true)) {
                $log[] = 'pruned: ' . self::prune($now);
            }
        } catch (\Throwable $e) {
            $log[] = 'error: ' . get_class($e);
            error_log('news cron: ' . get_class($e) . ' ' . $e->getMessage());
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
        return $log;
    }

    // ------------------------------------------------------------------ the morning edition
    public static function runMorning(int $now, bool $force = false): array
    {
        $c = self::cfg();
        $tz = self::tz();
        $date = self::localDate($now);
        $st = self::state();
        $m = (($st['morning']['date'] ?? '') === $date) ? $st['morning'] : ['date' => $date, 'status' => 'pending', 'attempts' => 0];
        $attempt = (int) ($m['attempts'] ?? 0) + 1;
        $existing = self::edition($date);

        // a partial edition (some summaries missing): only fill the gaps, no new fetch
        if (!$force && $existing && ($m['status'] ?? '') === 'partial') {
            $res = self::fillMissing($existing, $now);
            self::finishMorning($date, $res['status'], $attempt, $now, $res['err'] ?? '');
            return ['date' => $date, 'status' => $res['status'], 'filled' => $res['filled'] ?? 0];
        }

        self::setState(static function (array $s) use ($date, $attempt, $now) {
            $s['morning'] = ['date' => $date, 'status' => 'running', 'attempts' => $attempt, 'last_try' => $now, 'next_try' => 0, 'err' => ''];
            return $s;
        });

        [$items, $health] = NewsFeeds::fetchAll(NewsFeeds::sources(self::settings()));
        self::saveHealth($health, $now);
        $okFeeds = count(array_filter($health, static fn ($h) => $h['ok']));
        if (!$items || $okFeeds === 0) {
            self::finishMorning($date, 'error', $attempt, $now, 'feeds_unavailable');
            return ['date' => $date, 'status' => 'error', 'err' => 'feeds_unavailable', 'feeds_ok' => 0];
        }

        $known = self::readJson('links.json', []);
        $ranked = NewsRank::rank($items, $now, array_map(static fn ($x) => $x['k'], $known), $c['window']);
        $ranked = self::applyFocus($ranked, $c['focus']);
        $candidates = array_slice($ranked, 0, 90);
        if (!$candidates) {
            self::finishMorning($date, 'error', $attempt, $now, 'no_stories');
            return ['date' => $date, 'status' => 'error', 'err' => 'no_stories'];
        }
        $want = $c['top'] + $c['extra'];
        $usdStart = self::usage($now)['day'];

        // 1. choose and categorise (cheap model; heuristic order when AI is off or fails)
        $chosen = [];
        $selErr = '';
        if ($c['ai']) {
            $user = NewsAi::candidateLines($candidates, $tz);
            $r = self::ai(self::params($c['m_select'], NewsAi::selectSystem($want), $user, 6000), NewsAi::selectSchema(), 'news_select',
                self::reserve($c['m_select'], (int) (mb_strlen($user) / 3) + 1500, 6000), $now);
            if (!isset($r['_error'])) {
                $byKey = array_column($candidates, null, 'key');
                foreach ((array) ($r['selected'] ?? []) as $x) {
                    $k = (string) ($x['id'] ?? '');
                    if (!isset($byKey[$k]) || isset($chosen[$k]) || !empty($x['opinion'])) {
                        continue;                       // an id that was not offered is ignored (never invented)
                    }
                    $imp = max(1, min(10, (int) ($x['importance'] ?? 5)));
                    if ($imp < 4) {
                        continue;
                    }
                    $cat = in_array($x['category'] ?? '', NewsRank::CATEGORIES, true) ? $x['category'] : $byKey[$k]['guess'];
                    $chosen[$k] = $byKey[$k] + ['cat' => $cat, 'importance' => $imp];
                }
            } else {
                $selErr = (string) $r['_error'];
            }
        }
        if (!$chosen) {
            foreach ($candidates as $cl) {
                $chosen[$cl['key']] = $cl + ['cat' => $cl['guess'], 'importance' => max(4, min(9, (int) round($cl['score'] / 3)))];
            }
        }
        $chosen = array_filter($chosen, static fn ($x) => !in_array($x['cat'], $c['cats_off'], true));
        uasort($chosen, static fn ($a, $b) => [$b['importance'], $b['score']] <=> [$a['importance'], $a['score']]);
        $chosen = array_slice($chosen, 0, $want, true);

        // 2. stories (Khmer summaries when AI is on; cached summaries are reused)
        $stories = [];
        $rank = 0;
        foreach ($chosen as $cl) {
            $stories[] = self::storyFrom($cl, ++$rank <= $c['top'], $rank);
        }
        $err = $selErr;
        if ($c['ai']) {
            [$stories, $sumErr] = self::summarise($stories, $chosen, $now);
            $err = $err ?: $sumErr;
        }
        $done = count(array_filter($stories, static fn ($s) => !empty($s['km'])));

        // 3. executive overview
        $overview = null;
        if ($c['ai'] && $done >= 3) {
            [$overview, $ovErr] = self::overview($stories, $now);
            $err = $err ?: $ovErr;
        }

        // 4. v3.4.1 photographs: the publishers' feed pictures (free; checked, resized and cached on this server)
        $stories = NewsImages::attach($stories);

        $status = !$c['ai'] ? 'headlines' : (($done === count($stories) && $overview) ? 'ok' : 'partial');
        $edition = [
            'v' => self::VERSION,
            'date' => $date,
            'tz' => $c['tz'],
            'generated_at' => $now,
            'updated_at' => $now,
            'status' => $status,
            'ai' => $c['ai'],
            'stories' => $stories,
            'overview' => $overview,
            'sources_ok' => $okFeeds,
            'sources_total' => count($health),
            'items_read' => count($items),
            'clusters' => count($ranked),
            'usd' => round(self::usage($now)['day'] - $usdStart, 4),
            'models' => $c['ai'] ? ['select' => $c['m_select'], 'summary' => $c['m_summary'], 'overview' => $c['m_overview']] : [],
        ];
        self::writeJson('editions/' . $date . '.json', $edition);
        self::rememberLinks($stories, $now);
        $stateStatus = $status === 'headlines' ? 'done' : ($status === 'ok' ? 'done' : 'partial');
        self::finishMorning($date, $stateStatus, $attempt, $now, $err);
        return ['date' => $date, 'status' => $status, 'stories' => count($stories), 'summarised' => $done, 'feeds_ok' => $okFeeds, 'err' => $err];
    }

    /** Retry only the summaries / overview missing from a partial edition. */
    private static function fillMissing(array $e, int $now): array
    {
        $byKey = [];
        foreach ($e['stories'] as $s) {
            $byKey[$s['id']] = self::clusterOf($s);
        }
        $before = count(array_filter($e['stories'], static fn ($s) => !empty($s['km'])));
        [$e['stories'], $err] = self::summarise($e['stories'], $byKey, $now);
        $done = count(array_filter($e['stories'], static fn ($s) => !empty($s['km'])));
        if (!$e['overview'] && $done >= 3) {
            [$e['overview'], $ovErr] = self::overview($e['stories'], $now);
            $err = $err ?: $ovErr;
        }
        $e['status'] = ($done === count($e['stories']) && $e['overview']) ? 'ok' : 'partial';
        $e['updated_at'] = $now;
        self::writeJson('editions/' . $e['date'] . '.json', $e);
        return ['status' => $e['status'] === 'ok' ? 'done' : 'partial', 'filled' => $done - $before, 'err' => $err];
    }

    private static function finishMorning(string $date, string $status, int $attempt, int $now, string $err): void
    {
        $gap = min(60, 10 * (2 ** max(0, $attempt - 1)));      // 10, 20, 40, 60, 60… minutes
        self::setState(static function (array $s) use ($date, $status, $attempt, $now, $err, $gap) {
            $s['morning'] = [
                'date' => $date, 'status' => $status, 'attempts' => $attempt, 'last_try' => $now,
                'next_try' => in_array($status, ['error', 'partial'], true) ? $now + $gap * 60 - 30 : 0,
                'err' => $err, 'finished_at' => $now,
            ];
            return $s;
        });
    }

    /** A stored story from a cluster. Links, outlets and dates come from the feeds, never from the model. */
    private static function storyFrom(array $cl, bool $top, int $rank): array
    {
        $sources = [];
        foreach (array_slice($cl['items'], 0, 6) as $i => $it) {
            $sources[] = ['n' => $i + 1, 'src' => $it['src'], 'name' => $it['source'], 'title' => $it['title'], 'link' => $it['link'],
                'ts' => (int) $it['ts'], 'snippet' => mb_substr((string) $it['snippet'], 0, 700), 'tier' => (int) $it['tier'], 'region' => $it['region']];
        }
        return [
            'id' => $cl['key'],
            'cat' => $cl['cat'],
            'importance' => (int) $cl['importance'],
            'rank' => $rank,
            'top' => $top,
            'title' => $cl['items'][0]['title'],
            'sources' => $sources,
            'outlets' => count($cl['sources']),
            'first_ts' => (int) $cl['first_ts'],
            'last_ts' => (int) $cl['last_ts'],
            'km' => null,
            'model' => '',
            // v3.4.1: the publishers' own feed pictures for this story (resolved by NewsImages::attach, never stored)
            '_img' => array_values(array_map(static fn ($it) => ['url' => $it['img'], 'name' => $it['source'], 'link' => $it['link']],
                array_filter(array_slice($cl['items'], 0, 6), static fn ($it) => !empty($it['img'])))),
        ];
    }

    /** Rebuild the cluster shape (for prompts) from a stored story. */
    private static function clusterOf(array $s): array
    {
        $items = array_map(static fn ($x) => ['src' => $x['src'], 'source' => $x['name'], 'title' => $x['title'], 'link' => $x['link'], 'ts' => $x['ts'], 'snippet' => $x['snippet'] ?? '', 'tier' => $x['tier'] ?? 2, 'region' => $x['region'] ?? 'world'], $s['sources']);
        return ['key' => $s['id'], 'items' => $items, 'sources' => array_values(array_unique(array_column($items, 'src'))), 'first_ts' => $s['first_ts'], 'last_ts' => $s['last_ts']];
    }

    /** Signature of the items behind a summary: a cached summary is reused while no new outlet joined. */
    private static function sig(array $cl): string
    {
        $links = array_map(static fn ($x) => $x['link'], array_slice($cl['items'], 0, 6));
        sort($links);
        return substr(hash('sha256', implode("\n", $links)), 0, 16);
    }

    /**
     * Fill in 'km' for stories that lack it: from the cache when the same items were summarised before, otherwise
     * by batches of 4 stories per call. @return array{0: array, 1: string}
     */
    private static function summarise(array $stories, array $clusters, int $now): array
    {
        $c = self::cfg();
        $tz = self::tz();
        $cache = self::readJson('cache.json', []);
        $todo = [];
        foreach ($stories as $i => $s) {
            if (!empty($s['km'])) {
                continue;
            }
            $cl = $clusters[$s['id']] ?? self::clusterOf($s);
            $hit = $cache[$s['id']] ?? null;
            if ($hit && ($hit['sig'] ?? '') === self::sig($cl) && !empty($hit['km'])) {
                $stories[$i]['km'] = $hit['km'];
                $stories[$i]['model'] = (string) ($hit['model'] ?? '');
                $stories[$i]['cached'] = true;
                continue;
            }
            $todo[$i] = $cl;
        }
        $err = '';
        foreach (array_chunk($todo, 4, true) as $batch) {
            $block = NewsAi::storiesBlock(array_values($batch), $tz);
            $maxOut = 3500 * count($batch) + 2000;
            $r = self::ai(self::params($c['m_summary'], NewsAi::summarySystem(), "Summarise each story below.\n" . $block, min(32000, $maxOut)),
                NewsAi::summarySchema(), 'news_summary', self::reserve($c['m_summary'], (int) (mb_strlen($block) / 2.5) + 2500, $maxOut), $now);
            if (isset($r['_error'])) {
                $err = (string) $r['_error'];
                if (str_starts_with($err, 'news_budget') || str_starts_with($err, 'budget') || $err === 'rate_day') {
                    break;                                  // out of budget: stop, keep what we have
                }
                continue;
            }
            $byId = [];
            foreach ((array) ($r['stories'] ?? []) as $x) {
                $byId[(string) ($x['id'] ?? '')] = $x;
            }
            foreach ($batch as $i => $cl) {
                $x = $byId[$cl['key']] ?? null;
                $km = $x ? NewsAi::cleanStory($x, min(6, count($cl['items']))) : null;
                if (!$km) {
                    continue;
                }
                $stories[$i]['km'] = $km;
                $stories[$i]['model'] = (string) ($r['_meta']['model'] ?? $c['m_summary']);
                $cache[$cl['key']] = ['sig' => self::sig($cl), 'km' => $km, 'model' => $stories[$i]['model'], 'ts' => $now];
            }
        }
        // the cache keeps four days
        $cache = array_filter($cache, static fn ($x) => ($x['ts'] ?? 0) > $now - 4 * 86400);
        self::writeJson('cache.json', $cache);
        return [$stories, $err];
    }

    /** @return array{0: ?array, 1: string} */
    private static function overview(array $stories, int $now): array
    {
        $c = self::cfg();
        $input = NewsAi::overviewInput($stories, self::tz());
        $r = self::ai(self::params($c['m_overview'], NewsAi::overviewSystem(), "Write today's executive overview from these stories.\n" . $input, 8000),
            NewsAi::overviewSchema(), 'news_overview', self::reserve($c['m_overview'], (int) (mb_strlen($input) / 2.5) + 2000, 8000), $now);
        if (isset($r['_error'])) {
            return [null, (string) $r['_error']];
        }
        $ids = array_column(array_filter($stories, static fn ($s) => !empty($s['km'])), 'id');
        $keep = static fn ($list) => array_values(array_intersect(array_map('strval', (array) $list), $ids));
        $points = static function ($list) use ($keep) {
            $out = [];
            foreach ((array) $list as $p) {
                $t = NewsAi::s($p['text'] ?? '', 800);
                $pi = $keep($p['ids'] ?? []);
                if ($t !== '' && $pi) {                     // a point must come from at least one real story
                    $out[] = ['text' => $t, 'ids' => $pi] + (isset($p['when']) ? ['when' => NewsAi::s($p['when'], 80)] : []);
                }
            }
            return array_slice($out, 0, 6);
        };
        $lead = in_array((string) ($r['lead_id'] ?? ''), $ids, true) ? (string) $r['lead_id'] : ($ids[0] ?? '');
        $ov = [
            'lead_id' => $lead,
            'lead' => NewsAi::s($r['lead_km'] ?? '', 2000),
            'key_ids' => array_slice($keep($r['key_ids'] ?? []), 0, 5),
            'overnight' => $points($r['overnight'] ?? []),
            'diplomacy' => NewsAi::s($r['diplomacy_km'] ?? '', 1500),
            'economy' => NewsAi::s($r['economy_km'] ?? '', 1500),
            'risks' => NewsAi::s($r['risks_km'] ?? '', 1500),
            'cambodia' => NewsAi::s($r['cambodia_km'] ?? '', 1500),
            'watch' => $points($r['watch'] ?? []),
            'model' => (string) ($r['_meta']['model'] ?? $c['m_overview']),
        ];
        if ($ov['lead'] === '' || $lead === '') {
            return [null, 'overview_empty'];
        }
        return [$ov, ''];
    }

    /** Stories about the owner's focus countries move up (a small boost, never above clearly bigger news). */
    private static function applyFocus(array $ranked, array $focus): array
    {
        if (!$focus) {
            return $ranked;
        }
        $f = array_map('mb_strtolower', $focus);
        foreach ($ranked as &$c) {
            $text = mb_strtolower(implode(' ', array_column($c['items'], 'title')));
            foreach ($f as $w) {
                if ($w !== '' && str_contains($text, $w)) {
                    $c['score'] += 3;
                    break;
                }
            }
        }
        unset($c);
        usort($ranked, static fn ($a, $b) => $b['score'] <=> $a['score']);
        return $ranked;
    }

    private static function rememberLinks(array $stories, int $now): void
    {
        self::updateJson('links.json', static function (array $m) use ($stories, $now) {
            foreach ($stories as $s) {
                foreach ($s['sources'] as $x) {
                    $m[$x['link']] = ['k' => $s['id'], 't' => $now];
                }
            }
            return array_filter($m, static fn ($x) => ($x['t'] ?? 0) > $now - 4 * 86400);
        });
    }

    private static function saveHealth(array $health, int $now): void
    {
        self::setState(static function (array $s) use ($health, $now) {
            foreach ($health as $id => $h) {
                $prev = $s['health'][$id] ?? [];
                $s['health'][$id] = $h + ['at' => $now, 'fails' => $h['ok'] ? 0 : (int) ($prev['fails'] ?? 0) + 1, 'last_ok' => $h['ok'] ? $now : (int) ($prev['last_ok'] ?? 0)];
            }
            return $s;
        });
    }

    // ------------------------------------------------------------------ breaking news
    public static function breaking(): array
    {
        return self::readJson('breaking.json', ['items' => []]);
    }

    /**
     * Cheap check for significant new stories since the morning edition. AI only for a handful that clear the local
     * thresholds (several outlets, high score). Never touches the morning edition.
     */
    public static function runBreaking(int $now, bool $manual): array
    {
        $c = self::cfg();
        self::setState(static function (array $s) use ($now) {
            $s['breaking_at'] = $now;
            return $s;
        });
        [$items, $health] = NewsFeeds::fetchAll(NewsFeeds::sources(self::settings()));
        self::saveHealth($health, $now);
        if (!$items) {
            return ['status' => 'error', 'err' => 'feeds_unavailable'];
        }
        $date = self::localDate($now);
        $ed = self::edition($date);
        $inEdition = [];
        $edLinks = [];
        foreach ((array) ($ed['stories'] ?? []) as $s) {
            $inEdition[$s['id']] = true;
            foreach ($s['sources'] as $x) {
                $edLinks[$x['link']] = true;
            }
        }
        $known = array_map(static fn ($x) => $x['k'], self::readJson('links.json', []));
        $ranked = NewsRank::rank($items, $now, $known, 8);
        $br = self::breaking();
        if (($br['date'] ?? '') !== $date) {
            $br = ['date' => $date, 'items' => [], 'added_today' => 0];
        }
        $have = array_column($br['items'], null, 'id');
        $new = [];
        $updated = 0;
        foreach ($ranked as $cl) {
            if (isset($inEdition[$cl['key']])) {
                continue;
            }
            $linked = false;
            foreach ($cl['items'] as $it) {
                if (isset($edLinks[$it['link']])) {
                    $linked = true;
                    break;
                }
            }
            if ($linked) {
                continue;
            }
            if (isset($have[$cl['key']])) {
                if (count($cl['sources']) > (int) $have[$cl['key']]['outlets']) {
                    $s = self::storyFrom($cl + ['cat' => $have[$cl['key']]['cat'], 'importance' => $have[$cl['key']]['importance']], true, 0);
                    $s['km'] = $have[$cl['key']]['km'];
                    $s['model'] = $have[$cl['key']]['model'];
                    $s['first_seen'] = $have[$cl['key']]['first_seen'];
                    $s['updated_at'] = $now;
                    $s['state'] = 'updated';
                    if (!empty($have[$cl['key']]['image'])) {
                        $s['image'] = $have[$cl['key']]['image'];
                    }
                    [$s] = NewsImages::attach([$s], 15);
                    $have[$cl['key']] = $s;
                    $updated++;
                }
                continue;
            }
            // local thresholds: at least 3 outlets and a high score (or a strong Cambodia/ASEAN signal with 2 outlets)
            if ((count($cl['sources']) >= 3 && $cl['score'] >= 11) || ($cl['guess'] === 'cambodia' && count($cl['sources']) >= 2 && $cl['score'] >= 12)) {
                $new[] = $cl;
            }
            if (count($new) >= 5) {
                break;
            }
        }
        $room = max(0, $c['breaking_max'] - (int) ($br['added_today'] ?? 0));
        $added = 0;
        if ($new && $room > 0) {
            $pick = [];
            if ($c['ai']) {
                $user = NewsAi::candidateLines($new, self::tz());
                $r = self::ai(self::params($c['m_select'], NewsAi::selectSystem(3) . "\nThis is a breaking-news check during the day: choose a story only if it is genuinely significant now (importance 8 or more).", $user, 3000),
                    NewsAi::selectSchema(), 'news_breaking_select', self::reserve($c['m_select'], 2500, 3000), $now);
                if (!isset($r['_error'])) {
                    $byKey = array_column($new, null, 'key');
                    foreach ((array) ($r['selected'] ?? []) as $x) {
                        $k = (string) ($x['id'] ?? '');
                        if (isset($byKey[$k]) && (int) ($x['importance'] ?? 0) >= 8 && empty($x['opinion'])) {
                            $pick[$k] = $byKey[$k] + ['cat' => in_array($x['category'] ?? '', NewsRank::CATEGORIES, true) ? $x['category'] : $byKey[$k]['guess'], 'importance' => (int) $x['importance']];
                        }
                    }
                }
            } else {
                foreach (array_slice($new, 0, 2) as $cl) {
                    $pick[$cl['key']] = $cl + ['cat' => $cl['guess'], 'importance' => 8];
                }
            }
            $pick = array_slice($pick, 0, min(2, $room), true);
            $stories = [];
            foreach ($pick as $cl) {
                $s = self::storyFrom($cl, true, 0);
                $s['first_seen'] = $now;
                $s['updated_at'] = $now;
                $s['state'] = 'new';
                $stories[] = $s;
            }
            if ($stories && $c['ai']) {
                [$stories] = self::summarise($stories, $pick, $now);
            }
            $stories = NewsImages::attach($stories, 20);
            foreach ($stories as $s) {
                $have[$s['id']] = $s;
                $added++;
            }
        }
        // older entries become "previous"
        foreach ($have as $k => $s) {
            if (($s['state'] ?? '') !== 'previous' && $now - (int) ($s['updated_at'] ?? $now) >= 3 * 3600) {
                $have[$k]['state'] = 'previous';
            }
        }
        $list = array_values($have);
        usort($list, static fn ($a, $b) => ($b['updated_at'] ?? 0) <=> ($a['updated_at'] ?? 0));
        $br['items'] = array_slice($list, 0, 20);
        $br['added_today'] = (int) ($br['added_today'] ?? 0) + $added;
        $br['checked_at'] = $now;
        self::writeJson('breaking.json', $br);
        if ($added) {
            self::rememberLinks(array_slice($br['items'], 0, $added), $now);
        }
        return ['status' => 'ok', 'new' => $added, 'updated' => $updated, 'candidates' => count($new), 'manual' => $manual];
    }

    // ------------------------------------------------------------------ archive
    /** Search stored editions (metadata + Khmer text + original headlines). Filters: cat, country, from, to. */
    public static function search(string $q, array $f = [], int $limit = 60): array
    {
        $q = mb_strtolower(trim($q));
        $terms = array_values(array_filter(preg_split('/\s+/u', $q) ?: [], static fn ($x) => $x !== ''));
        $out = [];
        foreach (self::dates() as $d) {
            if (!empty($f['from']) && $d < $f['from']) {
                continue;
            }
            if (!empty($f['to']) && $d > $f['to']) {
                continue;
            }
            $e = self::edition($d);
            foreach ((array) ($e['stories'] ?? []) as $s) {
                if (!empty($f['cat']) && $s['cat'] !== $f['cat']) {
                    continue;
                }
                if (!empty($f['country'])) {
                    $cs = array_map('mb_strtolower', array_merge((array) ($s['km']['countries_en'] ?? []), (array) ($s['km']['countries'] ?? [])));
                    $want = mb_strtolower((string) $f['country']);
                    if (!array_filter($cs, static fn ($x) => str_contains($x, $want))) {
                        continue;
                    }
                }
                $hay = mb_strtolower(implode(' ', [
                    $s['title'], $s['km']['headline'] ?? '', $s['km']['quick'] ?? '', implode(' ', (array) ($s['km']['tags'] ?? [])),
                    implode(' ', (array) ($s['km']['countries'] ?? [])), implode(' ', (array) ($s['km']['countries_en'] ?? [])), implode(' ', array_column($s['sources'], 'name')),
                ]));
                $ok = true;
                foreach ($terms as $t) {
                    if (!str_contains($hay, $t) && !str_contains(str_replace(' ', '', $hay), str_replace(' ', '', $t))) {
                        $ok = false;
                        break;
                    }
                }
                if ($ok) {
                    $out[] = ['date' => $d, 'id' => $s['id'], 'cat' => $s['cat'], 'title' => $s['title'], 'headline' => $s['km']['headline'] ?? '',
                        'quick' => mb_substr((string) ($s['km']['quick'] ?? ''), 0, 300), 'outlets' => $s['outlets'], 'last_ts' => $s['last_ts'], 'tags' => $s['km']['tags'] ?? [], 'img' => (string) ($s['image']['id'] ?? '')];
                    if (count($out) >= $limit) {
                        return $out;
                    }
                }
            }
        }
        return $out;
    }

    /** Remove editions older than the retention period (and stale temporary files). */
    public static function prune(int $now): int
    {
        $keep = self::cfg()['retention'];
        $min = self::localDate($now - $keep * 86400);
        $n = 0;
        foreach (self::dates() as $d) {
            if ($d < $min && @unlink(self::dir('editions') . '/' . $d . '.json')) {
                $n++;
            }
        }
        foreach (glob(self::dir() . '/{,editions/}*.tmp*', GLOB_BRACE) ?: [] as $f) {
            if (filemtime($f) < $now - 3600) {
                @unlink($f);
            }
        }
        // v3.4.1: pictures only as long as an edition kept in the archive uses them
        $ids = [];
        foreach (self::dates() as $d) {
            foreach ((self::edition($d)['stories'] ?? []) as $st) {
                if (!empty($st['image']['id'])) {
                    $ids[] = (string) $st['image']['id'];
                }
            }
        }
        NewsImages::prune($ids, $now);
        return $n;
    }

    // ------------------------------------------------------------------ article text for "Ask AI" (SSRF-safe)
    /**
     * The readable paragraphs of an article, only when: the link came from a configured feed, the outlet is not
     * headline-only, the host belongs to that outlet's own domain and resolves to a public address.
     */
    public static function articleText(array $source): string
    {
        if (!self::cfg()['article_fetch']) {
            return '';
        }
        $src = null;
        foreach (NewsFeeds::sources(self::settings()) as $s) {
            if ($s['id'] === ($source['src'] ?? '')) {
                $src = $s;
            }
        }
        if (!$src || !empty($src['headline_only'])) {
            return '';
        }
        $url = (string) ($source['link'] ?? '');
        if (!NewsFeeds::urlAllowed($url)) {
            return '';
        }
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        $feedHost = strtolower((string) parse_url((string) $src['url'], PHP_URL_HOST));
        if (self::baseDomain($host) !== self::baseDomain($feedHost)) {
            return '';
        }
        $test = getenv('APP_ENV') === 'test';
        $ip = $test ? '' : (string) gethostbyname($host);
        if (!$test && (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE))) {
            return '';
        }
        $ch = curl_init($url);
        $opts = [
            CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_TIMEOUT => 12,
            CURLOPT_USERAGENT => NewsFeeds::UA, CURLOPT_ENCODING => '',
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | ($test ? CURLPROTO_HTTP : 0),
            CURLOPT_NOPROGRESS => false, CURLOPT_PROGRESSFUNCTION => static fn ($c, $t, $d) => $d > 2_000_000 ? 1 : 0,
        ];
        if (!$test) {
            $port = (int) (parse_url($url, PHP_URL_PORT) ?: 443);
            $opts[CURLOPT_RESOLVE] = [$host . ':' . $port . ':' . $ip];   // pin the checked address
        }
        curl_setopt_array($ch, $opts);
        $html = (string) curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        if ($code !== 200 || $html === '') {
            return '';
        }
        $html = preg_replace('#<(script|style|nav|header|footer|aside|form|noscript|svg|figure)[^>]*>.*?</\1>#is', ' ', $html) ?? '';
        preg_match_all('#<p[^>]*>(.*?)</p>#is', $html, $m);
        $paras = [];
        foreach ($m[1] as $p) {
            $t = NewsFeeds::text($p, 1500);
            if (mb_strlen($t) >= 60) {
                $paras[] = $t;
            }
        }
        return mb_substr(implode("\n", $paras), 0, 12000);
    }

    public static function baseDomainOf(string $host): string
    {
        return self::baseDomain($host);
    }

    private static function baseDomain(string $host): string
    {
        $parts = explode('.', $host);
        $n = count($parts);
        if ($n >= 3 && in_array($parts[$n - 2], ['co', 'com', 'gov', 'org', 'net', 'ac'], true) && strlen($parts[$n - 1]) === 2) {
            return implode('.', array_slice($parts, -3));
        }
        return implode('.', array_slice($parts, -2));
    }

    // ------------------------------------------------------------------ cost estimate (shown before enabling AI)
    /**
     * Estimated cost per day/month from the configured models and prices. Token counts are planning figures for
     * Khmer output (Khmer uses several times more tokens per word than English) and include adaptive thinking at
     * low effort; real use is shown in the app and should be compared after the first week.
     */
    public static function estimate(): array
    {
        $c = self::cfg();
        $stories = $c['top'] + $c['extra'];
        $batches = (int) ceil($stories / 4);
        $calls = [
            ['step' => 'select', 'model' => $c['m_select'], 'n' => 1, 'in' => 9000, 'out' => 3000],
            ['step' => 'summary', 'model' => $c['m_summary'], 'n' => $batches, 'in' => 3800, 'out' => 9500],
            ['step' => 'overview', 'model' => $c['m_overview'], 'n' => 1, 'in' => 14000, 'out' => 4500],
        ];
        if ($c['breaking']) {
            $calls[] = ['step' => 'breaking_select', 'model' => $c['m_select'], 'n' => 4, 'in' => 2200, 'out' => 800];
            $calls[] = ['step' => 'breaking_summary', 'model' => $c['m_summary'], 'n' => 2, 'in' => 2500, 'out' => 4500];
        }
        $calls[] = ['step' => 'ask (5 questions)', 'model' => $c['m_ask'], 'n' => 5, 'in' => 6000, 'out' => 2500];
        $day = 0.0;
        foreach ($calls as &$x) {
            $x['usd'] = round(Limits::costUsd($x['model'], $x['in'], $x['out'], 0, 0) * $x['n'], 4);
            $day += $x['usd'];
        }
        unset($x);
        $alt = [];
        foreach (['economy' => ['claude-haiku-5-5', 'claude-haiku-5-5'], 'standard' => ['claude-haiku-5-5', 'claude-sonnet-5-5'], 'premium' => ['claude-haiku-5-5', 'claude-opus-5-5']] as $name => [$sel, $sum]) {
            $d = Limits::costUsd($sel, 9000, 3000, 0, 0) + $batches * Limits::costUsd($sum, 3800, 9500, 0, 0) + Limits::costUsd($sum, 14000, 4500, 0, 0)
                + 5 * Limits::costUsd($sum, 6000, 2500, 0, 0);
            $alt[$name] = ['select' => $sel, 'summary' => $sum, 'day' => round($d, 2), 'month' => round($d * 30.5, 2)];
        }
        return ['stories' => $stories, 'calls' => $calls, 'day' => round($day, 2), 'month' => round($day * 30.5, 2), 'tiers' => $alt,
            'caps' => ['day' => $c['day_cap'], 'month' => $c['month_cap']]];
    }

    /** Public status for the app (no secrets). */
    public static function status(int $now): array
    {
        $c = self::cfg();
        $st = self::state();
        $today = self::localDate($now);
        $m = (($st['morning']['date'] ?? '') === $today) ? $st['morning'] : ['status' => $now >= self::at($now, $c['collect']) ? 'pending' : 'waiting'];
        $health = [];
        foreach (NewsFeeds::sources(self::settings()) as $s) {
            $h = $st['health'][$s['id']] ?? null;
            $health[] = ['id' => $s['id'], 'name' => $s['name'], 'ok' => $h ? (bool) $h['ok'] : null, 'at' => $h['at'] ?? 0, 'items' => $h['items'] ?? 0, 'fails' => $h['fails'] ?? 0, 'headline_only' => !empty($s['headline_only'])];
        }
        $all = [];
        foreach (NewsFeeds::sources([]) as $s) {
            $all[] = ['id' => $s['id'], 'name' => $s['name']];
        }
        return [
            'enabled' => $c['enabled'], 'ai' => $c['ai'], 'breaking' => $c['breaking'], 'tz' => $c['tz'],
            'collect' => $c['collect'], 'ready_by' => $c['ready_by'], 'today' => $today,
            'morning' => ['status' => $m['status'] ?? 'waiting', 'attempts' => (int) ($m['attempts'] ?? 0), 'next_try' => (int) ($m['next_try'] ?? 0), 'err' => (string) ($m['err'] ?? ''), 'finished_at' => (int) ($m['finished_at'] ?? 0)],
            'next' => self::nextBriefing($now), 'breaking_at' => (int) ($st['breaking_at'] ?? 0),
            'usage' => self::usage($now), 'health' => $health, 'all_sources' => $all,
            'settings' => [
                'collect_time' => $c['collect'], 'story_count' => $c['top'], 'extra_count' => $c['extra'], 'categories_off' => $c['cats_off'],
                'sources_off' => array_values((array) (self::settings()['sources_off'] ?? [])), 'focus_countries' => $c['focus'],
                'breaking' => (self::settings()['breaking'] ?? true) !== false, 'retention_days' => $c['retention'],
                'daily_budget' => $c['day_cap'], 'monthly_budget' => $c['month_cap'],
                'config_daily_budget' => (float) (app_config()['news_daily_budget_usd'] ?? 1.5), 'config_monthly_budget' => (float) (app_config()['news_monthly_budget_usd'] ?? 30),
            ],
            'models' => ['select' => $c['m_select'], 'summary' => $c['m_summary'], 'overview' => $c['m_overview'], 'ask' => $c['m_ask']],
        ];
    }

    // ------------------------------------------------------------------ Ask AI about a story
    public static function findStory(string $date, string $id): ?array
    {
        $e = self::edition($date);
        foreach ((array) ($e['stories'] ?? []) as $s) {
            if ($s['id'] === $id) {
                return $s;
            }
        }
        $br = self::breaking();
        foreach ((array) ($br['items'] ?? []) as $s) {
            if ($s['id'] === $id) {
                return $s;
            }
        }
        return null;
    }

    /** @return array answer or ['_error'=>…] */
    public static function ask(array $story, string $question, array $history, int $now): array
    {
        $c = self::cfg();
        if (!$c['ai']) {
            return ['_error' => 'news_ai_off'];
        }
        $tz = self::tz();
        $src = '';
        $fetched = 0;
        foreach ($story['sources'] as $x) {
            $when = $x['ts'] ? (new DateTimeImmutable('@' . $x['ts']))->setTimezone($tz)->format('Y-m-d H:i') : 'time not given';
            $src .= "\n[" . $x['n'] . '] ' . $x['name'] . ' | ' . $when . "\nHeadline: " . NewsAi::line($x['title']) . (($x['snippet'] ?? '') !== '' ? "\nDescription: " . NewsAi::line($x['snippet']) : '');
            if ($fetched < 2) {
                $t = self::articleText($x);
                if ($t !== '') {
                    $src .= "\n<article n=\"" . $x['n'] . "\">\n" . str_replace(['<', '>'], ['‹', '›'], $t) . "\n</article>";
                    $fetched++;
                }
            }
        }
        $km = $story['km'] ?? [];
        $brief = "Story in the briefing:\n" . ($km ? ($km['headline'] . "\n" . $km['quick'] . "\n" . $km['detail']) : $story['title']);
        $hist = '';
        foreach (array_slice($history, -4) as $h) {
            $hist .= "\nEarlier question: " . NewsAi::s($h['q'] ?? '', 600) . "\nEarlier answer: " . NewsAi::s($h['a'] ?? '', 2500);
        }
        $user = $brief . "\n<sources>" . $src . "\n</sources>" . ($hist !== '' ? "\n<earlier>" . $hist . "\n</earlier>" : '') . "\nQuestion: " . $question;
        $r = self::ai(self::params($c['m_ask'], NewsAi::askSystem(), $user, 6000), NewsAi::askSchema(), 'news_ask',
            self::reserve($c['m_ask'], (int) (mb_strlen($user) / 2.5) + 2000, 6000), $now);
        if (isset($r['_error'])) {
            return $r;
        }
        $n = count($story['sources']);
        return [
            'answer' => NewsAi::s($r['answer_km'] ?? '', 12000),
            'refs' => array_values(array_unique(array_filter(array_map('intval', (array) ($r['refs'] ?? [])), static fn ($x) => $x >= 1 && $x <= $n))),
            'uncertainty' => NewsAi::s($r['uncertainty_km'] ?? '', 1500),
            'articles' => $fetched,
            'usd' => (float) ($r['_meta']['usd'] ?? 0),
        ];
    }
}
