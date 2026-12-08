<?php
declare(strict_types=1);

/**
 * Single-user password authentication with brute-force protection
 * and idle/absolute session expiry.
 */
final class Auth
{
    private const AUTH_FILE = 'auth.json';

    public static function passwordConfigured(): bool
    {
        $a = Store::read(self::AUTH_FILE);
        return !empty($a['hash']);
    }

    public static function setPassword(string $password): void
    {
        if (mb_strlen($password) < 8) {
            throw new InvalidArgumentException('password_too_short');
        }
        $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
        $hash = password_hash($password, $algo);
        Store::write(self::AUTH_FILE, [
            'hash' => $hash,
            'created' => gmdate('c'),
            // Changing the password invalidates every existing session.
            'generation' => bin2hex(random_bytes(8)),
        ]);
    }

    /** One wrong password or wrong sign-in code: per-address back-off and a global limit. */
    public static function countFailure(): void
    {
        $cfg = app_config();
        $now = time();
        $ipKey = 'throttle/' . substr(hash('sha256', client_ip() . '|mas'), 0, 32) . '.json';
        $globalKey = 'throttle/global.json';
        $max = max(3, (int) $cfg['login_max_attempts']);
        $lock = max(1, (int) $cfg['login_lockout_minutes']) * 60;
        Store::update($ipKey, static function (array $t) use ($now, $max, $lock) {
            if (($t['first'] ?? 0) < $now - 3600) {
                $t = ['fails' => 0, 'first' => $now, 'lockouts' => $t['lockouts'] ?? 0];
            }
            $t['fails'] = ($t['fails'] ?? 0) + 1;
            if ($t['fails'] >= $max) {
                $t['lockouts'] = ($t['lockouts'] ?? 0) + 1;
                // Exponential back-off: 15, 30, 60 … minutes (max 24h).
                $t['until'] = $now + min(86400, $lock * (2 ** ($t['lockouts'] - 1)));
                $t['fails'] = 0;
                SecLog::add('locked');
            }
            return $t;
        });
        // Global limit protects against distributed guessing.
        Store::update($globalKey, static function (array $t) use ($now) {
            if (($t['first'] ?? 0) < $now - 3600) {
                $t = ['fails' => 0, 'first' => $now];
            }
            $t['fails'] = ($t['fails'] ?? 0) + 1;
            if ($t['fails'] >= 30) {
                $t['until'] = $now + 1800;
                $t['fails'] = 0;
            }
            return $t;
        });
    }

    /**
     * Confirm the password of someone already signed in (Settings actions). Same lock-out and failure counting as
     * signing in, but a correct password never clears earlier failures — so alternating the right password with
     * guessed sign-in codes cannot reset the limit.
     * @return array{ok:bool, error?:string, retry_after?:int}
     */
    public static function verifyPassword(string $password): array
    {
        $now = time();
        $ipKey = 'throttle/' . substr(hash('sha256', client_ip() . '|mas'), 0, 32) . '.json';
        foreach ([$ipKey, 'throttle/global.json'] as $k) {
            $t = Store::read($k);
            if (!empty($t['until']) && $t['until'] > $now) {
                return ['ok' => false, 'error' => 'locked', 'retry_after' => $t['until'] - $now];
            }
        }
        $a = Store::read(self::AUTH_FILE);
        if (!empty($a['hash']) && password_verify($password, (string) $a['hash'])) {
            return ['ok' => true];
        }
        SecLog::add('password_check_fail');
        self::countFailure();
        usleep(random_int(300000, 600000));
        return ['ok' => false, 'error' => 'invalid'];
    }

    private static function totpOn(): bool
    {
        require_once __DIR__ . '/Totp.php';
        return Totp::enabled();
    }

    /** v3.5: the password generation, so Claude connector grants end when the password changes. */
    public static function currentGeneration(): string
    {
        return self::generation();
    }

    private static function generation(): string
    {
        return (string) (Store::read(self::AUTH_FILE)['generation'] ?? '');
    }

