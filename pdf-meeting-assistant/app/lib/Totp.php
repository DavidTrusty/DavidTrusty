<?php
declare(strict_types=1);

/**
 * v2.1 two-step sign-in: time-based one-time codes (RFC 6238 TOTP: HMAC-SHA-1, 30-second steps, 6 digits), the
 * standard used by authenticator apps (Google Authenticator, Microsoft Authenticator, 1Password …). Nothing here is a
 * home-made algorithm; RFC 6238 / RFC 4226 test vectors are checked in tests/totp-test.php.
 *
 * Stored in storage/totp.json (outside the web root, 0600): the secret, the last accepted time step (a code can be
 * used only once) and SHA-256 hashes of one-time backup codes. Off until the owner turns it on in Settings.
 */
final class Totp
{
    private const STEP = 30;
    private const DIGITS = 6;
    private const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    private const FILE = 'totp.json';

    // ------------------------------------------------------------------ stored state (storage/totp.json)
    public static function enabled(): bool
    {
        return !empty(Store::read(self::FILE)['secret']);
    }

    public static function backupLeft(): int
    {
        return count(Store::read(self::FILE)['backup'] ?? []);
    }

    /** Turn on with a confirmed secret; returns the backup codes to show once. */
    public static function enable(string $secret, int $step): array
    {
        $codes = self::newBackupCodes();
        Store::write(self::FILE, ['secret' => $secret, 'last' => $step, 'backup' => array_map(static fn ($c) => hash('sha256', self::normBackup($c)), $codes), 'at' => gmdate('c')]);
        return $codes;
    }

    public static function disable(): void
    {
        Store::write(self::FILE, []);
    }

    public static function renewBackup(): array
    {
        $codes = self::newBackupCodes();
        Store::update(self::FILE, static function (array $t) use ($codes) {
            $t['backup'] = array_map(static fn ($c) => hash('sha256', self::normBackup($c)), $codes);
            return $t;
        });
        return $codes;
    }

    /**
     * Check a code typed at sign-in: a 6-digit code from the app (each step usable once) or a backup code
     * (each usable once, then removed). Returns 'code' | 'backup' | null.
     */
    public static function check(string $typed): ?string
    {
        $res = null;
        Store::update(self::FILE, static function (array $t) use ($typed, &$res) {
            if (empty($t['secret'])) {
                return $t;
            }
            $step = self::verify((string) $t['secret'], $typed, (int) ($t['last'] ?? -1));
            if ($step !== null) {
                $t['last'] = $step;
                $res = 'code';
                return $t;
            }
            $h = hash('sha256', self::normBackup($typed));
            $left = array_values(array_filter($t['backup'] ?? [], static fn ($x) => !hash_equals($x, $h)));
            if (strlen(self::normBackup($typed)) === 10 && count($left) < count($t['backup'] ?? [])) {
                $t['backup'] = $left;
                $res = 'backup';
            }
            return $t;
        });
        return $res;
    }

    // ------------------------------------------------------------------ RFC 6238
    public static function newSecret(): string
    {
        return self::b32encode(random_bytes(20));     // 160 bits, as RFC 4226 recommends
    }

    /** The code for a given time step. */
    public static function code(string $secretB32, int $step): string
    {
        $key = self::b32decode($secretB32);
        $msg = pack('N2', ($step >> 32) & 0xffffffff, $step & 0xffffffff);
        $h = hash_hmac('sha1', $msg, $key, true);
        $o = ord($h[19]) & 0x0f;
        $bin = ((ord($h[$o]) & 0x7f) << 24) | (ord($h[$o + 1]) << 16) | (ord($h[$o + 2]) << 8) | ord($h[$o + 3]);
        return str_pad((string) ($bin % (10 ** self::DIGITS)), self::DIGITS, '0', STR_PAD_LEFT);
    }

    /**
     * Check a code against the current step ±1 (clock drift). Returns the matched step, or null.
     * $lastStep: the last step already used — that step and earlier ones are refused (no replay).
     */
    public static function verify(string $secretB32, string $code, int $lastStep = -1, ?int $now = null): ?int
    {
        $code = preg_replace('/\s+/', '', $code) ?? '';
        if (!preg_match('/^\d{6}$/', $code)) {
            return null;
        }
        $t = intdiv($now ?? time(), self::STEP);
        foreach ([$t - 1, $t, $t + 1] as $s) {
            if ($s > $lastStep && hash_equals(self::code($secretB32, $s), $code)) {
                return $s;
            }
        }
        return null;
    }

    /** otpauth:// address for authenticator apps (the QR code holds exactly this). */
    public static function uri(string $secretB32, string $account = 'owner', string $issuer = 'ChandyDocument'): string
    {
        return 'otpauth://totp/' . rawurlencode($issuer . ':' . $account) . '?secret=' . $secretB32 . '&issuer=' . rawurlencode($issuer) . '&digits=6&period=30&algorithm=SHA1';
    }

    /** @return string[] ten one-time backup codes, shown once (only their hashes are stored) */
    public static function newBackupCodes(): array
    {
        $out = [];
        for ($i = 0; $i < 10; $i++) {
            $raw = '';
            for ($j = 0; $j < 10; $j++) {
                $raw .= self::B32[random_int(0, 31)];
            }
            $out[] = substr($raw, 0, 5) . '-' . substr($raw, 5);
        }
        return $out;
    }

    public static function normBackup(string $c): string
    {
        return strtoupper(preg_replace('/[\s-]+/', '', $c) ?? '');
    }

    public static function b32encode(string $bin): string
    {
        $bits = '';
        foreach (str_split($bin) as $c) {
            $bits .= str_pad(decbin(ord($c)), 8, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bits, 5) as $chunk) {
            $out .= self::B32[bindec(str_pad($chunk, 5, '0'))];
        }
        return $out;
    }

    public static function b32decode(string $s): string
    {
        $s = strtoupper(preg_replace('/[\s=-]+/', '', $s) ?? '');
        $bits = '';
        foreach (str_split($s) as $c) {
            $v = strpos(self::B32, $c);
            if ($v === false) {
                throw new InvalidArgumentException('bad_secret');
            }
            $bits .= str_pad(decbin($v), 5, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bits, 8) as $byte) {
            if (strlen($byte) === 8) {
                $out .= chr(bindec($byte));
            }
        }
        return $out;
    }
}
