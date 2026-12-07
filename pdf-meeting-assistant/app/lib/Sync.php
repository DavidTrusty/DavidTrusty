<?php
declare(strict_types=1);

/**
 * v2.1 secure sync — server side. Stores ONLY data encrypted on the devices:
 *   • records  (encrypted JSON: document details, annotations, notes, calendar …), versioned
 *   • pieces   (encrypted parts of document files), content-addressed by an opaque id
 *   • envelopes (the Library Key wrapped by the recovery code / a family recovery code / v3.3: the account
 *     password, derived on the device — the server never sees the derived key)
 * The server never has the Library Key. It knows only opaque ids, sizes, version numbers and times.
 *
 * Storage: <storage>/sync/index.sqlite (+ r/ records, p/ pieces), outside the web root.
 */
final class Sync
{
    public const BIN_DAYS = 30;
    public const KEEP_VERSIONS = 20;
    public const PAIR_TTL = 600;

    private static ?PDO $db = null;

    public static function dir(): string
    {
        return storage_dir() . '/sync';
    }

    /**
     * v3.5 central library: the server copy is the shared library of every signed-in device, ON unless
     * 'central_library' => false (then the older 'sync_enabled' switch decides, as before v3.5).
     */
    public static function configOn(): bool
    {
        $cfg = app_config();
        return ($cfg['central_library'] ?? true) !== false || !empty($cfg['sync_enabled']);
    }

    public static function available(): bool
    {
        return class_exists('PDO') && in_array('sqlite', PDO::getAvailableDrivers(), true);
    }

    public static function db(): PDO
    {
        if (self::$db) {
            return self::$db;
        }
        $dir = self::dir();
        foreach ([$dir, "$dir/r", "$dir/p"] as $d) {
            if (!is_dir($d)) {
                @mkdir($d, 0700, true);
            }
        }
        $db = new PDO('sqlite:' . $dir . '/index.sqlite', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $db->exec('PRAGMA busy_timeout = 8000');
        $db->exec('PRAGMA journal_mode = WAL');
        $db->exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)');
        $db->exec('CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, label TEXT, token_hash TEXT UNIQUE, created INT, last_seen INT, revoked INT DEFAULT 0)');
        $db->exec('CREATE TABLE IF NOT EXISTS envelopes (kind TEXT PRIMARY KEY, data TEXT, updated INT)');
        $db->exec('CREATE TABLE IF NOT EXISTS objects (oid TEXT PRIMARY KEY, ver INT, seq INT, size INT, deleted INT DEFAULT 0, deleted_at INT, updated INT, dev TEXT)');
        $db->exec('CREATE INDEX IF NOT EXISTS objects_seq ON objects(seq)');
        $db->exec('CREATE TABLE IF NOT EXISTS versions (oid TEXT, ver INT, size INT, created INT, dev TEXT, PRIMARY KEY (oid, ver))');
        $db->exec('CREATE TABLE IF NOT EXISTS pieces (pid TEXT PRIMARY KEY, size INT, created INT)');
        $db->exec('CREATE TABLE IF NOT EXISTS refs (oid TEXT, pid TEXT, PRIMARY KEY (oid, pid))');
        $db->exec('CREATE INDEX IF NOT EXISTS refs_pid ON refs(pid)');
        $db->exec('CREATE TABLE IF NOT EXISTS pairing (code TEXT PRIMARY KEY, pub_new TEXT, pub_old TEXT, box TEXT, created INT, tries INT DEFAULT 0)');
        @chmod($dir . '/index.sqlite', 0600);
        self::$db = $db;
        return $db;
    }

    // ------------------------------------------------------------------ helpers
    public static function validId(string $s, int $min = 16, int $max = 64): bool
    {
        return (bool) preg_match('/^[A-Za-z0-9_-]{' . $min . ',' . $max . '}$/', $s);
    }

    private static function metaGet(string $k): ?string
    {
        $st = self::db()->prepare('SELECT v FROM meta WHERE k = ?');
        $st->execute([$k]);
        $v = $st->fetchColumn();
        return $v === false ? null : (string) $v;
    }

    private static function metaSet(string $k, string $v): void
    {
        self::db()->prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')->execute([$k, $v]);
    }

    private static function nextSeq(): int
    {
        $n = (int) (self::metaGet('seq') ?? '0') + 1;
        self::metaSet('seq', (string) $n);
        return $n;
    }

