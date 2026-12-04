<?php
declare(strict_types=1);

/**
 * v3.4.1 news photographs — safe retrieval, checking, resizing and a small cache.
 *
 * Where a photograph comes from (in this order, only for the stories chosen for an edition):
 *   1. the picture the publisher attached to the item in its own RSS/Atom feed (media:content, media:thumbnail,
 *      enclosure, or the first <img> of the item's description) — a publisher's syndication choice;
 *   2. only when the owner switches it on (news_images = 'feed+page'): the preview picture the publisher declares on
 *      the free article page (og:image / twitter:image), read from the article's own domain.
 * Never: paywalled ("headline only") outlets, search engines, stock or paid image services, or generated pictures.
 * When none is available the app shows a labelled category illustration (not a photograph) or a text-only card.
 *
 * Security: https only, public addresses only (DNS checked and the connection pinned to the checked address, every
 * redirect checked again, at most 3), 6 MB cap while downloading, content type and magic bytes must agree on JPEG,
 * PNG, WebP or GIF (SVG and everything else refused), dimensions checked (no tiny trackers, no pixel bombs), then
 * re-encoded with GD to JPEG (metadata and anything hidden in the file dropped). Files are named by a hash and served
 * only to signed-in users by public/api/news-img.php with nosniff and a "sandbox" CSP. The browser never contacts
 * the publisher for a picture, so readers' addresses are not shared with news sites.
 */
