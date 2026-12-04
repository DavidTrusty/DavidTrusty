<?php
declare(strict_types=1);

/**
 * v3.4 Global Intelligence Centre — news sources, fetching and parsing.
 *
 * Only free, publicly offered RSS/Atom feeds are read (no scraping, no paywall bypass). A feed item gives a title,
 * a link, a date and the short description the publisher chose to put in the feed; nothing more is taken from
 * paywalled publishers ('headline_only'). Feed content is untrusted data: it is stripped of markup, capped and
 * later given to the model inside a data block, never as instructions.
 *
 * Nothing about the user, the library or the account is ever sent to a news provider: the request carries only a
 * generic User-Agent and the feed URL.
 */
final class NewsFeeds
{
    public const UA = 'ChandyDocument-News/3.4 (+RSS reader; contact via site owner)';
    public const MAX_BYTES = 3_000_000;
    public const MAX_ITEMS_PER_FEED = 60;

    /**
     * The default sources. 'tier' 1 = international wire-quality / public broadcaster, 2 = quality outlet,
     * 3 = official institution (authoritative for its own announcements, slower). 'region' helps the ranking
     * ("asia" items get a boost for Cambodia/ASEAN relevance). URLs are the publishers' own public feeds; the
     * server's feed check (php app/bin/news-cron.php --check-feeds) confirms which ones answer from the host.
     * Reuters, AP and AFP no longer offer free public RSS feeds: they are reached only through the outlets below
     * that credit them, or through a paid licence (not purchased — needs the owner's approval).
     */
    public static function defaults(): array
    {
        return [
            ['id' => 'bbc',       'name' => 'BBC News',          'url' => 'https://feeds.bbci.co.uk/news/world/rss.xml',                       'tier' => 1, 'region' => 'world', 'lang' => 'en'],
            ['id' => 'bbc-asia',  'name' => 'BBC News Asia',     'url' => 'https://feeds.bbci.co.uk/news/world/asia/rss.xml',                  'tier' => 1, 'region' => 'asia',  'lang' => 'en'],
            ['id' => 'bbc-biz',   'name' => 'BBC Business',      'url' => 'https://feeds.bbci.co.uk/news/business/rss.xml',                    'tier' => 1, 'region' => 'world', 'lang' => 'en'],
            ['id' => 'aljazeera', 'name' => 'Al Jazeera',        'url' => 'https://www.aljazeera.com/xml/rss/all.xml',                         'tier' => 1, 'region' => 'world', 'lang' => 'en'],
            ['id' => 'france24',  'name' => 'France 24',         'url' => 'https://www.france24.com/en/rss',                                    'tier' => 1, 'region' => 'world', 'lang' => 'en'],
            ['id' => 'guardian',  'name' => 'The Guardian',      'url' => 'https://www.theguardian.com/world/rss',                              'tier' => 2, 'region' => 'world', 'lang' => 'en'],
            ['id' => 'cnbc',      'name' => 'CNBC World',        'url' => 'https://www.cnbc.com/id/100727362/device/rss/rss.html',             'tier' => 2, 'region' => 'world', 'lang' => 'en'],
            ['id' => 'cna',       'name' => 'CNA (Singapore)',   'url' => 'https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=6511', 'tier' => 2, 'region' => 'asia', 'lang' => 'en'],
            ['id' => 'nikkei',    'name' => 'Nikkei Asia',       'url' => 'https://asia.nikkei.com/rss/feed/nar',                               'tier' => 2, 'region' => 'asia',  'lang' => 'en', 'headline_only' => true],
            ['id' => 'ft',        'name' => 'Financial Times',   'url' => 'https://www.ft.com/world?format=rss',                                'tier' => 2, 'region' => 'world', 'lang' => 'en', 'headline_only' => true],
            ['id' => 'un',        'name' => 'UN News',           'url' => 'https://news.un.org/feed/subscribe/en/news/all/rss.xml',            'tier' => 3, 'region' => 'world', 'lang' => 'en'],
            ['id' => 'asean',     'name' => 'ASEAN Secretariat', 'url' => 'https://asean.org/feed/',                                            'tier' => 3, 'region' => 'asia',  'lang' => 'en'],
            ['id' => 'akp',       'name' => 'AKP (Agence Kampuchea Presse)', 'url' => 'https://www.akp.gov.kh/feed',                           'tier' => 3, 'region' => 'asia',  'lang' => 'km'],
            ['id' => 'khmertimes','name' => 'Khmer Times',       'url' => 'https://www.khmertimeskh.com/feed/',                                 'tier' => 2, 'region' => 'asia',  'lang' => 'en'],
        ];
    }