    private static function recPath(string $oid, int $ver): string
    {
        return self::dir() . '/r/' . substr($oid, 0, 2) . '/' . $oid . '.' . $ver;
    }

    private static function piecePath(string $pid): string
    {
        return self::dir() . '/p/' . substr($pid, 0, 2) . '/' . $pid;
    }

    private static function writeFile(string $path, string $data): void
    {
        $d = dirname($path);
        if (!is_dir($d)) {
            @mkdir($d, 0700, true);
        }
        $tmp = $path . '.tmp' . bin2hex(random_bytes(4));
        if (@file_put_contents($tmp, $data) !== strlen($data) || !@rename($tmp, $path)) {
            @unlink($tmp);
            throw new RuntimeException('storage_not_writable');
        }
        @chmod($path, 0600);
    }

    public static function quota(): int
    {
        return (int) (app_config()['sync_quota_mb'] ?? 15360) * 1024 * 1024;
    }

    public static function used(): int
    {
        $db = self::db();
        $p = (int) $db->query('SELECT COALESCE(SUM(size),0) FROM pieces')->fetchColumn();
        $r = (int) $db->query('SELECT COALESCE(SUM(size),0) FROM versions')->fetchColumn();
        return $p + $r;
    }

    public static function pieceMax(): int
    {
        // a piece travels base64-encoded inside a JSON POST (limit 6 MB in require_post_json_csrf and PHP's post_max_size)
        $toBytes = static function (string $v): int {
            $v = trim($v);
            $n = (int) $v;
            $u = strtolower(substr($v, -1));
            return $u === 'g' ? $n << 30 : ($u === 'm' ? $n << 20 : ($u === 'k' ? $n << 10 : $n));
        };
        $post = $toBytes((string) ini_get('post_max_size')) ?: (8 << 20);
        $limit = (int) min(6 << 20, $post) * 0.7;          // base64 grows by a third, plus JSON
        foreach ([4 << 20, 2 << 20, 1 << 20, 512 << 10] as $s) {
            if ($s + 1024 <= $limit) {
                return $s;
            }
        }
        return 256 << 10;
    }

    // ------------------------------------------------------------------ library and devices
    public static function info(): array
    {
        return [
            'available' => true,
            'library' => self::metaGet('auth_hash') !== null,
            'pieceMax' => self::pieceMax(),
            'quota' => self::quota(),
            'used' => self::metaGet('auth_hash') !== null ? self::used() : 0,
            'binDays' => self::BIN_DAYS,
            // v3.4.3 diagnostics (counts only; the server cannot tell documents from other records — all encrypted)
            'objects' => self::metaGet('auth_hash') !== null ? (int) self::db()->query('SELECT COUNT(*) FROM objects WHERE deleted = 0')->fetchColumn() : 0,
            'devices' => self::metaGet('auth_hash') !== null ? (int) self::db()->query('SELECT COUNT(*) FROM devices WHERE revoked = 0')->fetchColumn() : 0,
            'head' => (int) (self::metaGet('seq') ?? '0'),
            'accountEnvelope' => self::metaGet('auth_hash') !== null && (bool) self::db()->query("SELECT 1 FROM envelopes WHERE kind = 'account'")->fetchColumn(),
        ];
    }

    private static function newDevice(string $label): array
    {
        $id = rtrim(strtr(base64_encode(random_bytes(12)), '+/', '-_'), '=');
        $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $now = time();
        self::db()->prepare('INSERT INTO devices (id, label, token_hash, created, last_seen) VALUES (?, ?, ?, ?, ?)')
            ->execute([$id, $label, hash('sha256', $token), $now, $now]);
        return ['id' => $id, 'token' => $token];
    }

    /** First device: creates the library. $auth = HKDF "auth" key of the Library Key (base64url), stored only as SHA-256. */
    public static function setup(string $auth, array $envelopes, string $label): array
    {
        $db = self::db();
        $db->beginTransaction();
        try {
            if (self::metaGet('auth_hash') !== null) {
                $db->rollBack();
                return ['error' => 'exists'];
            }
            self::metaSet('auth_hash', hash('sha256', $auth));
            foreach ($envelopes as $kind => $data) {
                self::putEnvelopeRaw((string) $kind, (string) $data);
            }
            $dev = self::newDevice($label);
            $db->commit();
            return ['ok' => true, 'device' => $dev];
        } catch (Throwable $e) {
            $db->rollBack();
            throw $e;
        }
    }

