<?php
declare(strict_types=1);
/**
 * POST /api/news.php — v3.4 Global Intelligence Centre. Signed-in users only, CSRF-protected JSON.
 * Reading the stored editions costs nothing. Paid steps (Ask AI, a manual breaking-news check when AI is on) go
 * through the news budget and the app's global limits. The scheduled generation is NOT reachable from here: it runs
 * only from the command line (app/bin/news-cron.php), so no web request can start or repeat it.
 */
require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/lib/News.php';

api_boot();
$req = require_post_json_csrf();
Auth::requireAuth();
session_write_close();

$now = time();
if (getenv('APP_ENV') === 'test' && getenv('NEWS_NOW')) {
    $now = (int) getenv('NEWS_NOW');
}
$action = (string) ($req['action'] ?? 'today');
$str = static function (string $k, int $max) use ($req): string {
    $v = $req[$k] ?? '';
    if (!is_string($v) || mb_strlen($v) > $max) {
        json_out(['error' => 'bad_field', 'field' => $k], 400);
    }
    return trim($v);
};
$dateOk = static fn (string $d) => (bool) preg_match('/^\d{4}-\d{2}-\d{2}$/', $d);

switch ($action) {
    case 'today': {
        $today = News::localDate($now);
        $e = News::edition($today);
        $isToday = $e !== null;
        if (!$e) {
            $e = News::latest();
        }
        $br = News::breaking();
        json_out(['edition' => $e, 'is_today' => $isToday, 'breaking' => ($br['date'] ?? '') === $today ? $br : ['items' => []], 'status' => News::status($now), 'now' => $now]);
    }
    case 'edition': {
        $d = $str('date', 10);
        if (!$dateOk($d)) {
            json_out(['error' => 'bad_field', 'field' => 'date'], 400);
        }
        $e = News::edition($d);
        json_out($e ? ['edition' => $e] : ['error' => 'not_found'], $e ? 200 : 404);
    }
    case 'dates': {
        $out = [];
        foreach (array_slice(News::dates(), 0, 400) as $d) {
            $e = News::edition($d);
            if (!$e) {
                continue;
            }
            $lead = null;
            foreach ($e['stories'] as $s) {
                if (($e['overview']['lead_id'] ?? '') === $s['id'] || $lead === null) {
                    $lead = $s;
                    if (($e['overview']['lead_id'] ?? '') === $s['id']) {
                        break;
                    }
                }
            }
            $out[] = ['date' => $d, 'status' => $e['status'], 'count' => count($e['stories']), 'generated_at' => $e['generated_at'],
                'lead' => $lead ? (($lead['km']['headline'] ?? '') ?: $lead['title']) : '',
                'img' => (string) ($lead['image']['id'] ?? ''), 'cat' => (string) ($lead['cat'] ?? '')];   // v3.4.1 visual archive
        }
        json_out(['dates' => $out]);
    }
    case 'search': {
        $q = $str('q', 200);
        $f = ['cat' => $str('cat', 20), 'country' => $str('country', 60), 'from' => $str('from', 10), 'to' => $str('to', 10)];
        if ($f['cat'] !== '' && !in_array($f['cat'], NewsRank::CATEGORIES, true)) {
            json_out(['error' => 'bad_field', 'field' => 'cat'], 400);
        }
        foreach (['from', 'to'] as $k) {
            if ($f[$k] !== '' && !$dateOk($f[$k])) {
                json_out(['error' => 'bad_field', 'field' => $k], 400);
            }
        }
        json_out(['results' => News::search($q, array_filter($f))]);
    }
    case 'status':
        json_out(['status' => News::status($now)]);
    case 'estimate':
        json_out(['estimate' => News::estimate()]);
    case 'settings': {
        $in = is_array($req['settings'] ?? null) ? $req['settings'] : [];
        News::saveSettings($in);
        json_out(['ok' => true, 'status' => News::status($now)]);
    }
    case 'refresh': {
        // manual "check for new stories": at most once every 10 minutes for everyone, so taps on several devices
        // cannot multiply feed requests or AI checks
        $c = News::cfg();
        if (!$c['enabled']) {
            json_out(['error' => 'news_off'], 409);
        }
        $last = (int) (News::state()['breaking_at'] ?? 0);
        if ($now - $last < 600) {
            $br = News::breaking();
            json_out(['ok' => true, 'skipped' => true, 'retry_after' => 600 - ($now - $last), 'breaking' => ($br['date'] ?? '') === News::localDate($now) ? $br : ['items' => []]]);
        }
        @set_time_limit(120);
        $r = News::runBreaking($now, true);
        $br = News::breaking();
        json_out(['ok' => ($r['status'] ?? '') === 'ok', 'result' => $r, 'breaking' => $br]);
    }
    case 'ask': {
        $d = $str('date', 10);
        $id = $str('id', 40);
        $q = $str('q', 2000);
        if (!$dateOk($d) || $id === '' || $q === '') {
            json_out(['error' => 'bad_request'], 400);
        }
        $story = News::findStory($d, $id);
        if (!$story) {
            json_out(['error' => 'not_found'], 404);
        }
        $hist = [];
        foreach (array_slice((array) ($req['history'] ?? []), -4) as $h) {
            if (is_array($h)) {
                $hist[] = ['q' => (string) ($h['q'] ?? ''), 'a' => (string) ($h['a'] ?? '')];
            }
        }
        @set_time_limit(180);
        $r = News::ask($story, $q, $hist, $now);
        if (isset($r['_error'])) {
            $code = (string) $r['_error'];
            json_out(['error' => $code], str_contains($code, 'budget') || str_starts_with($code, 'rate') ? 429 : ($code === 'news_ai_off' ? 409 : 502));
        }
        json_out($r + ['sources' => array_map(static fn ($x) => ['n' => $x['n'], 'name' => $x['name'], 'title' => $x['title'], 'link' => $x['link'], 'ts' => $x['ts']], $story['sources'])]);
    }
    default:
        json_out(['error' => 'bad_action'], 400);
}