    /**
     * Verify the password (with the same brute-force protection as a login).
     * With $startSession = false nothing about the current session changes — used to
     * confirm the password before protecting documents on the device or changing it.
     * @return array{ok:bool, error?:string, retry_after?:int}
     */
    public static function login(string $password, bool $startSession = true, ?string $otp = null): array
    {
        $cfg = app_config();
        $now = time();
        $ipKey = 'throttle/' . substr(hash('sha256', client_ip() . '|mas'), 0, 32) . '.json';
        $globalKey = 'throttle/global.json';

        foreach ([$ipKey, $globalKey] as $k) {
            $t = Store::read($k);
            if (!empty($t['until']) && $t['until'] > $now) {
                return ['ok' => false, 'error' => 'locked', 'retry_after' => $t['until'] - $now];
            }
        }

        $a = Store::read(self::AUTH_FILE);
        $ok = !empty($a['hash']) && password_verify($password, (string) $a['hash']);
        // Constant-ish timing when no password is configured.
        if (empty($a['hash'])) {
            password_verify($password, '$2y$10$abcdefghijklmnopqrstuuJ4J4m3lZ6HX3dKk5bS0Q9b8I1G2u7Wa');
        }

        if (!$ok) {
            SecLog::add($startSession ? 'login_fail' : 'password_check_fail');
            self::countFailure();
            usleep(random_int(300000, 600000));
            return ['ok' => false, 'error' => 'invalid'];
        }

        if (password_needs_rehash((string) $a['hash'], defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT)) {
            // Keep generation so existing sessions stay valid.
            $gen = $a['generation'] ?? bin2hex(random_bytes(8));
            $a['hash'] = password_hash($password, defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT);
            $a['generation'] = $gen;
            Store::write(self::AUTH_FILE, $a);
        }
        if (!$startSession) {
            @unlink(Store::path($ipKey));
            return ['ok' => true];
        }
        // v2.1 two-step sign-in: the password was right; a code from the authenticator app (or a backup code) is also needed
        if (self::totpOn()) {
            if ($otp === null || trim($otp) === '') {
                return ['ok' => false, 'error' => 'otp_required'];
            }
            if (Totp::check($otp) === null) {
                SecLog::add('otp_fail');
                self::countFailure();
                usleep(random_int(300000, 600000));
                return ['ok' => false, 'error' => 'otp_invalid'];
            }
        }
        @unlink(Store::path($ipKey));

        session_regenerate_id(true);
        $_SESSION = [
            'auth' => true,
            'gen' => self::generation(),
            'login_at' => $now,
            'last' => $now,
            'csrf' => bin2hex(random_bytes(32)),
            'sid' => bin2hex(random_bytes(12)),
            'touched' => $now,
        ];
        SecLog::add('login_ok');
        SecLog::sessionStart((string) $_SESSION['sid']);
        self::rememberDevice();
        return ['ok' => true];
    }

    /**
     * Change the password. Requires the current password (brute-force protected).
     * Every other session is signed out; the current one stays signed in.
     * @return array{ok:bool, error?:string, retry_after?:int}
     */
    public static function changePassword(string $current, string $new): array
    {
        if (mb_strlen($new) < 10 || strlen($new) > 1024) {   // same minimum as the setup page
            return ['ok' => false, 'error' => 'password_too_short'];
        }
        $r = self::login($current, false);
        if (!$r['ok']) {
            return $r;
        }
        self::setPassword($new);
        $_SESSION['gen'] = self::generation();
        self::deviceFollowGeneration();
        SecLog::add('password_changed');
        SecLog::revoke((string) ($_SESSION['sid'] ?? ''), null);
        return ['ok' => true];
    }

    /**
     * Sign out every other session (Settings → Signed-in sessions). A new generation also ends sessions
     * that started before the session list existed; this session stays signed in.
     */
    public static function revokeOthers(): int
    {
        $a = Store::read(self::AUTH_FILE);
        $a['generation'] = bin2hex(random_bytes(8));
        Store::write(self::AUTH_FILE, $a);
        $_SESSION['gen'] = $a['generation'];
        self::deviceFollowGeneration();
        $n = SecLog::revoke((string) ($_SESSION['sid'] ?? ''), null);
        SecLog::add('sessions_revoked');
        return $n;
    }

