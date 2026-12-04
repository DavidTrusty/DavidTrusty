<?php
// TEST-ONLY (v3.4.1): news photographs — address rules, SSRF refusals, file checks, re-encoding, cache, prune, feed and
// page discovery, and (with a lane running) the signed-in picture endpoint. Every picture is a SYNTHETIC plain shape
// drawn here with GD; no real photograph and no outside network is used.
// Run: php tests/news-images.php [lane base, e.g. http://127.0.0.1:8340]
declare(strict_types=1);

$root = dirname(__DIR__);
$store = sys_get_temp_dir() . '/mas-news-img-' . getmypid();
$imgDir = $store . '-served';
@mkdir($store, 0700, true);
@mkdir($imgDir, 0700, true);
putenv('APP_TEST_CONFIG=' . json_encode(['force_https' => false, 'storage_dir' => $store, 'anthropic_api_key' => 'sk-test-mock']));
putenv('APP_ENV=prod');   // part 1 runs with the production address rules
require $root . '/app/bootstrap.php';
require_once $root . '/app/lib/News.php';

$fail = 0; $n = 0;
$ok = function (bool $c, string $m, $extra = '') use (&$fail, &$n) { $n++; if (!$c) { $fail++; echo "FAIL $m " . (is_string($extra) ? $extra : json_encode($extra)) . "\n"; } else { echo "ok   $m\n"; } };

// ---------------------------------------------------------------- synthetic pictures
function shape(int $w, int $h, string $fmt): string {
    $im = imagecreatetruecolor($w, $h);
    imagefill($im, 0, 0, imagecolorallocate($im, 40, 90, 160));
    imagefilledellipse($im, intdiv($w, 2), intdiv($h, 2), intdiv($w, 2), intdiv($h, 2), imagecolorallocate($im, 230, 200, 60));
    ob_start();
    $fmt === 'png' ? imagepng($im) : ($fmt === 'gif' ? imagegif($im) : imagejpeg($im, null, 85));
    imagedestroy($im);
    return (string) ob_get_clean();
}
$jpg = shape(1600, 900, 'jpg');
// a JPEG comment segment right after the start marker — stands in for metadata (location, camera serial) that must not survive
$marked = substr($jpg, 0, 2) . "\xFF\xFE" . pack('n', 2 + 22) . 'SYNTHETIC-HIDDEN-NOTE!' . substr($jpg, 2);
$png = shape(800, 450, 'png');
// a PNG header announcing 30000×30000 pixels (a "pixel bomb"); only the header is read, never decoded
$bomb = "\x89PNG\r\n\x1A\n" . pack('N', 13) . 'IHDR' . pack('NN', 30000, 30000) . "\x08\x02\x00\x00\x00" . pack('N', 0) . str_repeat("\0", 64);
$svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><script>alert(1)</script></svg>';

// ---------------------------------------------------------------- 1. address rules (production)
$ok(NewsImages::cleanUrl('https://cdn.example.org/a/b.jpg') === 'https://cdn.example.org/a/b.jpg', 'https picture address kept');
$ok(NewsImages::cleanUrl('//cdn.example.org/b.jpg') === 'https://cdn.example.org/b.jpg', 'protocol-relative address becomes https');
$ok(NewsImages::cleanUrl('/img/p.jpg', 'https://news.example.org/story/1') === 'https://news.example.org/img/p.jpg', 'relative address resolved against the page');
foreach (['http://cdn.example.org/b.jpg' => 'plain http', 'https://user:pw@cdn.example.org/b.jpg' => 'credentials in the address',
          'https://cdn.example.org/logo.svg' => 'SVG', 'javascript:alert(1)' => 'javascript:', 'data:image/png;base64,AAAA' => 'data:',
          'file:///etc/passwd' => 'file:', 'https://127.0.0.1/a.jpg' => 'loopback IP', 'https://10.0.0.5/a.jpg' => 'private IP',
          'https://169.254.169.254/latest/meta-data' => 'cloud metadata IP', 'https://localhost/a.jpg' => 'localhost',
          'https://[::1]/a.jpg' => 'IPv6 loopback', 'https://cdn.example.org/' . str_repeat('a', 1100) . '.jpg' => 'over-long'] as $u => $why) {
    $ok(NewsImages::cleanUrl($u) === '', "refused: $why");
}
foreach (['localhost', '127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', 'no-such-host.invalid', ''] as $h) {
    $ok(NewsImages::publicIp($h) === '', "no public address for '$h' (never fetched)");
}
$t0 = microtime(true);
$ok(NewsImages::get('https://127.0.0.1:1/x.jpg', 1000) === null && NewsImages::get('https://localhost/x.jpg', 1000) === null
    && NewsImages::get('http://cdn.example.org/x.jpg', 1000) === null, 'downloads to internal or plain-http addresses refused before any connection');
