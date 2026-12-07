<?php
declare(strict_types=1);

/**
 * v3.5 Claude connector: a small OAuth 2.1 authorisation server for one owner.
 *
 * - Claude registers itself (dynamic client registration, public client, no secret). Only the redirect addresses in
 *   'claude_redirect_uris' are accepted, so nobody can register a look-alike app that sends codes elsewhere.
 * - The owner approves on our own sign-in page with the ChandyDocument password (and the two-step code when it is
 *   switched on) and chooses what Claude may do (scopes).
 * - Codes: single use, 10 minutes, PKCE S256 required. Access tokens: 1 hour. Refresh tokens: 30 days, replaced on
 *   every use; using an old one again ends the whole connection (stolen-token detection).
 * - Only SHA-256 hashes of codes and tokens are stored. Changing the password ends every connection.
 * - The connector holds NO encryption key and cannot read the encrypted library. Library, calendar, tasks and
 *   drafts are reached only through an open, signed-in ChandyDocument device (Bridge.php).
 */
final class ClaudeOAuth
{
    public const FILE = 'claude.json';
    public const ACTIVITY = 'claude_activity.json';
    public const CODE_TTL = 600;
    public const ACCESS_TTL = 3600;
    public const REFRESH_TTL = 30 * 86400;

    /** What the owner can allow. Keys are the OAuth scope names. */
    public const SCOPES = [
        'news' => ['km' => 'អានព័ត៌មាន និងកែការកំណត់ព័ត៌មាន', 'en' => 'Read the news briefings and change news preferences'],
        'library' => ['km' => 'ស្វែងរក និងរៀបចំឯកសារ និងថត (មិនរួមឯកសារសម្ងាត់)', 'en' => 'Search and organise documents and folders (never confidential ones)'],
        'calendar' => ['km' => 'ប្រតិទិន កិច្ចប្រជុំ និងកិច្ចការ', 'en' => 'Calendar, meetings and tasks'],
        'writing' => ['km' => 'រៀបចំសេចក្តីព្រាងរបាយការណ៍ និងលិខិត', 'en' => 'Prepare report and letter drafts'],
        'settings' => ['km' => 'ប្តូរការកំណត់កម្មវិធី (ភាសា ទំហំអក្សរ ពណ៌)', 'en' => 'Change app preferences (language, text size, theme)'],
        'diagnostics' => ['km' => 'ពិនិត្យបញ្ហាកម្មវិធី', 'en' => 'Check the app for problems'],
    ];

    // ------------------------------------------------------------------ configuration
    public static function available(): bool
    {
        return (app_config()['claude_connector'] ?? false) === true;
    }

    /** The owner's switch in Settings (off until turned on). */
    public static function enabled(): bool
    {
        return self::available() && !empty(Store::readShared(self::FILE)['enabled']);
    }

    public static function askAll(): bool
    {
        return !empty(Store::readShared(self::FILE)['ask_all']);
    }

    public static function setOptions(array $in): array
    {
        $s = Store::update(self::FILE, static function (array $d) use ($in) {
            if (array_key_exists('enabled', $in)) {
                $d['enabled'] = (bool) $in['enabled'];
                if (!$d['enabled']) {
                    // switching off ends every connection at once
                    $d['grants'] = [];
                    $d['access'] = [];
                    $d['codes'] = [];
                }
            }
            if (array_key_exists('ask_all', $in)) {
                $d['ask_all'] = (bool) $in['ask_all'];
            }
            return $d;
        });
        return ['enabled' => !empty($s['enabled']) && self::available(), 'ask_all' => !empty($s['ask_all'])];
    }

    /** https://host (no trailing slash). 'public_url' in config.php wins over the request's host name. */
    public static function base(): string
    {
        $u = rtrim((string) (app_config()['public_url'] ?? ''), '/');
        if ($u !== '') {
            return $u;
        }
        $host = (string) ($_SERVER['HTTP_HOST'] ?? 'localhost');
        if (!preg_match('/^[A-Za-z0-9.\-]+(:\d{1,5})?$/', $host)) {
            $host = 'localhost';
        }
        return (is_https() ? 'https' : 'http') . '://' . strtolower($host);
    }

    public static function resource(): string
    {
        return self::base() . '/mcp';
    }

    public static function redirectAllowed(string $uri): bool
    {
        $list = (array) (app_config()['claude_redirect_uris'] ?? []);
        return in_array($uri, $list, true);
    }

    public static function normScopes(string $s): array
    {
        $want = preg_split('/[\s,]+/', trim($s)) ?: [];
        $out = array_values(array_intersect(array_keys(self::SCOPES), $want));
        return $out;
    }

