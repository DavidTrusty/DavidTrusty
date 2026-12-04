<?php
// TEST-ONLY router for tests/news-images.php: serves SYNTHETIC pictures (plain shapes drawn by the test) and hostile
// variants from the directory given in IMG_DIR. Run: IMG_DIR=… php -S 127.0.0.1:<port> tests/fixtures/news/img-server.php
$dir = getenv('IMG_DIR');
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
file_put_contents($dir . '/hits.log', $path . "\n", FILE_APPEND);
if (preg_match('#^/redirect/(\d+)$#', $path, $m)) {           // a chain of redirects, ending on good.jpg
    $n = (int) $m[1];
    header('Location: ' . ($n > 1 ? '/redirect/' . ($n - 1) : '/img/good.jpg'), true, 302);
    return true;
}
if ($path === '/slow') { sleep(20); return true; }
if ($path === '/article') {                                     // an article page declaring its preview picture
    header('Content-Type: text/html; charset=utf-8');
    echo '<html><head><meta property="og:image" content="/img/good.png"><title>t</title></head><body>…</body></html>';
    return true;
}
if (!preg_match('#^/img/([a-z0-9_.-]+)$#', $path, $m) || !is_file($dir . '/' . $m[1])) { http_response_code(404); return true; }
$types = ['jpg' => 'image/jpeg', 'png' => 'image/png', 'svg' => 'image/svg+xml', 'html' => 'text/html', 'gif' => 'image/gif'];
$name = $m[1];
$type = $types[pathinfo($name, PATHINFO_EXTENSION)] ?? 'application/octet-stream';
if (str_starts_with($name, 'lie')) $type = 'image/jpeg';         // "lie*" files claim to be JPEG whatever they are
header('Content-Type: ' . $type);
readfile($dir . '/' . $name);
return true;
