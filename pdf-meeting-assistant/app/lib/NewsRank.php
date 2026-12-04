<?php
declare(strict_types=1);

/**
 * v3.4: cheap, local news processing before any AI call — filter, de-duplicate into story clusters, rank.
 * Pure functions (no I/O). Feed text is data; nothing here executes or follows it.
 */
final class NewsRank
{
    /** Category ids (order = display order). Labels live in the client (i18n). */
    public const CATEGORIES = ['top', 'politics', 'security', 'economy', 'cambodia', 'governance', 'law', 'science', 'environment'];

    /** Not wanted in an official's briefing: entertainment, celebrity, sport, lifestyle, puzzles. */
    private const EXCLUDE_PATH = '#/(sport|sports|football|soccer|cricket|tennis|golf|formula-?1|f1|entertainment|entertainment-arts|culture|music|film|movies|tv-and-radio|celebrity|celebrities|lifestyle|life-and-style|fashion|food|recipes|travel|style|horoscopes?|crosswords?|quiz|games|gaming|puzzles|royals|showbiz|video|videos|av|podcasts?|in-pictures|gallery|galleries)(/|$)#i';
    private const EXCLUDE_TITLE = '/\b(celebrity|celebrities|kardashian|hollywood|oscars?|grammys?|emmys?|box office|red carpet|actor|actress|singer|rapper|pop star|k-pop|boy band|premier league|champions league|world cup qualifier|grand prix|nba|nfl|mlb|wimbledon|transfer window|horoscope|crossword|quiz|recipe|wordle|dating|wedding gown|royal baby|in pictures|watch:|video:|podcast|photos of the week|best of|gift guide|deals?|black friday|review:)\b/i';

    /** Signals of importance per category (lower-case, word-prefix match). Weight = points added. */
    private const SIGNALS = [
        'security' => ['war' => 3, 'missile' => 3, 'airstrike' => 3, 'air strike' => 3, 'invasion' => 3, 'ceasefire' => 3, 'troops' => 2, 'military' => 2, 'drone' => 2, 'nuclear' => 3, 'terror' => 3, 'attack' => 2, 'insurgen' => 2, 'navy' => 2, 'south china sea' => 3, 'border clash' => 3, 'hostage' => 2, 'coup' => 3, 'nato' => 2, 'defence' => 1, 'defense' => 1],
        'politics' => ['summit' => 3, 'election' => 2, 'president' => 1, 'prime minister' => 1, 'foreign minister' => 2, 'diplomat' => 2, 'talks' => 2, 'treaty' => 3, 'sanction' => 3, 'parliament' => 1, 'g7' => 3, 'g20' => 3, 'bilateral' => 2, 'state visit' => 2, 'embassy' => 1, 'security council' => 3, 'united nations' => 2],
        'economy' => ['economy' => 2, 'gdp' => 3, 'inflation' => 3, 'interest rate' => 3, 'central bank' => 3, 'federal reserve' => 3, 'tariff' => 3, 'trade' => 2, 'export' => 2, 'import' => 1, 'oil price' => 3, 'opec' => 3, 'recession' => 3, 'stock market' => 2, 'investment' => 2, 'imf' => 3, 'world bank' => 3, 'currency' => 2, 'debt' => 2, 'supply chain' => 2, 'wto' => 3],
        'cambodia' => ['cambodia' => 5, 'cambodian' => 5, 'phnom penh' => 5, 'khmer' => 4, 'hun manet' => 5, 'siem reap' => 4, 'asean' => 4, 'mekong' => 3, 'thailand' => 2, 'vietnam' => 2, 'laos' => 2, 'myanmar' => 2, 'indonesia' => 1, 'malaysia' => 1, 'philippines' => 1, 'singapore' => 1, 'brunei' => 1, 'timor-leste' => 2],
        'governance' => ['governance' => 3, 'public administration' => 3, 'civil service' => 3, 'anti-corruption' => 3, 'corruption' => 2, 'reform' => 2, 'digital government' => 3, 'decentrali' => 3, 'budget' => 2, 'public finance' => 3, 'ministry' => 1, 'policy' => 1],
        'law' => ['court' => 2, 'icj' => 3, 'international court' => 3, 'icc' => 3, 'tribunal' => 3, 'ruling' => 2, 'law' => 1, 'legal' => 1, 'convention' => 2, 'human rights' => 2, 'extradition' => 2, 'indictment' => 2, 'lawsuit' => 1],
        'science' => ['artificial intelligence' => 3, ' ai ' => 2, 'semiconductor' => 3, 'chip' => 2, 'cyber' => 3, 'space' => 1, 'satellite' => 2, 'vaccine' => 2, 'research' => 1, 'technology' => 1, 'quantum' => 2, 'data protection' => 2, 'pandemic' => 3, 'outbreak' => 2],
        'environment' => ['climate' => 3, 'cop3' => 3, 'emission' => 2, 'flood' => 3, 'drought' => 3, 'earthquake' => 3, 'typhoon' => 3, 'cyclone' => 3, 'tsunami' => 3, 'heatwave' => 2, 'wildfire' => 2, 'deforestation' => 2, 'renewable' => 2, 'carbon' => 2, 'disaster' => 2, 'el nino' => 2, 'la nina' => 2, 'volcano' => 3, 'eruption' => 2, 'evacuat' => 2, 'landslide' => 2],
    ];