$ok(microtime(true) - $t0 < 2, 'refused at once (no connection attempt)');

// ---------------------------------------------------------------- 2. file checks
$c = NewsImages::check($jpg, 'image/jpeg');
$ok(($c['ext'] ?? '') === 'jpg' && $c['w'] === 1600 && $c['h'] === 900, 'JPEG accepted with its size', $c);
$ok((NewsImages::check($png, 'image/png')['ext'] ?? '') === 'png', 'PNG accepted');
$ok((NewsImages::check($png, 'image/jpeg')['err'] ?? '') === 'type_mismatch', 'declared type must match the bytes');
$ok((NewsImages::check('<html><body>hi</body></html>', 'image/jpeg')['err'] ?? '') === 'not_image', 'HTML pretending to be a picture refused');
$ok((NewsImages::check($svg)['err'] ?? '') === 'not_image', 'SVG (can carry script) refused');
$ok((NewsImages::check(shape(1, 1, 'gif'))['err'] ?? '') === 'too_small', '1×1 tracking pixel refused');
$ok((NewsImages::check(shape(200, 120, 'jpg'))['err'] ?? '') === 'too_small', 'small icon refused');
$ok((NewsImages::check(shape(2000, 300, 'jpg'))['err'] ?? '') === 'odd_shape', 'banner strip refused');
$ok((NewsImages::check($bomb)['err'] ?? '') === 'too_large', 'pixel bomb refused from its header alone');
$ok(NewsImages::check("\xFF\xD8\xFF" . 'garbage')['err'] === 'unreadable', 'truncated JPEG refused');