    public static function logout(): void
    {
        self::forgetThisDevice();
        if (!empty($_SESSION['auth'])) {
            SecLog::add('logout');
            SecLog::sessionEnd((string) ($_SESSION['sid'] ?? ''));
        }
        $_SESSION = [];
        if (session_status() === PHP_SESSION_ACTIVE) {
            $p = session_get_cookie_params();
            setcookie(session_name(), '', [
                'expires' => time() - 3600,
                'path' => $p['path'],
                'secure' => $p['secure'],
                'httponly' => true,
                'samesite' => 'Strict',
            ]);
            session_destroy();
        }
    }

    /** True if the current session is authenticated and not expired. */
    public static function check(bool $touch = true): bool
    {
        if (empty($_SESSION['auth'])) {
            return self::resumeDevice();
        }
        $cfg = app_config();
        $now = time();
        $idle = max(5, (int) $cfg['session_idle_minutes']) * 60;
        $maxAge = max(1, (int) $cfg['session_max_hours']) * 3600;
        if (($_SESSION['gen'] ?? '') !== self::generation()
            || (!empty($_SESSION['sid']) && SecLog::revoked((string) $_SESSION['sid']))
            || $now - (int) ($_SESSION['last'] ?? 0) > $idle
            || $now - (int) ($_SESSION['login_at'] ?? 0) > $maxAge) {
            $csrf = $_SESSION['csrf'] ?? null;
            $_SESSION = [];
            if ($csrf) {
                $_SESSION['csrf'] = $csrf;
            }
            return self::resumeDevice();
        }
        if ($touch) {
            $_SESSION['last'] = $now;
            if (!empty($_SESSION['sid'])) {
                $t = SecLog::touch((string) $_SESSION['sid'], (int) ($_SESSION['touched'] ?? 0));
                if ($t !== null) {
                    $_SESSION['touched'] = $t;
                }
            }
        }
        return true;
    }

    public static function requireAuth(): void
    {
        if (!self::check()) {
            json_out(['error' => 'unauthorized'], 401);
        }
    }

    // ------------------------------------------------------------------ v3.4.2 stay signed in on this device
    // Owner decision (7 December 2026): sign in once per device, then the device stays signed in. A random 256-bit
    // device token is kept in an HttpOnly, Secure, SameSite=Strict cookie; the server stores only its SHA-256.
    // When the normal session has ended (idle, 12-hour limit, browser closed) the token starts a new session
    // silently. Changing the password or "sign out everywhere" ends every other device; signing out (or signing a
    // session out from Settings) forgets that device. 'stay_signed_in' => false in config.php turns this off.
    private const DEV_DIR = 'devices';
    // v3.5.1: how long a device stays remembered without being used ('remember_days', default 90, at most 400 —
    // browsers keep a cookie at most 400 days). Renewed on every resume, so a device in use never expires.
    private static function devDays(): int
    {
        return max(1, min(400, (int) (app_config()['remember_days'] ?? 90)));
    }

    /**
     * v3.5.1: ON unless config.php says 'stay_signed_in' => false. Before, a config.php written by an older version
     * (no such line, as on the live site) meant OFF: the screen locked after 10 minutes and the session ended after
     * 30 idle minutes or when the browser closed, so the password was asked again and again.
     */
    public static function stayOn(): bool
    {
        return (app_config()['stay_signed_in'] ?? true) !== false;
    }

    private static function devCookieName(): string
    {
        return is_https() ? '__Host-masdev' : 'masdev';
    }

    private static function devKey(string $hash): string
    {
        return self::DEV_DIR . '/' . $hash . '.json';
    }

    private static function devCookie(string $value, int $expires): void
    {
        if (headers_sent()) {
            return;
        }
        setcookie(self::devCookieName(), $value, [
            'expires' => $expires,
            'path' => '/',
            'secure' => is_https(),
            'httponly' => true,
            'samesite' => 'Strict',
        ]);
    }

