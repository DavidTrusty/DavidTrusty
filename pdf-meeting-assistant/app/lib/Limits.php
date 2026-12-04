<?php
declare(strict_types=1);

/**
 * Rate limiting and spending protection. Stores only counters and costs —
 * never document text.
 */
final class Limits
{
    /** Worst-case cost reserved before a request (USD). */
    public const RESERVE_USD = 0.12;

    /** @return array{ok:bool, error?:string, retry_after?:int} */
    public static function checkAndCount(float $reserve = self::RESERVE_USD): array
    {
        $cfg = app_config();
        $now = time();
        $day = gmdate('Y-m-d');
        $month = gmdate('Y-m');
        $result = ['ok' => true];

        Store::update('usage.json', static function (array $u) use ($cfg, $now, $day, $month, $reserve, &$result) {
            $u['minute'] = array_values(array_filter($u['minute'] ?? [], static fn ($t) => $t > $now - 60));
            if (($u['day'] ?? '') !== $day) {
                $u['day'] = $day;
                $u['day_requests'] = 0;
                $u['day_cost'] = 0.0;
            }
            if (($u['month'] ?? '') !== $month) {
                $u['month'] = $month;
                $u['month_cost'] = 0.0;
                $u['month_requests'] = 0;
            }
            if (count($u['minute']) >= (int) $cfg['max_requests_per_minute']) {
                $result = ['ok' => false, 'error' => 'rate_minute', 'retry_after' => 60 - ($now - min($u['minute']))];
                return $u;
            }
            if ($u['day_requests'] >= (int) $cfg['max_requests_per_day']) {
                $result = ['ok' => false, 'error' => 'rate_day'];
                return $u;
            }
            if ($u['day_cost'] + $reserve > (float) $cfg['daily_budget_usd']) {
                $result = ['ok' => false, 'error' => 'budget_day'];
                return $u;
            }
            if ($u['month_cost'] + $reserve > (float) $cfg['monthly_budget_usd']) {
                $result = ['ok' => false, 'error' => 'budget_month'];
                return $u;
            }
            $u['minute'][] = $now;
            $u['day_requests']++;
            $u['month_requests'] = ($u['month_requests'] ?? 0) + 1;
            return $u;
        });
        return $result;
    }

    public static function recordCost(float $usd): void
    {
        if ($usd <= 0) {
            return;
        }
        $day = gmdate('Y-m-d');
        $month = gmdate('Y-m');
        Store::update('usage.json', static function (array $u) use ($usd, $day, $month) {
            if (($u['day'] ?? '') === $day) {
                $u['day_cost'] = round(($u['day_cost'] ?? 0) + $usd, 6);
            }
            if (($u['month'] ?? '') === $month) {
                $u['month_cost'] = round(($u['month_cost'] ?? 0) + $usd, 6);
            }
            return $u;
        });
    }

    public static function summary(): array
    {
        $u = Store::read('usage.json');
        $cfg = app_config();
        return [
            'day_cost' => ($u['day'] ?? '') === gmdate('Y-m-d') ? (float) ($u['day_cost'] ?? 0) : 0.0,
            'month_cost' => ($u['month'] ?? '') === gmdate('Y-m') ? (float) ($u['month_cost'] ?? 0) : 0.0,
            'day_requests' => ($u['day'] ?? '') === gmdate('Y-m-d') ? (int) ($u['day_requests'] ?? 0) : 0,
            'daily_budget' => (float) $cfg['daily_budget_usd'],
            'monthly_budget' => (float) $cfg['monthly_budget_usd'],
        ];
    }

    public static function costUsd(string $model, int $in, int $out, int $cacheWrite, int $cacheRead): float
    {
        $p = app_config()['pricing'][$model] ?? app_config()['pricing']['claude-opus-5-5'] ?? ['input' => 5, 'output' => 25, 'cache_write' => 6.25, 'cache_read' => 0.5];
        return ($in * $p['input'] + $out * $p['output'] + $cacheWrite * $p['cache_write'] + $cacheRead * $p['cache_read']) / 1_000_000;
    }

    /** Metadata-only log line (no document content, ever). */
    public static function logMeta(array $meta): void
    {
        $dir = storage_dir() . '/logs';
        if (!is_dir($dir)) {
            @mkdir($dir, 0700, true);
        }
        $allowed = ['ts', 'mode', 'status', 'model', 'ms', 'ttft_ms', 'in', 'out', 'cache_r', 'cache_w', 'usd', 'err', 'img', 'chars', 'stop'];
        $line = array_intersect_key($meta, array_flip($allowed));
        $line['ts'] = gmdate('c');
        $file = $dir . '/usage-' . gmdate('Y-m') . '.log';
        $newMonth = !is_file($file);
        @file_put_contents($file, json_encode($line) . "\n", FILE_APPEND | LOCK_EX);
        if ($newMonth) {
            self::pruneUsageLogs($dir, (int) (app_config()['usage_log_months'] ?? 24));
        }
    }

    /** v3.2 retention: keep the newest $months monthly usage logs (metadata only); 0 = keep all. */
    public static function pruneUsageLogs(string $dir, int $months): int
    {
        if ($months <= 0) {
            return 0;
        }
        $files = glob($dir . '/usage-[0-9][0-9][0-9][0-9]-[0-9][0-9].log') ?: [];
        sort($files);
        $n = 0;
        foreach (array_slice($files, 0, max(0, count($files) - $months)) as $f) {
            if (@unlink($f)) {
                $n++;
            }
        }
        return $n;
    }
}
