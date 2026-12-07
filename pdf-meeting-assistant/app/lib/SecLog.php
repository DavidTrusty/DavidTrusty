<?php
declare(strict_types=1);

/**
 * v3.1 sign-in and access history + signed-in sessions.
 *
 * security-log.json: the last 400 security events (sign-in, wrong password, wrong code, lock-out, sign-out,
 * password change, two-step changes, sessions signed out, sync devices added / removed, key change).
 * Each event holds only: time, type, a shortened address (IPv4 last part / IPv6 last 5 groups removed),
 * a short browser + system name, and for some events a device label. Never a password, code, document
 * name or content.
 *
 * sessions.json: the signed-in sessions (random id, sign-in time, last use, shortened address, browser),
 * so one can be signed out from Settings. Revoked ids are refused by Auth::check().
 */
final class SecLog
{
    private const LOG = 'security-log.json';
    private const SESS = 'sessions.json';
    private const MAX = 400;

    public static function maskIp(string $ip): string
    {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            $p = explode('.', $ip);
            return $p[0] . '.' . $p[1] . '.' . $p[2] . '.x';
        }
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
            $full = inet_ntop(inet_pton($ip));
            $g = explode(':', (string) $full);
            return implode(':', array_slice($g, 0, 3)) . ':…';
        }
        return '?';
    }

    /** "Safari · iPad", "Chrome · Android", … (no version numbers, nothing identifying). */
    public static function agent(?string $ua = null): string
    {
        $ua = $ua ?? (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
        $os = match (true) {
            str_contains($ua, 'iPad') || (str_contains($ua, 'Macintosh') && str_contains($ua, 'Mobile')) => 'iPad',
            str_contains($ua, 'iPhone') => 'iPhone',
            str_contains($ua, 'Android') => 'Android',
            str_contains($ua, 'Windows') => 'Windows',
            str_contains($ua, 'Mac OS X') || str_contains($ua, 'Macintosh') => 'Mac',
            str_contains($ua, 'Linux') => 'Linux',
            default => '?',
        };
        $br = match (true) {
            str_contains($ua, 'Edg/') => 'Edge',
            str_contains($ua, 'SamsungBrowser') => 'Samsung Internet',
            str_contains($ua, 'Firefox/') || str_contains($ua, 'FxiOS') => 'Firefox',
            str_contains($ua, 'CriOS') || str_contains($ua, 'Chrome/') => 'Chrome',
            str_contains($ua, 'Safari/') => 'Safari',
            $ua === '' => '?',
            default => 'other',
        };
        return $br . ' · ' . $os;
    }

    public const TYPES = ['login_ok', 'login_fail', 'otp_fail', 'locked', 'logout', 'password_changed', 'password_check_fail',
        'totp_on', 'totp_off', 'totp_renewed', 'session_revoked', 'sessions_revoked', 'device_added', 'device_removed', 'key_changed'];

    public static function add(string $type, array $extra = []): void
    {
        if (!in_array($type, self::TYPES, true)) {
            return;
        }
        $e = ['t' => time(), 'type' => $type, 'ip' => self::maskIp(client_ip()), 'ua' => self::agent()];
        if (isset($extra['label'])) {
            $e['label'] = mb_substr((string) $extra['label'], 0, 60);
        }
        try {
            Store::update(self::LOG, static function (array $log) use ($e) {
                $log[] = $e;
                return array_slice($log, -self::MAX);
            });
        } catch (Throwable $_) {
            // the log must never stop a sign-in
        }
    }

    /** @return list<array> newest first */
    public static function recent(int $n = 100): array
    {
        return array_reverse(array_slice(Store::read(self::LOG), -$n));
    }

    /**
     * Wrong passwords / codes / lock-outs since the sign-in before this one, and that previous sign-in.
     * @return array{prev:?int, fails:int, locked:int}
     */
    public static function sinceLastLogin(): array
    {
        $log = Store::read(self::LOG);
        $okSeen = 0;
        $prev = null;
        $fails = 0;
        $locked = 0;
        for ($i = count($log) - 1; $i >= 0; $i--) {
            $ty = $log[$i]['type'] ?? '';
            if ($ty === 'login_ok') {
                $okSeen++;
                if ($okSeen === 2) {
                    $prev = (int) $log[$i]['t'];
                    break;
                }
                continue;
            }
            if ($okSeen === 1) {
                if ($ty === 'login_fail' || $ty === 'otp_fail' || $ty === 'password_check_fail') {
                    $fails++;
                } elseif ($ty === 'locked') {
                    $locked++;
                }
            }
        }
        return ['prev' => $prev, 'fails' => $fails, 'locked' => $locked];
    }

    // ---- sessions

    public static function sessionStart(string $sid): void
    {
        $now = time();
        $max = max(1, (int) app_config()['session_max_hours']) * 3600;
        $info = ['at' => $now, 'last' => $now, 'ip' => self::maskIp(client_ip()), 'ua' => self::agent()];
        Store::update(self::SESS, static function (array $s) use ($sid, $info, $now, $max) {
            $list = array_filter($s['list'] ?? [], static fn ($x) => ($x['at'] ?? 0) > $now - $max);
            $list[$sid] = $info;
            $rev = array_filter($s['revoked'] ?? [], static fn ($t) => $t > $now - $max);
            return ['list' => $list, 'revoked' => $rev];
        });
    }

    /** Refused: the session was signed out from Settings. */
    public static function revoked(string $sid): bool
    {
        return isset(Store::read(self::SESS)['revoked'][$sid]);
    }

    /** Record use at most every 5 minutes (keeps writes rare on shared hosting). */
    public static function touch(string $sid, int $lastTouch): ?int
    {
        $now = time();
        if ($now - $lastTouch < 300) {
            return null;
        }
        try {
            Store::update(self::SESS, static function (array $s) use ($sid, $now) {
                if (isset($s['list'][$sid])) {
                    $s['list'][$sid]['last'] = $now;
                }
                return $s;
            });
        } catch (Throwable $_) {
        }
        return $now;
    }

    public static function sessionEnd(string $sid): void
    {
        try {
            Store::update(self::SESS, static function (array $s) use ($sid) {
                unset($s['list'][$sid]);
                return $s;
            });
        } catch (Throwable $_) {
        }
    }

    /** @return list<array{id:string, at:int, last:int, ip:string, ua:string, current:bool}> */
    public static function sessions(string $current): array
    {
        $now = time();
        $max = max(1, (int) app_config()['session_max_hours']) * 3600;
        $out = [];
        foreach (Store::read(self::SESS)['list'] ?? [] as $id => $x) {
            if (($x['at'] ?? 0) <= $now - $max) {
                continue;
            }
            // the id shown and used for sign-out is a hash, never the session's own id
            $out[] = ['id' => substr(hash('sha256', 'sess|' . $id), 0, 16), 'at' => (int) $x['at'], 'last' => (int) $x['last'], 'ip' => (string) $x['ip'], 'ua' => (string) $x['ua'], 'current' => $id === $current];
        }
        usort($out, static fn ($a, $b) => $b['last'] <=> $a['last']);
        return $out;
    }

    /** Sign out one session (by its shown id) or every session except $current. */
    public static function revoke(string $current, ?string $shownId): int
    {
        $n = 0;
        $gone = [];
        Store::update(self::SESS, static function (array $s) use ($current, $shownId, &$n, &$gone) {
            foreach ($s['list'] ?? [] as $id => $x) {
                if ($id === $current) {
                    continue;
                }
                if ($shownId === null || substr(hash('sha256', 'sess|' . $id), 0, 16) === $shownId) {
                    $s['revoked'][$id] = time();
                    unset($s['list'][$id]);
                    $gone[] = (string) $id;
                    $n++;
                }
            }
            return $s;
        });
        Auth::forgetDevicesOf($gone);   // v3.4.2: a remembered device signed out from Settings stays signed out
        return $n;
    }
}