    private const STOP = ['the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'were', 'has', 'have', 'had', 'its', 'his', 'her', 'their', 'after', 'over', 'into', 'about', 'amid', 'says', 'said', 'will', 'would', 'could', 'should', 'new', 'more', 'than', 'what', 'why', 'how', 'who', 'not', 'but', 'out', 'off', 'all', 'one', 'two', 'can', 'may', 'live', 'news', 'update', 'updates', 'latest', 'first', 'year', 'years', 'day', 'week', 'as', 'at', 'in', 'on', 'of', 'to', 'by', 'an', 'be', 'is', 'it', 'up'];

    /**
     * Drop old, future-dated, empty and unwanted items. $now and the window are Unix seconds.
     * Items without a date are kept (marked) only when $keepUndated.
     */
    public static function filter(array $items, int $now, int $windowHours = 36, bool $keepUndated = true): array
    {
        $out = [];
        $min = $now - $windowHours * 3600;
        foreach ($items as $it) {
            $ts = (int) ($it['ts'] ?? 0);
            if ($ts > $now + 3600) {
                continue;                                   // a date in the future is not trusted
            }
            if ($ts !== 0 && $ts < $min) {
                continue;
            }
            if ($ts === 0 && !$keepUndated) {
                continue;
            }
            $path = (string) (parse_url((string) ($it['link'] ?? ''), PHP_URL_PATH) ?? '');
            if (preg_match(self::EXCLUDE_PATH, $path)) {
                continue;
            }
            $t = (string) ($it['title'] ?? '');
            if (mb_strlen($t) < 12 || preg_match(self::EXCLUDE_TITLE, $t)) {
                continue;
            }
            $out[] = $it;
        }
        return $out;
    }

    /** Significant words of a headline (lower case, no stop words, crude plural folding). */
    public static function tokens(string $title): array
    {
        $t = mb_strtolower($title);
        $t = preg_replace("/['’]s\b/u", '', $t) ?? $t;
        $words = preg_split('/[^\p{L}\p{N}]+/u', $t, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $out = [];
        foreach ($words as $w) {
            if (mb_strlen($w) < 3 && !preg_match('/^\p{N}+$/u', $w) && !in_array($w, ['us', 'uk', 'eu', 'un', 'ai'], true)) {
                continue;
            }
            if (in_array($w, self::STOP, true)) {
                continue;
            }
            // crude stemming for Latin-script words: the first five letters ("evacuated" = "evacuation" = "evacu")
            if (preg_match('/^[a-z]{6,}$/', $w)) {
                $w = substr($w, 0, 5);
            } elseif (mb_strlen($w) > 4 && str_ends_with($w, 's') && !str_ends_with($w, 'ss')) {
                $w = mb_substr($w, 0, -1);
            }
            $out[$w] = true;
        }
        return array_keys($out);
    }

    /** Are two headlines about the same story? */
    public static function similar(array $a, array $b): bool
    {
        if (!$a || !$b) {
            return false;
        }
        $common = count(array_intersect($a, $b));
        $union = count(array_unique(array_merge($a, $b)));
        $overlap = $common / max(1, min(count($a), count($b)));
        return ($common >= 3 && $overlap >= 0.6) || ($common >= 4 && $overlap >= 0.5) || ($union > 0 && $common / $union >= 0.5 && $common >= 2);
    }

    /**
     * Group items into story clusters. $known maps link => existing cluster key (stable ids across runs, so cached
     * summaries are reused). Returns clusters: {key, items[], tokens[], sources[], first_ts, last_ts}.
     */
    public static function cluster(array $items, array $known = []): array
    {
        // better sources first, then newest, so the representative headline is a good one
        usort($items, static fn ($x, $y) => [$x['tier'], -$x['ts']] <=> [$y['tier'], -$y['ts']]);
        $clusters = [];
        $byLink = [];
        foreach ($items as $it) {
            if (isset($byLink[$it['link']])) {
                continue;                                   // the same article in two feeds of one publisher
            }
            $tok = self::tokens((string) $it['title']);
            $hit = null;
            foreach ($clusters as $i => $c) {
                // against the first headline, or against all words of the story so far (the new headline mostly made of them)
                $inUnion = count(array_intersect($tok, $c['tokens']));
                if (self::similar($tok, $c['tokens0']) || ($inUnion >= 5 && $inUnion / max(1, count($tok)) >= 0.6)) {
                    $hit = $i;
                    break;
                }
            }
            if ($hit === null) {
                $clusters[] = ['items' => [$it], 'tokens0' => $tok, 'tokens' => $tok];
                $hit = count($clusters) - 1;
            } else {
                $clusters[$hit]['items'][] = $it;
                $clusters[$hit]['tokens'] = array_values(array_unique(array_merge($clusters[$hit]['tokens'], $tok)));
            }
            $byLink[$it['link']] = $hit;
        }
        $out = [];
        foreach ($clusters as $c) {
            $key = '';
            foreach ($c['items'] as $it) {
                if (isset($known[$it['link']])) {
                    $key = (string) $known[$it['link']];
                    break;
                }
            }
            if ($key === '') {
                $key = substr(hash('sha256', $c['items'][0]['link']), 0, 12);
            }
            $ts = array_filter(array_map(static fn ($x) => (int) $x['ts'], $c['items']));
            $out[] = [
                'key' => $key,
                'items' => $c['items'],
                'tokens' => $c['tokens'],
                'sources' => array_values(array_unique(array_map(static fn ($x) => $x['src'], $c['items']))),
                'first_ts' => $ts ? min($ts) : 0,
                'last_ts' => $ts ? max($ts) : 0,
            ];
        }
        return $out;
    }

    /** Importance score and a category guess for a cluster. */
    public static function score(array $c, int $now): array
    {
        $text = ' ' . mb_strtolower(implode(' ', array_map(static fn ($x) => $x['title'] . ' ' . $x['snippet'], $c['items']))) . ' ';
        $score = 0.0;
        $best = ['top', 0];
        foreach (self::SIGNALS as $cat => $words) {
            $catPts = 0;
            foreach ($words as $w => $pts) {
                // short words must be whole words ("war" is not "warns"); longer ones may be prefixes ("terror…")
                $re = mb_strlen(trim($w)) <= 4 ? '/\b' . preg_quote(trim($w), '/') . 's?\b/u' : '/\b' . preg_quote(trim($w), '/') . '/u';
                if (preg_match($re, $text)) {
                    $catPts += $pts;
                }
            }
            $catPts = min($catPts, 8);
            $score += $catPts * ($cat === 'cambodia' ? 0.9 : 0.6);
            if ($catPts > $best[1]) {
                $best = [$cat, $catPts];
            }
        }
        $n = count($c['sources']);
        $score += min(5, $n - 1) * 3;                    // several independent outlets = genuinely important
        $tiers = array_map(static fn ($x) => (int) $x['tier'], $c['items']);
        $score += (min($tiers) === 1 ? 2 : 1);
        if ($c['last_ts'] && $now - $c['last_ts'] < 12 * 3600) {
            $score += 1;
        }
        if (!$c['last_ts']) {
            $score -= 1;                                 // no date in the feed
        }
        return ['score' => round($score, 2), 'guess' => $best[0]];
    }

    /** Filter + cluster + score, best first. */
    public static function rank(array $items, int $now, array $known = [], int $windowHours = 36): array
    {
        $cl = self::cluster(self::filter($items, $now, $windowHours), $known);
        foreach ($cl as &$c) {
            $c += self::score($c, $now);
        }
        unset($c);
        usort($cl, static fn ($a, $b) => $b['score'] <=> $a['score']);
        return $cl;
    }
}