    /** The hash of this request's device token, or '' when there is none (or it is malformed). */
    private static function devHash(): string
    {
        $tok = (string) ($_COOKIE[self::devCookieName()] ?? '');
        return preg_match('/^[0-9a-f]{64}$/', $tok) ? hash('sha256', $tok) : '';
    }

    private static function rememberDevice(): void
    {
        if (!self::stayOn()) {
            return;
        }
        $old = self::devHash();
        if ($old !== '') {
            @unlink(Store::path(self::devKey($old)));
        }
        $tok = bin2hex(random_bytes(32));
        $hash = hash('sha256', $tok);
        $now = time();
        Store::write(self::devKey($hash), ['gen' => self::generation(), 'sid' => (string) ($_SESSION['sid'] ?? ''), 'at' => $now, 'used' => $now]);
        $_SESSION['dev'] = $hash;
        self::devCookie($tok, $now + self::devDays() * 86400);
    }

    /** Start a new session from a remembered device. */
    private static function resumeDevice(): bool
    {
        if (!self::stayOn() || session_status() !== PHP_SESSION_ACTIVE) {
            return false;
        }
        $hash = self::devHash();
        if ($hash === '') {
            return false;
        }
        $rec = Store::read(self::devKey($hash));
        $gen = self::generation();
        if (!$rec || $gen === '' || ($rec['gen'] ?? '') !== $gen || (!empty($rec['sid']) && SecLog::revoked((string) $rec['sid']))) {
            @unlink(Store::path(self::devKey($hash)));
            self::devCookie('', time() - 3600);
            return false;
        }
        $now = time();
        $csrf = (string) ($_SESSION['csrf'] ?? '');
        // new session id (no fixation); the old file keeps its expired state, so a request racing this one also resumes
        session_regenerate_id(false);
        $_SESSION = [
            'auth' => true,
            'gen' => $gen,
            'login_at' => $now,
            'last' => $now,
            'csrf' => $csrf !== '' ? $csrf : bin2hex(random_bytes(32)),
            'sid' => bin2hex(random_bytes(12)),
            'touched' => $now,
            'dev' => $hash,
            'resumed' => true,
        ];
        SecLog::sessionStart((string) $_SESSION['sid']);
        $rec['sid'] = $_SESSION['sid'];
        $rec['used'] = $now;
        Store::write(self::devKey($hash), $rec);
        self::devCookie((string) $_COOKIE[self::devCookieName()], $now + self::devDays() * 86400);
        return true;
    }

    /** After a password change or "sign out everywhere": this device stays signed in, every other one does not. */
    private static function deviceFollowGeneration(): void
    {
        $hash = self::devHash();
        if ($hash === '') {
            self::rememberDevice();
            return;
        }
        $rec = Store::read(self::devKey($hash));
        if ($rec) {
            $rec['gen'] = self::generation();
            $rec['sid'] = (string) ($_SESSION['sid'] ?? '');
            Store::write(self::devKey($hash), $rec);
        } else {
            self::rememberDevice();
        }
    }

    private static function forgetThisDevice(): void
    {
        $hash = self::devHash();
        if ($hash !== '') {
            @unlink(Store::path(self::devKey($hash)));
        }
        if (isset($_COOKIE[self::devCookieName()])) {
            self::devCookie('', time() - 3600);
        }
    }

    /** A session signed out from Settings: the device it belonged to is forgotten too. @param list<string> $sids */
    public static function forgetDevicesOf(array $sids): void
    {
        if (!$sids) {
            return;
        }
        // Store flattens 'devices/<hash>.json' to 'devices_<hash>.json' in the storage folder
        foreach (glob(Store::path(self::DEV_DIR) . '_*.json') ?: [] as $f) {
            $r = json_decode((string) @file_get_contents($f), true);
            if (is_array($r) && in_array((string) ($r['sid'] ?? ''), $sids, true)) {
                @unlink($f);
            }
        }
    }
}