    /** Another device that has obtained the Library Key (recovery code or pairing). */
    public static function register(string $auth, string $label): array
    {
        $h = self::metaGet('auth_hash');
        if ($h === null) {
            return ['error' => 'no_library'];
        }
        if (!hash_equals($h, hash('sha256', $auth))) {
            return ['error' => 'bad_key'];
        }
        return ['ok' => true, 'device' => self::newDevice($label)];
    }

    /**
     * The device behind the X-Sync-Device token, or null. Updates last_seen ($light: v3.5 revision checks every few
     * seconds write it at most once a minute, so frequent checks do not turn into frequent database writes).
     */
    public static function device(string $token, bool $light = false): ?array
    {
        if ($token === '' || strlen($token) > 100) {
            return null;
        }
        $st = self::db()->prepare('SELECT id, label, revoked, last_seen FROM devices WHERE token_hash = ?');
        $st->execute([hash('sha256', $token)]);
        $d = $st->fetch(PDO::FETCH_ASSOC);
        if (!$d || (int) $d['revoked'] === 1) {
            return null;
        }
        if (!$light || time() - (int) $d['last_seen'] >= 60) {
            self::db()->prepare('UPDATE devices SET last_seen = ? WHERE id = ?')->execute([time(), $d['id']]);
        }
        unset($d['last_seen']);
        return $d;
    }

    /** v3.5: the library's revision number (one indexed read). A device compares it with its own cursor. */
    public static function head(): int
    {
        return (int) (self::metaGet('seq') ?? '0');
    }

    public static function devices(): array
    {
        return self::db()->query('SELECT id, label, created, last_seen AS lastSeen, revoked FROM devices ORDER BY created')->fetchAll(PDO::FETCH_ASSOC);
    }

    public static function revoke(string $id): bool
    {
        $st = self::db()->prepare('UPDATE devices SET revoked = 1, token_hash = ? WHERE id = ?');
        $st->execute(['revoked:' . bin2hex(random_bytes(16)), $id]);
        return $st->rowCount() === 1;
    }

    public static function relabel(string $id, string $label): void
    {
        self::db()->prepare('UPDATE devices SET label = ? WHERE id = ?')->execute([$label, $id]);
    }