// ---------------------------------------------------------------- 3. discovery in feeds and pages
$xml = simplexml_load_string('<rss xmlns:media="http://search.yahoo.com/mrss/"><channel>
 <item><title>a</title><media:content url="https://cdn.example.org/s.jpg" width="320" type="image/jpeg"/><media:content url="https://cdn.example.org/l.jpg" width="1280" type="image/jpeg"/><media:content url="https://cdn.example.org/v.mp4" type="video/mp4" width="1920"/></item>
 <item><title>b</title><enclosure url="https://cdn.example.org/e.png" type="image/png" length="1"/></item>
 <item><title>c</title><media:group><media:thumbnail url="https://cdn.example.org/t.jpg"/></media:group></item>
 <item><title>d</title><media:content url="https://cdn.example.org/x.svg" type="image/svg+xml"/></item>
 <item><title>e</title></item>
</channel></rss>');
$it = $xml->channel->item;
$ok(NewsImages::fromFeedItem($it[0], '', []) === 'https://cdn.example.org/l.jpg', 'media:content — the largest picture, videos skipped');
$ok(NewsImages::fromFeedItem($it[1], '', []) === 'https://cdn.example.org/e.png', 'enclosure picture');
$ok(NewsImages::fromFeedItem($it[2], '', []) === 'https://cdn.example.org/t.jpg', 'media:group thumbnail');
$ok(NewsImages::fromFeedItem($it[3], '', []) === '', 'SVG media ignored');
$ok(NewsImages::fromFeedItem($it[4], '<p><img src="https://cdn.example.org/d.jpg"></p>', []) === 'https://cdn.example.org/d.jpg', 'first <img> of the description');
$ok(NewsImages::fromFeedItem($it[0], '', ['headline_only' => true]) === '', 'headline-only (paywalled) outlet: no picture taken');
$ok(NewsImages::fromPage('<head><meta property="og:image" content="/p/a.jpg"></head>', 'https://news.example.org/s') === 'https://news.example.org/p/a.jpg', 'og:image found (relative)');
$ok(NewsImages::fromPage('<head><meta content="https://cdn.example.org/b.jpg" name="twitter:image"></head>', 'https://news.example.org/s') === 'https://cdn.example.org/b.jpg', 'twitter:image found (attribute order reversed)');
$ok(NewsImages::fromPage('<head><title>x</title></head><body><meta property="og:image" content="https://cdn.example.org/c.jpg"></body>', 'https://news.example.org/s') === '', 'only the page head is read');
$ok(NewsImages::fromPage('<head><meta property="og:image" content="https://cdn.example.org/c.svg"></head>', 'https://news.example.org/s') === '', 'SVG og:image refused');
$ok(NewsImages::file('../../auth', 't') === null && NewsImages::file(str_repeat('g', 40), 'f') === null, 'endpoint lookup accepts only a 40-hex id');

// ---------------------------------------------------------------- 4. download, re-encode, cache (local synthetic server)
putenv('APP_ENV=test');   // test mode allows http://127.0.0.1 for the synthetic server; everything else is unchanged
file_put_contents("$imgDir/good.jpg", $marked);
file_put_contents("$imgDir/good.png", $png);
file_put_contents("$imgDir/evil.svg", $svg);
file_put_contents("$imgDir/lie.html", '<html><script>alert(1)</script></html>');
file_put_contents("$imgDir/page.html", '<html>not a picture</html>');
file_put_contents("$imgDir/tiny.gif", shape(1, 1, 'gif'));
file_put_contents("$imgDir/huge.jpg", "\xFF\xD8\xFF" . str_repeat('A', NewsImages::MAX_BYTES + 1000));
$port = 9411 + (getmypid() % 300);
$srv = proc_open(['php', '-S', "127.0.0.1:$port", "$root/tests/fixtures/news/img-server.php"], [0 => ['pipe', 'r'], 1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes, null, ['IMG_DIR' => $imgDir, 'PATH' => getenv('PATH')]);
for ($i = 0; $i < 100 && !@fsockopen('127.0.0.1', $port); $i++) usleep(50000);
$B = "http://127.0.0.1:$port";

$t0 = microtime(true);
$r = NewsImages::fetch("$B/img/good.jpg");
$ms = (int) ((microtime(true) - $t0) * 1000);
$ok(!isset($r['err']) && $r['w'] === 1200 && $r['h'] === 675 && $r['fmt'] === 'jpg', 'JPEG downloaded and resized to 1200 px', $r);
$full = NewsImages::file($r['id'] ?? '', 'f');
$thumb = NewsImages::file($r['id'] ?? '', 't');
$ok($full && $thumb && getimagesize($thumb[0])[0] === 480, 'thumbnail at 480 px for cards and archive');
$ok($full && !str_contains(file_get_contents($full[0]), 'SYNTHETIC-HIDDEN-NOTE'), 'hidden metadata dropped by re-encoding');
$ok($full && filesize($thumb[0]) < 60000 && filesize($full[0]) < 250000, 'stored sizes small (full ' . ($full ? filesize($full[0]) : 0) . ' B, thumb ' . ($thumb ? filesize($thumb[0]) : 0) . ' B)');
$ok($ms < 3000, "fetch + re-encode in {$ms} ms");
$hits = substr_count((string) @file_get_contents("$imgDir/hits.log"), '/img/good.jpg');
$r2 = NewsImages::fetch("$B/img/good.jpg");
$ok(!empty($r2['cached']) && substr_count(file_get_contents("$imgDir/hits.log"), '/img/good.jpg') === $hits, 'second request served from the cache (publisher not contacted again)');
$ok((NewsImages::fetch("$B/img/good.png")['w'] ?? 0) === 800, 'PNG stored as JPEG');
foreach (['evil.svg' => 'svg', 'lie.html' => 'not_image', 'page.html' => 'not_image', 'tiny.gif' => 'too_small', 'huge.jpg' => 'download', 'missing.jpg' => 'download'] as $f => $want) {
    $e = NewsImages::fetch("$B/img/$f");
    $ok(($e['err'] ?? '') === $want, "refused $f ($want)", $e);
}
$ok(count(glob($store . '/news/img/*')) === 4, 'nothing refused was written to the cache');
$ok((NewsImages::fetch("$B/redirect/3")['w'] ?? 0) === 1200, 'three redirects followed');
$ok((NewsImages::fetch("$B/redirect/4")['err'] ?? '') === 'download', 'a fourth redirect refused');
$ok(NewsImages::pageImage("$B/article", "$B/feed.xml") === "https://127.0.0.1:$port/img/good.png", 'og:image read from an article on the outlet\'s own domain (address made https)');
$ok(NewsImages::pageImage('https://other.example.net/a', "$B/feed.xml") === '', 'article on another domain not read');

// attach(): the edition keeps only the cached id, the credit and the publisher link — never the remote picture address
$stories = [
    ['id' => 's1', 'sources' => [['src' => 'x', 'name' => 'Test Wire A', 'link' => "$B/article"]], '_img' => [['url' => "$B/img/evil.svg", 'name' => 'Test Wire A', 'link' => "$B/article"], ['url' => "$B/img/good.jpg", 'name' => 'Test Wire A', 'link' => "$B/article"]]],
    ['id' => 's2', 'sources' => [], '_img' => [['url' => "$B/img/tiny.gif", 'name' => 'Test Wire B', 'link' => "$B/b"]]],
    ['id' => 's3', 'sources' => []],
];
$out = NewsImages::attach($stories);
$ok(($out[0]['image']['credit'] ?? '') === 'Test Wire A' && ($out[0]['image']['link'] ?? '') === "$B/article" && ($out[0]['image']['from'] ?? '') === 'feed', 'story picture credited to its publisher with a link to the source');
$ok(!isset($out[1]['image']) && !isset($out[2]['image']), 'no usable picture → no image (the app shows a labelled illustration or text)');
$ok(!str_contains(json_encode(array_column($out, '_img')), 'http') && !str_contains(json_encode(array_column($out, 'image')), '/img/'), 'remote picture addresses removed from the edition');
// news_images = off (owner switch): checked in a separate process, because settings are read once per process
$offCfg = json_encode(['force_https' => false, 'storage_dir' => $store, 'news_images' => 'off']);
file_put_contents("$store/off.php", '<?php require ' . var_export("$root/app/bootstrap.php", true) . '; require_once ' . var_export("$root/app/lib/News.php", true) . ';'
    . ' echo NewsImages::mode(), "|", json_encode(NewsImages::attach([["id" => "z", "sources" => [], "_img" => [["url" => ' . var_export("$B/img/good.png", true) . ', "name" => "n", "link" => "l"]]]]));');
$offOut = shell_exec('APP_ENV=test APP_TEST_CONFIG=' . escapeshellarg($offCfg) . ' php ' . escapeshellarg("$store/off.php"));
$ok(str_starts_with((string) $offOut, 'off|') && !str_contains((string) $offOut, '"image"') && !str_contains((string) $offOut, '_img'), 'news_images = off: no pictures fetched or kept', (string) $offOut);

// prune: pictures no kept edition refers to go after a day
$keep = $r['id'];
foreach (glob($store . '/news/img/*') as $f) touch($f, time() - 2 * 86400);
$removed = NewsImages::prune([$keep], time());
$left = array_map('basename', glob($store . '/news/img/*'));
$ok($removed >= 2 && count($left) === 2 && str_starts_with($left[0], $keep), "prune removed $removed unreferenced files, kept the referenced picture and its thumbnail");

// ---------------------------------------------------------------- 5. the signed-in endpoint (needs a running lane)
$lane = rtrim($argv[1] ?? (getenv('BASE') ?: ''), '/');
if ($lane !== '') {
    $laneStore = '/tmp/mas-lane-' . ((((int) parse_url($lane, PHP_URL_PORT)) - 8300) / 10);
    @mkdir("$laneStore/news/img", 0700, true);
    copy($full[0], "$laneStore/news/img/$keep.jpg");
    copy($thumb[0], "$laneStore/news/img/{$keep}_t.jpg");
    $req = function (string $method, string $path, ?array $body = null, string $csrf = '') use ($lane, $store) {
        $ch = curl_init($lane . $path);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_COOKIEJAR => "$store/jar", CURLOPT_COOKIEFILE => "$store/jar", CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HTTPHEADER => ['content-type: application/json', 'x-csrf-token: ' . $csrf], CURLOPT_POSTFIELDS => $body ? json_encode($body) : null]);
        $raw = (string) curl_exec($ch); $hs = curl_getinfo($ch, CURLINFO_HEADER_SIZE); $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE); curl_close($ch);
        return [$code, strtolower(substr($raw, 0, $hs)), substr($raw, $hs)];
    };
    [$code] = $req('GET', "/api/news-img.php?id=$keep&s=t");
    $ok($code === 401 || $code === 403, "endpoint refuses a visitor who is not signed in ($code)");
    [, , $sb] = $req('GET', '/api/session.php');
    [$lc, , $lb] = $req('POST', '/api/login.php', ['password' => getenv('PW') ?: 'meeting-pass-2026'], json_decode($sb, true)['csrf'] ?? '');
    $ok($lc === 200, 'signed in to the lane', $lb);
    [$code, $h, $body] = $req('GET', "/api/news-img.php?id=$keep&s=t");
    $ok($code === 200 && str_contains($h, 'content-type: image/jpeg') && strlen($body) === filesize($thumb[0]), 'signed in: thumbnail served as JPEG', $code);
    $ok(str_contains($h, 'x-content-type-options: nosniff') && str_contains($h, "default-src 'none'; sandbox"), 'served with nosniff and a sandbox CSP');
    $ok(str_contains($h, 'cache-control: private'), 'cached privately by the browser only');
    [$code] = $req('GET', '/api/news-img.php?id=' . urlencode('../auth') . '&s=f');
    $ok($code === 404, 'path tricks get 404');
    [$code] = $req('GET', '/api/news-img.php?id=' . str_repeat('a', 40));
    $ok($code === 404, 'unknown picture gets 404');
    @unlink("$laneStore/news/img/$keep.jpg"); @unlink("$laneStore/news/img/{$keep}_t.jpg");
} else {
    echo "(endpoint checks skipped: pass a lane address, e.g. php tests/news-images.php http://127.0.0.1:8340)\n";
}

proc_terminate($srv);
exec('rm -rf ' . escapeshellarg($store) . ' ' . escapeshellarg($imgDir));
echo "\nnews-images: " . ($n - $fail) . " passed, $fail failed\n";
exit($fail ? 1 : 0);