    // ------------------------------------------------------------------ metadata (RFC 9728, RFC 8414)
    public static function protectedResourceMetadata(): array
    {
        return [
            'resource' => self::resource(),
            'authorization_servers' => [self::base()],
            'scopes_supported' => array_keys(self::SCOPES),
            'bearer_methods_supported' => ['header'],
            'resource_name' => 'ChandyDocument',
        ];
    }

    public static function serverMetadata(): array
    {
        $b = self::base();
        return [
            'issuer' => $b,
            'authorization_endpoint' => $b . '/oauth/authorize',
            'token_endpoint' => $b . '/oauth/token',
            'registration_endpoint' => $b . '/oauth/register',
            'revocation_endpoint' => $b . '/oauth/revoke',
            'response_types_supported' => ['code'],
            'grant_types_supported' => ['authorization_code', 'refresh_token'],
            'code_challenge_methods_supported' => ['S256'],
            'token_endpoint_auth_methods_supported' => ['none'],
            'revocation_endpoint_auth_methods_supported' => ['none'],
            'scopes_supported' => array_merge(array_keys(self::SCOPES), ['offline_access']),
            'authorization_response_iss_parameter_supported' => true,
            'service_documentation' => $b . '/',
        ];
    }

    // ------------------------------------------------------------------ dynamic client registration (RFC 7591)
    /** @return array{0:int,1:array} status, body */
    public static function register(array $in): array
    {
        if (!self::available()) {
            return [403, ['error' => 'access_denied', 'error_description' => 'The Claude connector is switched off on this website.']];
        }
        if (!self::hit('reg', 20, 3600)) {
            return [429, ['error' => 'slow_down', 'error_description' => 'Too many registrations. Try again later.']];
        }
        $uris = $in['redirect_uris'] ?? null;
        if (!is_array($uris) || !$uris || count($uris) > 5) {
            return [400, ['error' => 'invalid_redirect_uri', 'error_description' => 'redirect_uris is required.']];
        }
        foreach ($uris as $u) {
            if (!is_string($u) || !self::redirectAllowed($u)) {
                return [400, ['error' => 'invalid_redirect_uri', 'error_description' => 'Only Claude is allowed to connect to this website.']];
            }
        }
        $method = (string) ($in['token_endpoint_auth_method'] ?? 'none');
        if ($method !== 'none') {
            // a confidential client is offered nothing better: we issue no secrets
            $method = 'none';
        }
        $name = mb_substr(trim(preg_replace('/[\x00-\x1F\x7F<>]/u', '', (string) ($in['client_name'] ?? 'Claude')) ?? ''), 0, 60) ?: 'Claude';
        $id = 'cd_' . bin2hex(random_bytes(16));
        $now = time();
        Store::update(self::FILE, static function (array $d) use ($id, $uris, $name, $now) {
            $d['clients'] = (array) ($d['clients'] ?? []);
            $d['clients'][$id] = ['name' => $name, 'redirect_uris' => array_values($uris), 'created' => $now];
            // keep at most 20 registrations: drop the oldest that no live connection uses
            if (count($d['clients']) > 20) {
                $used = array_column((array) ($d['grants'] ?? []), 'client_id');
                uasort($d['clients'], static fn ($a, $b) => $a['created'] <=> $b['created']);
                foreach (array_keys($d['clients']) as $k) {
                    if (count($d['clients']) <= 20) {
                        break;
                    }
                    if (!in_array($k, $used, true)) {
                        unset($d['clients'][$k]);
                    }
                }
            }
            return $d;
        });
        return [201, [
            'client_id' => $id,
            'client_id_issued_at' => $now,
            'client_name' => $name,
            'redirect_uris' => array_values($uris),
            'grant_types' => ['authorization_code', 'refresh_token'],
            'response_types' => ['code'],
            'token_endpoint_auth_method' => $method,
        ]];
    }

    public static function client(string $id): ?array
    {
        $c = Store::readShared(self::FILE)['clients'][$id] ?? null;
        return is_array($c) ? $c : null;
    }