    // ------------------------------------------------------------------ changing the Library Key (v2.1)
    /*
     * Two steps, so the server always keeps a complete copy that some key can open:
     *  1. rotateBegin: proves the current key; removes every OTHER device (they keep their local documents but can no
     *     longer read or write here) and remembers how far the old data goes (rotate_seq). A half-finished earlier
     *     attempt is cleared first.
     *  2. the device uploads everything again under the NEW key (new opaque ids), and reads it back to check.
     *  3. rotateCommit: proves the current key again, switches to the new key and recovery envelopes, and only then
     *     deletes the old data (everything at or before rotate_seq) and the pieces nothing uses any more.
     * Interrupted before 3: the old data and the old recovery code still work. Repeating 3 is harmless.
     */
    public static function rotateBegin(string $auth, string $devId): array
    {
        $db = self::db();
        $h = self::metaGet('auth_hash');
        if ($h === null || !hash_equals($h, hash('sha256', $auth))) {
            return ['error' => 'bad_key'];
        }
        $db->beginTransaction();
        try {
            $junk = [];
            $prev = self::metaGet('rotate_seq');
            if ($prev !== null) {
                $junk = self::dropObjects('seq > ?', [(int) $prev]);     // an abandoned earlier attempt
            }
            $seq = (int) (self::metaGet('seq') ?? '0');
            self::metaSet('rotate_seq', (string) $seq);
            self::metaSet('rotate_dev', $devId);
            $st = $db->prepare('SELECT id FROM devices WHERE revoked = 0 AND id <> ?');
            $st->execute([$devId]);
            $removed = 0;
            foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $other) {
                $removed += self::revoke((string) $other) ? 1 : 0;
            }
            $db->exec('DELETE FROM pairing');
            $db->commit();
        } catch (Throwable $e) {
            $db->rollBack();
            throw $e;
        }
        self::unlinkAll($junk);
        self::dropOrphanPieces();
        return ['ok' => true, 'seq' => $seq, 'removedDevices' => $removed];
    }

    public static function rotateCommit(string $oldAuth, string $newAuth, array $envelopes, string $devId): array
    {
        $db = self::db();
        $h = self::metaGet('auth_hash');
        if ($h !== null && self::metaGet('rotate_seq') === null && hash_equals($h, hash('sha256', $newAuth))) {
            return ['ok' => true, 'again' => true];                       // already done (a repeated request)
        }
        if ($h === null || !hash_equals($h, hash('sha256', $oldAuth))) {
            return ['error' => 'bad_key'];
        }
        if (self::metaGet('rotate_seq') === null || self::metaGet('rotate_dev') !== $devId) {
            return ['error' => 'not_started'];
        }
        $db->beginTransaction();
        try {
            self::metaSet('auth_hash', hash('sha256', $newAuth));
            $db->exec('DELETE FROM envelopes');
            foreach ($envelopes as $kind => $data) {
                if ((string) $data !== '') {
                    self::putEnvelopeRaw((string) $kind, (string) $data);
                }
            }
            $files = self::dropObjects('seq <= ?', [(int) self::metaGet('rotate_seq')]);
            // a device added with the old key while the change was running must not survive it
            $st = $db->prepare('SELECT id FROM devices WHERE revoked = 0 AND id <> ?');
            $st->execute([$devId]);
            foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $other) {
                self::revoke((string) $other);
            }
            $db->exec('DELETE FROM pairing');
            $db->exec("DELETE FROM meta WHERE k IN ('rotate_seq', 'rotate_dev')");
            $db->commit();
        } catch (Throwable $e) {
            $db->rollBack();
            throw $e;
        }
        self::unlinkAll($files);           // files only after the index no longer points at them
        $pieces = self::dropOrphanPieces();
        return ['ok' => true, 'removedRecords' => count($files), 'removedPieces' => $pieces];
    }

    /** Delete objects matching $where from the index; returns their record files (to unlink after commit). */
    private static function dropObjects(string $where, array $args): array
    {
        $db = self::db();
        $st = $db->prepare("SELECT oid FROM objects WHERE $where");
        $st->execute($args);
        $files = [];
        foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $oid) {
            foreach (self::history((string) $oid) as $v) {
                $files[] = self::recPath((string) $oid, (int) $v['ver']);
            }
            $db->prepare('DELETE FROM versions WHERE oid = ?')->execute([$oid]);
            $db->prepare('DELETE FROM refs WHERE oid = ?')->execute([$oid]);
            $db->prepare('DELETE FROM objects WHERE oid = ?')->execute([$oid]);
        }
        return $files;
    }

    private static function unlinkAll(array $files): void
    {
        foreach ($files as $f) {
            @unlink($f);
        }
    }

    /** Pieces no record refers to. Only called while one device holds the library alone (during a key change). */
    private static function dropOrphanPieces(): int
    {
        $db = self::db();
        $n = 0;
        foreach ($db->query('SELECT pid FROM pieces WHERE pid NOT IN (SELECT pid FROM refs)')->fetchAll(PDO::FETCH_COLUMN) as $pid) {
            @unlink(self::piecePath((string) $pid));
            $db->prepare('DELETE FROM pieces WHERE pid = ?')->execute([$pid]);
            $n++;
        }
        return $n;
    }

    // ------------------------------------------------------------------ envelopes (wrapped Library Key)
    private static function putEnvelopeRaw(string $kind, string $data): void
    {
        if (!in_array($kind, ['recovery', 'family', 'account'], true) || strlen($data) > 4096) {
            throw new InvalidArgumentException('bad_envelope');
        }
        self::db()->prepare('INSERT INTO envelopes (kind, data, updated) VALUES (?, ?, ?) ON CONFLICT(kind) DO UPDATE SET data = excluded.data, updated = excluded.updated')
            ->execute([$kind, $data, time()]);
    }

    public static function putEnvelope(string $kind, string $data): void
    {
        if ($data === '') {
            self::db()->prepare('DELETE FROM envelopes WHERE kind = ?')->execute([$kind]);
            return;
        }
        self::putEnvelopeRaw($kind, $data);
    }

    public static function envelopes(): array
    {
        $out = [];
        foreach (self::db()->query('SELECT kind, data, updated FROM envelopes') as $r) {
            $out[$r['kind']] = ['data' => $r['data'], 'updated' => (int) $r['updated']];
        }
        return $out;
    }

    // ------------------------------------------------------------------ records
    public static function changes(int $since, int $limit = 500): array
    {
        self::purgeBin();
        $st = self::db()->prepare('SELECT oid, ver, seq, size, deleted FROM objects WHERE seq > ? ORDER BY seq LIMIT ?');
        $st->execute([$since, $limit + 1]);
        $rows = $st->fetchAll(PDO::FETCH_ASSOC);
        $more = count($rows) > $limit;
        $rows = array_slice($rows, 0, $limit);
        $cursor = $rows ? (int) end($rows)['seq'] : $since;
        return ['changes' => array_map(static fn ($r) => ['oid' => $r['oid'], 'ver' => (int) $r['ver'], 'seq' => (int) $r['seq'], 'size' => (int) $r['size'], 'deleted' => (int) $r['deleted'] === 1], $rows), 'cursor' => $cursor, 'more' => $more, 'head' => (int) (self::metaGet('seq') ?? '0')];
    }

    public static function get(string $oid, ?int $ver = null): ?array
    {
        $st = self::db()->prepare('SELECT ver, deleted FROM objects WHERE oid = ?');
        $st->execute([$oid]);
        $o = $st->fetch(PDO::FETCH_ASSOC);
        if (!$o) {
            return null;
        }
        $v = $ver ?? (int) $o['ver'];
        $data = @file_get_contents(self::recPath($oid, $v));
        if ($data === false) {
            return null;
        }
        return ['oid' => $oid, 'ver' => $v, 'current' => (int) $o['ver'], 'deleted' => (int) $o['deleted'] === 1, 'data' => base64_encode($data)];
    }

    public static function history(string $oid): array
    {
        $st = self::db()->prepare('SELECT ver, size, created, dev FROM versions WHERE oid = ? ORDER BY ver DESC');
        $st->execute([$oid]);
        return $st->fetchAll(PDO::FETCH_ASSOC);
    }

    /**
     * Store a new version if the caller's base version is still the current one (no silent overwrite).
     * @param string[] $refs piece ids this record uses (for space accounting and clean-up)
     */
    public static function put(string $oid, int $base, string $data, array $refs, string $dev): array
    {
        $db = self::db();
        $db->beginTransaction();
        try {
            $st = $db->prepare('SELECT ver, deleted FROM objects WHERE oid = ?');
            $st->execute([$oid]);
            $o = $st->fetch(PDO::FETCH_ASSOC);
            $cur = $o ? (int) $o['ver'] : 0;
            if ($cur !== $base) {
                $db->rollBack();
                return ['error' => 'conflict', 'ver' => $cur];
            }
            if (self::used() + strlen($data) > self::quota()) {
                $db->rollBack();
                return ['error' => 'quota'];
            }
            foreach ($refs as $pid) {
                if (!is_string($pid) || !self::validId($pid)) {
                    $db->rollBack();
                    return ['error' => 'bad_ref'];
                }
                $q = $db->prepare('SELECT 1 FROM pieces WHERE pid = ?');
                $q->execute([$pid]);
                if (!$q->fetchColumn()) {
                    $db->rollBack();
                    return ['error' => 'missing_piece', 'pid' => $pid];
                }
            }
            $ver = $cur + 1;
            $now = time();
            self::writeFile(self::recPath($oid, $ver), $data);
            $seq = self::nextSeq();
            $db->prepare('INSERT INTO objects (oid, ver, seq, size, deleted, deleted_at, updated, dev) VALUES (?, ?, ?, ?, 0, NULL, ?, ?) ON CONFLICT(oid) DO UPDATE SET ver = excluded.ver, seq = excluded.seq, size = excluded.size, deleted = 0, deleted_at = NULL, updated = excluded.updated, dev = excluded.dev')
                ->execute([$oid, $ver, $seq, strlen($data), $now, $dev]);
            $db->prepare('INSERT INTO versions (oid, ver, size, created, dev) VALUES (?, ?, ?, ?, ?)')->execute([$oid, $ver, strlen($data), $now, $dev]);
            $db->prepare('DELETE FROM refs WHERE oid = ?')->execute([$oid]);
            $ins = $db->prepare('INSERT OR IGNORE INTO refs (oid, pid) VALUES (?, ?)');
            foreach (array_unique($refs) as $pid) {
                $ins->execute([$oid, $pid]);
            }
            self::trimVersions($oid);
            $db->commit();
            return ['ok' => true, 'ver' => $ver, 'seq' => $seq];
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            throw $e;
        }
    }

    private static function trimVersions(string $oid): void
    {
        $db = self::db();
        $st = $db->prepare('SELECT ver FROM versions WHERE oid = ? ORDER BY ver DESC LIMIT -1 OFFSET ?');
        $st->execute([$oid, self::KEEP_VERSIONS]);
        foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $v) {
            @unlink(self::recPath($oid, (int) $v));
            $db->prepare('DELETE FROM versions WHERE oid = ? AND ver = ?')->execute([$oid, (int) $v]);
        }
    }

    /** Move to the bin (kept BIN_DAYS days with its versions; restorable). */
    public static function delete(string $oid, int $base, string $dev): array
    {
        $db = self::db();
        $db->beginTransaction();
        $st = $db->prepare('SELECT ver, deleted FROM objects WHERE oid = ?');
        $st->execute([$oid]);
        $o = $st->fetch(PDO::FETCH_ASSOC);
        if (!$o) {
            $db->rollBack();
            return ['error' => 'missing'];
        }
        if ((int) $o['ver'] !== $base) {
            $db->rollBack();
            return ['error' => 'conflict', 'ver' => (int) $o['ver']];
        }
        $seq = self::nextSeq();
        $db->prepare('UPDATE objects SET deleted = 1, deleted_at = ?, seq = ?, updated = ?, dev = ? WHERE oid = ?')->execute([time(), $seq, time(), $dev, $oid]);
        $db->commit();
        return ['ok' => true, 'seq' => $seq];
    }

    public static function restore(string $oid, string $dev): array
    {
        $db = self::db();
        $db->beginTransaction();
        $seq = self::nextSeq();
        $st = $db->prepare('UPDATE objects SET deleted = 0, deleted_at = NULL, seq = ?, updated = ?, dev = ? WHERE oid = ? AND deleted = 1');
        $st->execute([$seq, time(), $dev, $oid]);
        if ($st->rowCount() !== 1) {
            $db->rollBack();
            return ['error' => 'missing'];
        }
        $db->commit();
        return ['ok' => true, 'seq' => $seq];
    }

    public static function bin(): array
    {
        return self::db()->query('SELECT oid, ver, size, deleted_at AS deletedAt FROM objects WHERE deleted = 1 ORDER BY deleted_at DESC')->fetchAll(PDO::FETCH_ASSOC);
    }

    /** Remove bin entries older than BIN_DAYS, then pieces no record uses any more. */
    public static function purgeBin(bool $force = false): int
    {
        $db = self::db();
        $last = (int) (self::metaGet('purged_at') ?? '0');
        if (!$force && time() - $last < 3600) {
            return 0;
        }
        self::metaSet('purged_at', (string) time());
        $limit = time() - self::BIN_DAYS * 86400;
        $st = $db->prepare('SELECT oid FROM objects WHERE deleted = 1 AND deleted_at < ?');
        $st->execute([$limit]);
        $n = 0;
        foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $oid) {
            foreach (self::history($oid) as $v) {
                @unlink(self::recPath($oid, (int) $v['ver']));
            }
            $db->prepare('DELETE FROM versions WHERE oid = ?')->execute([$oid]);
            $db->prepare('DELETE FROM refs WHERE oid = ?')->execute([$oid]);
            $db->prepare('DELETE FROM objects WHERE oid = ?')->execute([$oid]);
            $n++;
        }
        // pieces older than a day that nothing refers to (a day's grace for uploads still being committed)
        $st = $db->prepare('SELECT pid FROM pieces WHERE created < ? AND pid NOT IN (SELECT pid FROM refs)');
        $st->execute([time() - 86400]);
        foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $pid) {
            @unlink(self::piecePath($pid));
            $db->prepare('DELETE FROM pieces WHERE pid = ?')->execute([$pid]);
        }
        return $n;
    }

    // ------------------------------------------------------------------ pieces
    public static function has(array $pids): array
    {
        $out = [];
        $st = self::db()->prepare('SELECT 1 FROM pieces WHERE pid = ?');
        foreach ($pids as $pid) {
            if (is_string($pid) && self::validId($pid)) {
                $st->execute([$pid]);
                if ($st->fetchColumn()) {
                    $out[] = $pid;
                }
            }
        }
        return $out;
    }

    /** Store an encrypted piece; $sha = SHA-256 (hex) of the bytes as sent, checked before anything is stored. */
    public static function putPiece(string $pid, string $data, string $sha): array
    {
        if (!hash_equals(strtolower($sha), hash('sha256', $data))) {
            return ['error' => 'integrity'];
        }
        if (strlen($data) > self::pieceMax() + 4096) {
            return ['error' => 'too_large'];
        }
        if (self::has([$pid])) {
            return ['ok' => true, 'existed' => true];
        }
        if (self::used() + strlen($data) > self::quota()) {
            return ['error' => 'quota'];
        }
        self::writeFile(self::piecePath($pid), $data);
        self::db()->prepare('INSERT OR IGNORE INTO pieces (pid, size, created) VALUES (?, ?, ?)')->execute([$pid, strlen($data), time()]);
        return ['ok' => true];
    }

    public static function getPiece(string $pid): ?string
    {
        if (!self::has([$pid])) {
            return null;
        }
        $d = @file_get_contents(self::piecePath($pid));
        return $d === false ? null : $d;
    }

    // ------------------------------------------------------------------ pairing a new device (server only relays public keys and a sealed box)
    public static function pairStart(string $pub): array
    {
        $db = self::db();
        $db->prepare('DELETE FROM pairing WHERE created < ?')->execute([time() - self::PAIR_TTL]);
        if ((int) $db->query('SELECT COUNT(*) FROM pairing')->fetchColumn() >= 5) {
            return ['error' => 'busy'];
        }
        $code = str_pad((string) random_int(0, 99999999), 8, '0', STR_PAD_LEFT);
        $db->prepare('INSERT INTO pairing (code, pub_new, created) VALUES (?, ?, ?)')->execute([$code, $pub, time()]);
        return ['ok' => true, 'code' => $code, 'ttl' => self::PAIR_TTL];
    }

    private static function pairRow(string $code): ?array
    {
        $st = self::db()->prepare('SELECT * FROM pairing WHERE code = ? AND created >= ?');
        $st->execute([$code, time() - self::PAIR_TTL]);
        $r = $st->fetch(PDO::FETCH_ASSOC);
        return $r ?: null;
    }

    /** Existing device: look up a code typed by the user (tries are limited). */
    public static function pairLookup(string $code): array
    {
        // guessing codes: after 10 wrong codes in 10 minutes, lookups stop until the window passes
        $fails = json_decode(self::metaGet('pair_fails') ?? '[]', true) ?: [];
        $fails = array_values(array_filter($fails, static fn ($t) => $t > time() - self::PAIR_TTL));
        if (count($fails) >= 10) {
            return ['error' => 'too_many'];
        }
        $r = self::pairRow($code);
        if (!$r) {
            $fails[] = time();
            self::metaSet('pair_fails', json_encode($fails));
            return ['error' => 'no_code'];
        }
        return ['ok' => true, 'pub' => $r['pub_new']];
    }

    public static function pairAnswer(string $code, string $pubOld): array
    {
        $st = self::db()->prepare('UPDATE pairing SET pub_old = ? WHERE code = ? AND pub_old IS NULL AND created >= ?');
        $st->execute([$pubOld, $code, time() - self::PAIR_TTL]);
        return $st->rowCount() === 1 ? ['ok' => true] : ['error' => 'no_code'];
    }

    public static function pairSend(string $code, string $box): array
    {
        $st = self::db()->prepare('UPDATE pairing SET box = ? WHERE code = ? AND pub_old IS NOT NULL AND box IS NULL AND created >= ?');
        $st->execute([$box, $code, time() - self::PAIR_TTL]);
        return $st->rowCount() === 1 ? ['ok' => true] : ['error' => 'no_code'];
    }

    /** New device polls with its code and its own public key (both must match). */
    public static function pairPoll(string $code, string $pub): array
    {
        $r = self::pairRow($code);
        if (!$r || !hash_equals((string) $r['pub_new'], $pub)) {
            return ['error' => 'no_code'];
        }
        if ($r['box'] !== null) {
            self::db()->prepare('DELETE FROM pairing WHERE code = ?')->execute([$code]);
        }
        return ['ok' => true, 'pubOld' => $r['pub_old'], 'box' => $r['box']];
    }

    public static function pairCancel(string $code): void
    {
        self::db()->prepare('DELETE FROM pairing WHERE code = ?')->execute([$code]);
    }
}