    /** Sources in use: config 'news_sources' replaces the defaults; 'news_sources_off' (ids) switches some off. */
    public static function sources(array $settings = []): array
    {
        $cfg = app_config();
        $list = is_array($cfg['news_sources'] ?? null) && $cfg['news_sources'] ? $cfg['news_sources'] : self::defaults();
        $off = array_merge((array) ($cfg['news_sources_off'] ?? []), (array) ($settings['sources_off'] ?? []));
        $out = [];
        foreach ($list as $s) {
            if (!is_array($s) || empty($s['id']) || empty($s['url']) || in_array($s['id'], $off, true)) {
                continue;
            }
            if (!self::urlAllowed((string) $s['url'])) {
                continue;
            }
            $out[] = $s + ['tier' => 2, 'region' => 'world', 'lang' => 'en', 'headline_only' => false, 'name' => $s['id']];
        }
        return $out;
    }

    /** https only (http allowed for the local test server), no credentials, no IP literals of private ranges. */
    public static function urlAllowed(string $url): bool
    {
        $p = parse_url($url);
        if (!is_array($p) || empty($p['host']) || isset($p['user']) || isset($p['pass'])) {
            return false;
        }
        $scheme = strtolower((string) ($p['scheme'] ?? ''));
        $test = getenv('APP_ENV') === 'test';
        if ($scheme !== 'https' && !($test && $scheme === 'http')) {
            return false;
        }
        $host = trim(strtolower((string) $p['host']), '[]');   // an IPv6 literal arrives as [::1]
        if (!$test && ($host === 'localhost' || filter_var($host, FILTER_VALIDATE_IP))) {
            return false;
        }
        return true;
    }