    // ------------------------------------------------------------------ authorisation request (checked on GET and POST)
    /**
     * Validate an authorisation request. Returns [error|null, request]. When the error is 'redirect' the client and
     * redirect address are valid, so the error may be sent back to Claude; any other error is shown on our page only.
     */
    public static function checkRequest(array $q): array
    {
        $r = [
            'client_id' => (string) ($q['client_id'] ?? ''),
            'redirect_uri' => (string) ($q['redirect_uri'] ?? ''),
            'state' => mb_substr((string) ($q['state'] ?? ''), 0, 500),
            'code_challenge' => (string) ($q['code_challenge'] ?? ''),
            'method' => (string) ($q['code_challenge_method'] ?? ''),
            'scope' => (string) ($q['scope'] ?? ''),
            'resource' => (string) ($q['resource'] ?? ''),
            'response_type' => (string) ($q['response_type'] ?? ''),
        ];
        $c = $r['client_id'] !== '' ? self::client($r['client_id']) : null;
        if (!$c) {
            return ['unknown_client', $r];
        }
        if (!in_array($r['redirect_uri'], (array) $c['redirect_uris'], true) || !self::redirectAllowed($r['redirect_uri'])) {
            return ['bad_redirect', $r];
        }
        if ($r['response_type'] !== 'code') {
            return ['redirect:unsupported_response_type', $r];
        }
        if ($r['method'] !== 'S256' || !preg_match('/^[A-Za-z0-9\-._~]{43,128}$/', $r['code_challenge'])) {
            return ['redirect:invalid_request', $r];
        }
        if ($r['resource'] !== '' && rtrim($r['resource'], '/') !== self::resource()) {
            return ['redirect:invalid_target', $r];
        }
        $r['scopes'] = self::normScopes($r['scope']);
        if (!$r['scopes']) {
            $r['scopes'] = array_keys(self::SCOPES);   // Claude often asks for none: offer everything, owner unticks
        }
        $r['client_name'] = (string) $c['name'];
        return [null, $r];
    }

    /** Signed, time-limited copy of the request for the approval form (no PHP session on this page). */
    public static function formToken(array $r): string
    {
        $body = base64_encode(json_encode(['r' => array_intersect_key($r, array_flip(['client_id', 'redirect_uri', 'state', 'code_challenge', 'method', 'scope', 'resource', 'response_type'])), 'exp' => time() + 900, 'n' => bin2hex(random_bytes(8))], JSON_UNESCAPED_SLASHES));
        return $body . '.' . hash_hmac('sha256', $body, self::secret());
    }

    public static function readFormToken(string $t): ?array
    {
        $p = explode('.', $t, 2);
        if (count($p) !== 2 || !hash_equals(hash_hmac('sha256', $p[0], self::secret()), $p[1])) {
            return null;
        }
        $d = json_decode((string) base64_decode($p[0], true), true);
        if (!is_array($d) || (int) ($d['exp'] ?? 0) < time() || !is_array($d['r'] ?? null)) {
            return null;
        }
        return $d['r'];
    }

    public static function errorRedirect(array $r, string $error): string
    {
        return self::addQuery($r['redirect_uri'], ['error' => $error, 'state' => $r['state'] !== '' ? $r['state'] : null, 'iss' => self::base()]);
    }

    /** Owner approved: one code, valid 10 minutes, usable once. */
    public static function issueCode(array $r, array $scopes): string
    {
        $code = self::rand();
        $now = time();
        Store::update(self::FILE, static function (array $d) use ($code, $r, $scopes, $now) {
            $d['codes'] = array_filter((array) ($d['codes'] ?? []), static fn ($c) => ($c['exp'] ?? 0) > $now);
            $d['codes'][hash('sha256', $code)] = ['client_id' => $r['client_id'], 'redirect_uri' => $r['redirect_uri'], 'challenge' => $r['code_challenge'],
                'scopes' => array_values($scopes), 'exp' => $now + self::CODE_TTL, 'gen' => Auth::currentGeneration()];
            return $d;
        });
        self::log('connect', true, ['client' => (string) $r['client_name']]);
        return self::addQuery($r['redirect_uri'], ['code' => $code, 'state' => $r['state'] !== '' ? $r['state'] : null, 'iss' => self::base()]);
    }

    // ------------------------------------------------------------------ token endpoint
    /** @return array{0:int,1:array} */
    public static function token(array $in): array
    {
        if (!self::enabled()) {
            return [400, ['error' => 'invalid_grant', 'error_description' => 'Claude is switched off in ChandyDocument Settings.']];
        }
        if (!self::hit('tok', 120, 3600)) {
            return [429, ['error' => 'slow_down']];
        }
        $type = (string) ($in['grant_type'] ?? '');
        if ($type === 'authorization_code') {
            return self::tokenFromCode($in);
        }
        if ($type === 'refresh_token') {
            return self::tokenFromRefresh($in);
        }
        return [400, ['error' => 'unsupported_grant_type']];
    }

