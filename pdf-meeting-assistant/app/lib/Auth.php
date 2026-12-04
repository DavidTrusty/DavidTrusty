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
        $n = SecLog::revoke((string) ($_SESSION['sid'] ?? ''), null);
        SecLog::add('sessions_revoked');
        return $n;
    }

    public static function logout(): void
    {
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
            return false;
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
            return false;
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
}