final class NewsImages
{
    public const MAX_BYTES = 6_000_000;
    public const MIN_W = 240;
    public const MIN_H = 135;
    public const MAX_PIXELS = 40_000_000;
    public const FULL_W = 1200;
    public const THUMB_W = 480;
    public const DIR_CAP_BYTES = 200_000_000;   // the cache never grows past this (older pictures are pruned first)
    private const TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];

    /** 'off' | 'feed' (default) | 'feed+page' */
    public static function mode(): string
    {
        $m = (string) (app_config()['news_images'] ?? 'feed');
        return in_array($m, ['off', 'feed', 'feed+page'], true) ? $m : 'feed';
    }

    public static function dir(): string
    {
        return News::dir('img');
    }

    /** An image address taken from a feed or a page: absolute http(s), no credentials, no SVG, capped. */
    public static function cleanUrl(string $u, string $base = ''): string
    {
        $u = trim(html_entity_decode($u, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        if ($u === '' || strlen($u) > 1000) {
            return '';
        }
        if (str_starts_with($u, '//')) {
            $u = 'https:' . $u;
        } elseif ($base !== '' && str_starts_with($u, '/')) {
            $p = parse_url($base);
            if (!is_array($p) || empty($p['host'])) {
                return '';
            }
            $u = 'https://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : '') . $u;
        }
        if (!preg_match('#^https?://#i', $u) || !NewsFeeds::urlAllowed($u)) {
            return '';
        }
        $path = strtolower((string) parse_url($u, PHP_URL_PATH));
        if (preg_match('/\.(svgz?|ico|bmp|tiff?)$/', $path)) {
            return '';
        }
        return $u;
    }

    /** The publisher's picture for a feed item (or ''). Headline-only outlets give none. */
    public static function fromFeedItem(SimpleXMLElement $n, string $desc, array $src): string
    {
        if (!empty($src['headline_only'])) {
            return '';
        }
        $cands = [];
        $media = $n->children('http://search.yahoo.com/mrss/');
        $collect = static function ($m) use (&$cands) {
            foreach ($m->content ?? [] as $c) {
                $a = $c->attributes();
                $type = strtolower((string) ($a['type'] ?? ''));
                $medium = strtolower((string) ($a['medium'] ?? ''));
                if (($type !== '' && !str_starts_with($type, 'image/')) || ($medium !== '' && $medium !== 'image')) {
                    continue;
                }
                $cands[] = [(string) ($a['url'] ?? ''), (int) ($a['width'] ?? 0)];
            }
            foreach ($m->thumbnail ?? [] as $t) {
                $a = $t->attributes();
                $cands[] = [(string) ($a['url'] ?? ''), (int) ($a['width'] ?? 0) ?: 1];
            }
        };
        $collect($media);
        foreach ($media->group ?? [] as $g) {
            $collect($g);
        }
        foreach ($n->enclosure ?? [] as $e) {
            if (str_starts_with(strtolower((string) ($e['type'] ?? '')), 'image/')) {
                $cands[] = [(string) ($e['url'] ?? ''), 0];
            }
        }
        foreach ($n->link ?? [] as $l) {                                     // Atom enclosure
            if ((string) ($l['rel'] ?? '') === 'enclosure' && str_starts_with(strtolower((string) ($l['type'] ?? '')), 'image/')) {
                $cands[] = [(string) ($l['href'] ?? ''), 0];
            }
        }
        if (!$cands && preg_match('#<img[^>]+src\s*=\s*["\']([^"\']+)["\']#i', $desc, $m)) {
            $cands[] = [$m[1], 0];
        }
        // the largest declared width first (feeds often list several sizes)
        usort($cands, static fn ($a, $b) => $b[1] <=> $a[1]);
        foreach ($cands as [$u]) {
            $u = self::cleanUrl($u);
            if ($u !== '') {
                return $u;
            }
        }
        return '';
    }

    /** og:image / twitter:image declared in an article page's head (or ''). */
    public static function fromPage(string $html, string $pageUrl): string
    {
        $head = substr($html, 0, 300_000);
        if (preg_match('#</head>#i', $head, $m, PREG_OFFSET_CAPTURE)) {
            $head = substr($head, 0, $m[0][1]);
        }
        foreach (['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'] as $prop) {
            $q = preg_quote($prop, '#');
            if (preg_match('#<meta[^>]+(?:property|name)\s*=\s*["\']' . $q . '["\'][^>]*content\s*=\s*["\']([^"\']+)["\']#i', $head, $m)
                || preg_match('#<meta[^>]+content\s*=\s*["\']([^"\']+)["\'][^>]*(?:property|name)\s*=\s*["\']' . $q . '["\']#i', $head, $m)) {
                $u = self::cleanUrl($m[1], $pageUrl);
                if ($u !== '') {
                    return $u;
                }
            }
        }
        return '';
    }

    /**
     * GET a public https resource safely. Returns [body, contentType] or null. Every hop (redirects included) is
     * checked: allowed URL, resolves to a public address, connection pinned to that address.
     */
    public static function get(string $url, int $maxBytes, array $accept = []): ?array
    {
        $test = getenv('APP_ENV') === 'test';
        for ($hop = 0; $hop <= 3; $hop++) {
            if (!NewsFeeds::urlAllowed($url)) {
                return null;
            }
            $host = strtolower((string) parse_url($url, PHP_URL_HOST));
            $ip = $test ? '' : self::publicIp($host);
            if (!$test && $ip === '') {
                return null;
            }
            $ch = curl_init($url);
            $got = 0;
            $opts = [
                CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false, CURLOPT_HEADER => false,
                CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_TIMEOUT => 12, CURLOPT_USERAGENT => NewsFeeds::UA, CURLOPT_ENCODING => '',
                CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | ($test ? CURLPROTO_HTTP : 0),
                CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS | ($test ? CURLPROTO_HTTP : 0),
                CURLOPT_NOPROGRESS => false, CURLOPT_PROGRESSFUNCTION => static fn ($c, $t, $d) => ($d > $maxBytes || $t > $maxBytes) ? 1 : 0,
                CURLOPT_HTTPHEADER => $accept ? ['Accept: ' . implode(', ', $accept)] : [],
            ];
            if (!$test) {
                $port = (int) (parse_url($url, PHP_URL_PORT) ?: 443);
                $opts[CURLOPT_RESOLVE] = [$host . ':' . $port . ':' . $ip];
            }
            curl_setopt_array($ch, $opts);
            $body = curl_exec($ch);
            $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            $type = strtolower(trim(explode(';', (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE))[0]));
            $loc = (string) curl_getinfo($ch, CURLINFO_REDIRECT_URL);
            curl_close($ch);
            if ($code >= 300 && $code < 400 && $loc !== '') {
                $url = $loc;
                continue;
            }
            if ($code !== 200 || !is_string($body) || $body === '' || strlen($body) > $maxBytes) {
                return null;
            }
            return [$body, $type];
        }
        return null;
    }

    /** A public IPv4/IPv6 address of the host, or '' (private, reserved, loopback, link-local and unresolvable refused). */
    public static function publicIp(string $host): string
    {
        if ($host === '' || filter_var($host, FILTER_VALIDATE_IP)) {
            return '';
        }
        $recs = @dns_get_record($host, DNS_A | DNS_AAAA) ?: [];
        $ips = [];
        foreach ($recs as $r) {
            $ips[] = $r['ip'] ?? ($r['ipv6'] ?? '');
        }
        if (!$ips) {
            $ips[] = (string) gethostbyname($host);
        }
        $ips = array_values(array_filter($ips));
        if (!$ips) {
            return '';
        }
        foreach ($ips as $ip) {        // every address must be public (no DNS answers mixing in an internal address)
            if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
                return '';
            }
        }
        return $ips[0];
    }

    /** What the bytes really are (magic numbers): jpg | png | webp | gif | ''. */
    public static function sniff(string $b): string
    {
        if (strncmp($b, "\xFF\xD8\xFF", 3) === 0) {
            return 'jpg';
        }
        if (strncmp($b, "\x89PNG\r\n\x1A\n", 8) === 0) {
            return 'png';
        }
        if (strncmp($b, 'RIFF', 4) === 0 && substr($b, 8, 4) === 'WEBP') {
            return 'webp';
        }
        if (strncmp($b, 'GIF87a', 6) === 0 || strncmp($b, 'GIF89a', 6) === 0) {
            return 'gif';
        }
        return '';
    }

    /**
     * Check image bytes; returns ['ext','w','h'] or ['err' => reason]. The declared content type (when given) must be
     * an image type and agree with the bytes.
     */
    public static function check(string $bytes, string $type = ''): array
    {
        $ext = self::sniff($bytes);
        if ($ext === '') {
            return ['err' => 'not_image'];
        }
        if ($type !== '' && $type !== 'application/octet-stream' && (self::TYPES[$type] ?? '') !== $ext && !($type === 'image/jpg' && $ext === 'jpg')) {
            return ['err' => 'type_mismatch'];
        }
        $info = @getimagesizefromstring($bytes);
        if (!$info || empty($info[0]) || empty($info[1])) {
            return ['err' => 'unreadable'];
        }
        [$w, $h] = [(int) $info[0], (int) $info[1]];
        if ($w < self::MIN_W || $h < self::MIN_H) {
            return ['err' => 'too_small'];
        }
        if ($w * $h > self::MAX_PIXELS) {
            return ['err' => 'too_large'];
        }
        $r = $w / $h;
        if ($r > 4 || $r < 0.3) {
            return ['err' => 'odd_shape'];
        }
        return ['ext' => $ext, 'w' => $w, 'h' => $h];
    }

    public static function gdOk(): bool
    {
        return function_exists('imagecreatefromstring') && function_exists('imagejpeg') && function_exists('imagecopyresampled');
    }

    /**
     * Store a checked picture as <id>.jpg (≤1200 px wide) and <id>_t.jpg (≤480 px), re-encoded with GD. Without GD
     * only JPEG/PNG/WebP up to 1.5 MB are kept as they are (served with their own checked type).
     */
    public static function store(string $id, string $bytes, array $chk): ?array
    {
        $dir = self::dir();
        if (self::gdOk()) {
            $im = @imagecreatefromstring($bytes);
            if (!$im) {
                return null;
            }
            $out = [];
            foreach (['' => self::FULL_W, '_t' => self::THUMB_W] as $suffix => $maxW) {
                $w = $chk['w'];
                $h = $chk['h'];
                $nw = min($w, $maxW);
                $nh = (int) max(1, round($h * $nw / $w));
                $dst = imagecreatetruecolor($nw, $nh);
                imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255));     // transparent PNG/GIF on white
                imagecopyresampled($dst, $im, 0, 0, 0, 0, $nw, $nh, $w, $h);
                $tmp = $dir . '/' . $id . $suffix . '.jpg.tmp' . bin2hex(random_bytes(3));
                imagejpeg($dst, $tmp, $suffix === '' ? 80 : 74);
                imagedestroy($dst);
                rename($tmp, $dir . '/' . $id . $suffix . '.jpg');
                $out[$suffix] = [$nw, $nh];
            }
            imagedestroy($im);
            return ['id' => $id, 'w' => $out[''][0], 'h' => $out[''][1], 'fmt' => 'jpg'];
        }
        if ($chk['ext'] === 'gif' || strlen($bytes) > 1_500_000) {
            return null;
        }
        file_put_contents($dir . '/' . $id . '.' . $chk['ext'], $bytes, LOCK_EX);
        return ['id' => $id, 'w' => $chk['w'], 'h' => $chk['h'], 'fmt' => $chk['ext']];
    }

    /** Download, check and store one picture (cached by address). Returns the stored record or ['err' => …]. */
    public static function fetch(string $url): array
    {
        $id = sha1('img|' . $url);
        foreach (['jpg', 'png', 'webp'] as $e) {
            $f = self::dir() . '/' . $id . '.' . $e;
            if (is_file($f)) {
                $s = @getimagesize($f);
                return ['id' => $id, 'w' => (int) ($s[0] ?? 0), 'h' => (int) ($s[1] ?? 0), 'fmt' => $e, 'cached' => true];
            }
        }
        if (self::dirBytes() > self::DIR_CAP_BYTES) {
            return ['err' => 'cache_full'];
        }
        $r = self::get($url, self::MAX_BYTES, array_keys(self::TYPES));
        if (!$r) {
            return ['err' => 'download'];
        }
        [$bytes, $type] = $r;
        if ($type !== '' && !str_starts_with($type, 'image/') && $type !== 'application/octet-stream') {
            return ['err' => 'not_image'];
        }
        if (str_contains($type, 'svg')) {
            return ['err' => 'svg'];
        }
        $chk = self::check($bytes, $type);
        if (isset($chk['err'])) {
            return $chk;
        }
        return self::store($id, $bytes, $chk) ?? ['err' => 'decode'];
    }

    /**
     * Pictures for the stories of an edition. Each story may carry '_img' (feed picture candidates gathered by
     * News::storyFrom); the result has 'image' => {id, w, h, credit, link, from} or no image. '_img' is removed so
     * no remote address is stored or sent to the browser.
     */
    public static function attach(array $stories, int $budgetSeconds = 60): array
    {
        $mode = self::mode();
        $t0 = microtime(true);
        $srcs = [];
        foreach (NewsFeeds::sources(News::settings()) as $s) {
            $srcs[$s['id']] = $s;
        }
        foreach ($stories as &$s) {
            $cands = $s['_img'] ?? [];
            unset($s['_img']);
            if ($mode === 'off' || isset($s['image']) || microtime(true) - $t0 > $budgetSeconds) {
                continue;
            }
            $got = null;
            foreach (array_slice($cands, 0, 3) as $c) {
                $r = self::fetch((string) $c['url']);
                if (!isset($r['err'])) {
                    $got = $r + ['credit' => (string) $c['name'], 'link' => (string) $c['link'], 'from' => 'feed'];
                    break;
                }
            }
            if (!$got && $mode === 'feed+page') {
                foreach (array_slice($s['sources'] ?? [], 0, 2) as $src) {
                    $cfg = $srcs[$src['src'] ?? ''] ?? null;
                    if (!$cfg || !empty($cfg['headline_only'])) {
                        continue;
                    }
                    $u = self::pageImage((string) $src['link'], (string) $cfg['url']);
                    if ($u === '') {
                        continue;
                    }
                    $r = self::fetch($u);
                    if (!isset($r['err'])) {
                        $got = $r + ['credit' => (string) $src['name'], 'link' => (string) $src['link'], 'from' => 'page'];
                        break;
                    }
                }
            }
            if ($got) {
                unset($got['cached']);
                $s['image'] = $got;
            }
        }
        unset($s);
        return $stories;
    }

    /** og:image of an article on its outlet's own domain (same rule as the article text for Ask AI). */
    public static function pageImage(string $link, string $feedUrl): string
    {
        $host = strtolower((string) parse_url($link, PHP_URL_HOST));
        $feedHost = strtolower((string) parse_url($feedUrl, PHP_URL_HOST));
        if ($host === '' || News::baseDomainOf($host) !== News::baseDomainOf($feedHost)) {
            return '';
        }
        $r = self::get($link, 1_500_000, ['text/html']);
        if (!$r || ($r[1] !== '' && !str_contains($r[1], 'html'))) {
            return '';
        }
        return self::fromPage($r[0], $link);
    }

    public static function dirBytes(): int
    {
        $n = 0;
        foreach (glob(self::dir() . '/*') ?: [] as $f) {
            $n += (int) @filesize($f);
        }
        return $n;
    }

    /** Remove pictures no kept edition refers to (older than a day), and stray temporary files. */
    public static function prune(array $keepIds, int $now): int
    {
        $keep = array_flip($keepIds);
        $n = 0;
        foreach (glob(self::dir() . '/*') ?: [] as $f) {
            $base = basename($f);
            $id = substr($base, 0, 40);
            $old = (int) @filemtime($f) < $now - 86400;
            if ((str_contains($base, '.tmp') && $old) || (!isset($keep[$id]) && $old)) {
                if (@unlink($f)) {
                    $n++;
                }
            }
        }
        return $n;
    }

    /** Path and content type of a stored picture, or null. $size: 'f' (full) | 't' (thumbnail). */
    public static function file(string $id, string $size): ?array
    {
        if (!preg_match('/^[a-f0-9]{40}$/', $id)) {
            return null;
        }
        $dir = self::dir();
        if ($size === 't' && is_file($dir . '/' . $id . '_t.jpg')) {
            return [$dir . '/' . $id . '_t.jpg', 'image/jpeg'];
        }
        foreach (['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'] as $e => $mime) {
            if (is_file($dir . '/' . $id . '.' . $e)) {
                return [$dir . '/' . $id . '.' . $e, $mime];
            }
        }
        return null;
    }
}