    private static function tokenFromCode(array $in): array
    {
        $code = (string) ($in['code'] ?? '');
        $verifier = (string) ($in['code_verifier'] ?? '');
        $client = (string) ($in['client_id'] ?? '');
        $redirect = (string) ($in['redirect_uri'] ?? '');
        if ($code === '' || $verifier === '' || !preg_match('/^[A-Za-z0-9\-._~]{43,128}$/', $verifier)) {
            return [400, ['error' => 'invalid_request']];
        }
        $now = time();
        $h = hash('sha256', $code);
        $found = null;
        Store::update(self::FILE, static function (array $d) use ($h, &$found) {
            $found = $d['codes'][$h] ?? null;
            unset($d['codes'][$h]);                       // single use, whatever happens next
            return $d;
        });
        if (!is_array($found) || $found['exp'] < $now || $found['gen'] !== Auth::currentGeneration()) {
            return [400, ['error' => 'invalid_grant']];
        }
        if (($client !== '' && $client !== $found['client_id']) || ($redirect !== '' && $redirect !== $found['redirect_uri'])) {
            return [400, ['error' => 'invalid_grant']];
        }
        $calc = rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');
        if (!hash_equals($found['challenge'], $calc)) {
            return [400, ['error' => 'invalid_grant', 'error_description' => 'PKCE check failed.']];
        }
        $c = self::client($found['client_id']);
        $gid = 'g_' . bin2hex(random_bytes(8));
        return [200, self::issueTokens($gid, ['client_id' => $found['client_id'], 'client_name' => $c['name'] ?? 'Claude', 'scopes' => $found['scopes'],
            'gen' => $found['gen'], 'created' => $now])];
    }

    private static function tokenFromRefresh(array $in): array
    {
        $rt = (string) ($in['refresh_token'] ?? '');
        if ($rt === '') {
            return [400, ['error' => 'invalid_request']];
        }
        $h = hash('sha256', $rt);
        $now = time();
        $hit = null;
        $reuse = false;
        Store::update(self::FILE, static function (array $d) use ($h, $now, &$hit, &$reuse) {
            foreach ((array) ($d['grants'] ?? []) as $gid => $g) {
                if (($g['refresh'] ?? '') === $h) {
                    $hit = [$gid, $g];
                    return $d;
                }
                if (in_array($h, (array) ($g['old'] ?? []), true)) {
                    // an already-used refresh token came back: someone copied it. End this connection.
                    $reuse = true;
                    unset($d['grants'][$gid]);
                    $d['access'] = array_filter((array) ($d['access'] ?? []), static fn ($a) => ($a['g'] ?? '') !== $gid);
                    return $d;
                }
            }
            return $d;
        });
        if ($reuse) {
            self::log('refresh_reused', false, []);
            return [400, ['error' => 'invalid_grant', 'error_description' => 'This connection was ended for safety. Connect Claude again.']];
        }
        if (!$hit) {
            return [400, ['error' => 'invalid_grant']];
        }
        [$gid, $g] = $hit;
        if (($g['refresh_exp'] ?? 0) < $now || ($g['gen'] ?? '') !== Auth::currentGeneration()) {
            self::revokeGrant($gid);
            return [400, ['error' => 'invalid_grant']];
        }
        $want = isset($in['scope']) ? self::normScopes((string) $in['scope']) : $g['scopes'];
        $g['scopes'] = array_values(array_intersect($g['scopes'], $want ?: $g['scopes']));   // may only narrow
        return [200, self::issueTokens($gid, $g)];
    }

    private static function issueTokens(string $gid, array $g): array
    {
        $at = self::rand();
        $rt = self::rand();
        $now = time();
        Store::update(self::FILE, static function (array $d) use ($gid, $g, $at, $rt, $now) {
            $old = (array) ($d['grants'][$gid]['old'] ?? []);
            if (!empty($d['grants'][$gid]['refresh'])) {
                $old[] = $d['grants'][$gid]['refresh'];
            }
            $g['old'] = array_slice($old, -20);
            $g['refresh'] = hash('sha256', $rt);
            $g['refresh_exp'] = $now + self::REFRESH_TTL;
            $g['last_used'] = $g['last_used'] ?? $now;
            $d['grants'][$gid] = $g;
            $d['access'] = array_filter((array) ($d['access'] ?? []), static fn ($a) => ($a['exp'] ?? 0) > $now && ($a['g'] ?? '') !== $gid);
            $d['access'][hash('sha256', $at)] = ['g' => $gid, 'exp' => $now + self::ACCESS_TTL];
            return $d;
        });
        return ['access_token' => $at, 'token_type' => 'Bearer', 'expires_in' => self::ACCESS_TTL, 'refresh_token' => $rt, 'scope' => implode(' ', $g['scopes'])];
    }

