<?php
declare(strict_types=1);
/**
 * v3.4 Global Intelligence Centre — scheduled job. Command line only (never reachable from the web: app/ is outside
 * the public folder, and this file refuses any other SAPI).
 *
 * cPanel → Cron Jobs, every 10 minutes (one line; the paths are the host's own; STAR = the * character):
 *   STAR/10 * * * * /usr/local/bin/php /home/USER/chandydocument/app/bin/news-cron.php >/dev/null 2>&1
 *
 * Each run decides by itself what is due (morning edition from the collection time, retries, breaking-news checks)
 * and exits at once when nothing is. A lock stops two runs overlapping.
 *
 * Options (for the owner / hosting session, by hand):
 *   --status        show what is due, the last run and today's spending (no network, no cost)
 *   --check-feeds   fetch every source once and report which answer (no AI, no cost)
 *   --dry-run       fetch + filter + de-duplicate + rank and print the top stories (no AI, no cost, nothing saved)
 *   --estimate      print the cost estimate for the current settings (no network)
 *   --force         build today's morning edition now (uses AI if news_ai_enabled is on)
 *   --breaking      run a breaking-news check now
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require dirname(__DIR__) . '/bootstrap.php';
require_once APP_DIR . '/lib/News.php';

$args = array_slice($argv, 1);
$has = static fn (string $o) => in_array($o, $args, true);
$now = time();
if (getenv('APP_ENV') === 'test' && getenv('NEWS_NOW')) {
    $now = (int) getenv('NEWS_NOW');               // tests simulate the clock
}
$out = static fn ($x) => print(is_string($x) ? $x . "\n" : json_encode($x, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n");

if ($has('--estimate')) {
    $out(News::estimate());
    exit(0);
}
if ($has('--status')) {
    $s = News::status($now);
    unset($s['all_sources']);
    $s['due_now'] = News::due($now);
    $out($s);
    exit(0);
}
if ($has('--check-feeds') || $has('--dry-run')) {
    [$items, $health] = NewsFeeds::fetchAll(NewsFeeds::sources(News::settings()));
    foreach ($health as $id => $h) {
        $out(sprintf('[%s] %-12s http=%d items=%d %dms %s', $h['ok'] ? ' OK ' : 'FAIL', $id, $h['http'], $h['items'], $h['ms'], $h['err']));
    }
    if ($has('--dry-run')) {
        $ranked = NewsRank::rank($items, $now, [], News::cfg()['window']);
        $out(sprintf('%d items -> %d stories after filtering and de-duplication', count($items), count($ranked)));
        foreach (array_slice($ranked, 0, 25) as $i => $c) {
            $out(sprintf('%2d. [%5.1f %-11s %d outlets] %s', $i + 1, $c['score'], $c['guess'], count($c['sources']), $c['items'][0]['title']));
        }
    }
    exit(0);
}
if (!News::cfg()['enabled'] && !$has('--force')) {
    $out('news is switched off (news_enabled => false in app/config.php)');
    exit(0);
}
foreach (News::cron($now, ['force' => $has('--force'), 'breaking' => $has('--breaking')]) as $line) {
    $out(gmdate('c', $now) . ' ' . $line);
}
exit(0);