    /**
     * Fetch every source in parallel. Returns [items[], health[id => {ok, http, items, ms, err}]].
     * @return array{0: array<int,array>, 1: array<string,array>}
     */
    public static function fetchAll(array $sources, int $timeout = 20): array
    {
        $mh = curl_multi_init();
        $handles = [];
        foreach ($sources as $s) {
            $ch = curl_init((string) $s['url']);
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_FOLLOWLOCATION => true,
                CURLOPT_MAXREDIRS => 3,
                CURLOPT_CONNECTTIMEOUT => 8,
                CURLOPT_TIMEOUT => $timeout,
                CURLOPT_USERAGENT => self::UA,
                CURLOPT_HTTPHEADER => ['Accept: application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8'],
                CURLOPT_ENCODING => '',
                CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | (getenv('APP_ENV') === 'test' ? CURLPROTO_HTTP : 0),
                CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS | (getenv('APP_ENV') === 'test' ? CURLPROTO_HTTP : 0),
                CURLOPT_NOPROGRESS => false,
                CURLOPT_PROGRESSFUNCTION => static fn ($c, $dlTotal, $dl) => $dl > self::MAX_BYTES ? 1 : 0,
            ]);
            curl_multi_add_handle($mh, $ch);
            $handles[(string) $s['id']] = [$ch, $s, microtime(true)];
        }
        do {
            $st = curl_multi_exec($mh, $running);
            if ($running) {
                curl_multi_select($mh, 1.0);
            }
        } while ($running && $st === CURLM_OK);

        $items = [];
        $health = [];
        foreach ($handles as $id => [$ch, $s, $t0]) {
            $body = (string) curl_multi_getcontent($ch);
            $http = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            $err = curl_errno($ch) ? 'network' : '';
            curl_multi_remove_handle($mh, $ch);
            curl_close($ch);
            $got = [];
            if ($err === '' && $http >= 200 && $http < 300 && $body !== '') {
                $got = self::parse($body, $s);
                if (!$got) {
                    $err = 'parse';
                }
            } elseif ($err === '') {
                $err = 'http';
            }
            $health[$id] = ['ok' => $err === '', 'http' => $http, 'items' => count($got), 'err' => $err, 'ms' => (int) ((microtime(true) - $t0) * 1000)];
            array_push($items, ...$got);
        }
        curl_multi_close($mh);
        return [$items, $health];
    }

    /** Parse RSS 2.0, RSS 1.0 (RDF) or Atom. External entities and network access are disabled. */
    public static function parse(string $xml, array $src): array
    {
        if (strlen($xml) > self::MAX_BYTES) {
            return [];
        }
        // refuse DOCTYPE declarations outright (entity expansion attacks)
        if (preg_match('/<!DOCTYPE/i', substr($xml, 0, 2048))) {
            $xml = preg_replace('/<!DOCTYPE[^>]*(\[[^\]]*\])?>/is', '', $xml, 1) ?? '';
        }
        $prev = libxml_use_internal_errors(true);
        $doc = simplexml_load_string($xml, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOCDATA | LIBXML_COMPACT);
        libxml_clear_errors();
        libxml_use_internal_errors($prev);
        if ($doc === false) {
            return [];
        }
        $nodes = [];
        if (isset($doc->channel->item)) {
            foreach ($doc->channel->item as $n) {
                $nodes[] = $n;
            }
        } elseif (isset($doc->item)) {                       // RSS 1.0
            foreach ($doc->item as $n) {
                $nodes[] = $n;
            }
        } elseif (isset($doc->entry)) {                      // Atom
            foreach ($doc->entry as $n) {
                $nodes[] = $n;
            }
        } else {
            $doc->registerXPathNamespace('a', 'http://www.w3.org/2005/Atom');
            $doc->registerXPathNamespace('r', 'http://purl.org/rss/1.0/');
            foreach ((array) $doc->xpath('//a:entry | //r:item') as $n) {
                $nodes[] = $n;
            }
        }
        $out = [];
        foreach (array_slice($nodes, 0, self::MAX_ITEMS_PER_FEED) as $n) {
            $title = self::text((string) $n->title, 300);
            $link = (string) $n->link;
            if ($link === '' && isset($n->link['href'])) {
                $link = (string) $n->link['href'];
            }
            if ($link === '') {
                foreach ($n->link as $l) {
                    if ((string) ($l['rel'] ?? 'alternate') === 'alternate' && (string) $l['href'] !== '') {
                        $link = (string) $l['href'];
                        break;
                    }
                }
            }
            $link = self::cleanLink(trim($link));
            if ($title === '' || $link === '') {
                continue;
            }
            $dc = $n->children('http://purl.org/dc/elements/1.1/');
            $date = (string) ($n->pubDate ?? '') ?: (string) ($n->published ?? '') ?: (string) ($n->updated ?? '') ?: (string) ($dc->date ?? '');
            $ts = $date !== '' ? strtotime($date) : false;
            $desc = (string) ($n->description ?? '') ?: (string) ($n->summary ?? '');
            if ($desc === '') {
                $content = $n->children('http://purl.org/rss/1.0/modules/content/');
                $desc = (string) ($content->encoded ?? '');
            }
            $snippet = !empty($src['headline_only']) ? '' : self::text($desc, 700);
            if ($snippet !== '' && self::key($snippet) === self::key($title)) {
                $snippet = '';
            }
            $out[] = [
                'src' => (string) $src['id'],
                'source' => (string) ($src['name'] ?? $src['id']),
                'tier' => (int) ($src['tier'] ?? 2),
                'region' => (string) ($src['region'] ?? 'world'),
                'title' => $title,
                'snippet' => $snippet,
                'link' => $link,
                'ts' => $ts ?: 0,                       // publication time from the feed (0 = not given)
                // v3.4.1: the picture the publisher attached to this item ('' for headline-only outlets)
                'img' => NewsImages::fromFeedItem($n, $desc, $src),
            ];
        }
        return $out;
    }

    /** Plain text: tags and entities removed, whitespace collapsed, control characters dropped, capped. */
    public static function text(string $s, int $max): string
    {
        $s = preg_replace('#<(script|style)[^>]*>.*?</\1>#is', ' ', $s) ?? '';
        $s = strip_tags(str_replace(['<br', '<p', '</p>', '<li'], [' <br', ' <p', ' </p>', ' <li'], $s));
        $s = html_entity_decode($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $s = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $s) ?? '';
        $s = trim(preg_replace('/\s+/u', ' ', $s) ?? '');
        // feed boilerplate
        $s = preg_replace('/\s*(Continue reading\.{0,3}|Read more\.{0,3}|The post .* appeared first on .*)$/iu', '', $s) ?? $s;
        return mb_substr($s, 0, $max);
    }

    /** Link without tracking parameters; only http(s). */
    public static function cleanLink(string $u): string
    {
        if (!preg_match('#^https?://#i', $u) || strlen($u) > 1000) {
            return '';
        }
        $p = parse_url($u);
        if (!is_array($p) || empty($p['host'])) {
            return '';
        }
        $q = '';
        if (!empty($p['query'])) {
            parse_str($p['query'], $qs);
            foreach (array_keys($qs) as $k) {
                if (preg_match('/^(utm_|at_|cmp|ocid|fbclid|gclid|mc_)/i', (string) $k)) {
                    unset($qs[$k]);
                }
            }
            $q = $qs ? '?' . http_build_query($qs) : '';
        }
        return strtolower((string) $p['scheme']) . '://' . strtolower((string) $p['host']) . (isset($p['port']) ? ':' . $p['port'] : '') . ($p['path'] ?? '/') . $q;
    }

    public static function key(string $s): string
    {
        return mb_strtolower(preg_replace('/[^\p{L}\p{N}]+/u', '', $s) ?? '');
    }
}