    public static function revokeToken(string $t): void
    {
        $h = hash('sha256', $t);
        $gid = null;
        $d = Store::readShared(self::FILE);
        if (isset($d['access'][$h])) {
            $gid = $d['access'][$h]['g'];
        }
        foreach ((array) ($d['grants'] ?? []) as $k => $g) {
            if (($g['refresh'] ?? '') === $h) {
                $gid = $k;
            }
        }
        if ($gid) {
            self::revokeGrant($gid);
        }
    }

    public static function revokeGrant(string $gid): bool
    {
        $had = false;
        Store::update(self::FILE, static function (array $d) use ($gid, &$had) {
            $had = isset($d['grants'][$gid]);
            unset($d['grants'][$gid]);
            $d['access'] = array_filter((array) ($d['access'] ?? []), static fn ($a) => ($a['g'] ?? '') !== $gid);
            return $d;
        });
        if ($had) {
            self::log('disconnect', true, []);
        }
        return $had;
    }

    // ------------------------------------------------------------------ bearer check for /mcp
    /** Returns the grant (with 'id') for a valid access token, or null. */
    public static function bearer(string $header): ?array
    {
        if (!self::enabled() || !preg_match('/^Bearer\s+([A-Za-z0-9\-_]{20,200})$/', trim($header), $m)) {
            return null;
        }
        $d = Store::readShared(self::FILE);
        $a = $d['access'][hash('sha256', $m[1])] ?? null;
        if (!is_array($a) || $a['exp'] < time()) {
            return null;
        }
        $g = $d['grants'][$a['g']] ?? null;
        if (!is_array($g) || ($g['gen'] ?? '') !== Auth::currentGeneration()) {
            return null;
        }
        $g['id'] = $a['g'];
        if (time() - (int) ($g['last_used'] ?? 0) > 300) {
            Store::update(self::FILE, static function (array $d) use ($a) {
                if (isset($d['grants'][$a['g']])) {
                    $d['grants'][$a['g']]['last_used'] = time();
                }
                return $d;
            });
        }
        return $g;
    }

    /** Connected Claude accounts for Settings (no tokens). */
    public static function grants(): array
    {
        $out = [];
        foreach ((array) (Store::readShared(self::FILE)['grants'] ?? []) as $id => $g) {
            $out[] = ['id' => $id, 'name' => (string) ($g['client_name'] ?? 'Claude'), 'scopes' => $g['scopes'] ?? [], 'created' => (int) ($g['created'] ?? 0), 'last_used' => (int) ($g['last_used'] ?? 0)];
        }
        usort($out, static fn ($a, $b) => $b['last_used'] <=> $a['last_used']);
        return $out;
    }

    // ------------------------------------------------------------------ activity (what was done, never content)
    public static function log(string $what, bool $ok, array $extra): void
    {
        $row = ['at' => time(), 'what' => mb_substr($what, 0, 40), 'ok' => $ok] + array_map(static fn ($v) => is_string($v) ? mb_substr($v, 0, 80) : $v, $extra);
        Store::update(self::ACTIVITY, static function (array $d) use ($row) {
            $d[] = $row;
            return array_slice($d, -200);
        });
    }

    public static function activity(int $n = 50): array
    {
        return array_reverse(array_slice(Store::read(self::ACTIVITY), -$n));
    }

    // ------------------------------------------------------------------ helpers
    public static function rand(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }

    private static function secret(): string
    {
        $s = Store::read('claude_secret.json');
        if (empty($s['k'])) {
            $s = Store::update('claude_secret.json', static fn (array $d) => !empty($d['k']) ? $d : ['k' => bin2hex(random_bytes(32))]);
        }
        return (string) $s['k'];
    }

    /** Fixed-window counter per client address. */
    public static function hit(string $what, int $max, int $window): bool
    {
        $key = 'throttle/claude_' . $what . '_' . substr(hash('sha256', client_ip() . '|c'), 0, 24) . '.json';
        $now = time();
        $ok = true;
        Store::update($key, static function (array $t) use ($now, $max, $window, &$ok) {
            if (($t['first'] ?? 0) < $now - $window) {
                $t = ['n' => 0, 'first' => $now];
            }
            $t['n'] = ($t['n'] ?? 0) + 1;
            $ok = $t['n'] <= $max;
            return $t;
        });
        return $ok;
    }

    private static function addQuery(string $url, array $p): string
    {
        $p = array_filter($p, static fn ($v) => $v !== null);
        return $url . (str_contains($url, '?') ? '&' : '?') . http_build_query($p, '', '&', PHP_QUERY_RFC3986);
    }
}
