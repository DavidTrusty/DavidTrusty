<?php
/**
 * Khmer Live — OPTIONAL database layer (accounts, devices, end-to-end encrypted sync).
 *
 * The app works exactly as before when no database is configured: nothing in this file connects
 * anywhere unless config.php has a 'database' => ['dsn' => 'mysql:...'] entry. Every function
 * that needs the database first checks kl_db_enabled().
 *
 * Rules (see docs/DATABASE.md):
 *  - one dedicated MySQL/MariaDB database and user, created by the owner in cPanel; every table
 *    starts with the configured prefix (default "kl_") and nothing else is ever touched;
 *  - PDO with prepared statements only, utf8mb4, InnoDB;
 *  - migrations only ever CREATE or ADD; nothing is dropped;
 *  - the server stores only ciphertext for synced items: it cannot read a synced document.
 */
declare(strict_types=1);

const KL_DB_SCHEMA = 2;

/** The database section of the configuration, normalised. */
function kl_db_cfg(array $cfg): array {
    $d = is_array($cfg['database'] ?? null) ? $cfg['database'] : [];
    $prefix = (string) ($d['prefix'] ?? 'kl_');
    if (!preg_match('/^[A-Za-z][A-Za-z0-9_]{0,15}$/', $prefix)) $prefix = 'kl_';
    return ['dsn' => trim((string) ($d['dsn'] ?? '')), 'user' => (string) ($d['user'] ?? ''), 'password' => (string) ($d['password'] ?? ''), 'prefix' => $prefix, 'pepper' => (string) ($d['pepper'] ?? '')];
}

/** True when the owner configured a database. Without one, accounts/devices/sync are simply off. */
function kl_db_enabled(array $cfg): bool {
    return kl_db_cfg($cfg)['dsn'] !== '';
}

/** Table name with the configured prefix. */
function kl_t(array $cfg, string $name): string { return '`' . kl_db_cfg($cfg)['prefix'] . $name . '`'; }

/** Connection (once per request). Throws on failure; callers decide whether that is fatal. */
function kl_db(array $cfg): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO) return $pdo;
    $c = kl_db_cfg($cfg);
    if ($c['dsn'] === '') throw new RuntimeException('database not configured');
    if (!str_starts_with($c['dsn'], 'mysql:')) throw new RuntimeException('only MySQL/MariaDB DSNs (mysql:...) are supported');
    if (!extension_loaded('pdo_mysql')) throw new RuntimeException('the PHP extension pdo_mysql is not installed');
    $dsn = $c['dsn'];
    if (!preg_match('/(^|;)charset=/i', substr($dsn, 6))) $dsn .= (str_ends_with($dsn, ';') ? '' : ';') . 'charset=utf8mb4';
    $pdo = new PDO($dsn, $c['user'], $c['password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_TIMEOUT => 5,
    ]);
    $pdo->exec("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci");
    return $pdo;
}

/** For endpoints that cannot work without the database (devices, sync). */
function kl_db_require(array $cfg): PDO {
    if (!kl_db_enabled($cfg)) kl_fail(503, 'database_not_configured', 'This server has no database: accounts and sync are not available');
    try {
        $db = kl_db($cfg);
        if (kl_db_version($cfg, $db) < KL_DB_SCHEMA) kl_fail(503, 'database_not_installed', 'Run install.php');
        return $db;
    } catch (Throwable $e) {
        error_log('khmer-live database: ' . $e->getMessage());
        kl_fail(503, 'database_unavailable', 'The database is not reachable');
    }
}

/** Installed schema version (0 = nothing installed). */
function kl_db_version(array $cfg, PDO $db): int {
    try {
        $st = $db->prepare('SELECT v FROM ' . kl_t($cfg, 'meta') . ' WHERE k = ?');
        $st->execute(['schema_version']);
        return (int) ($st->fetchColumn() ?: 0);
    } catch (PDOException) { return 0; }
}

/** One word for health.php: not_configured | ok | needs_install | error. Never echoes credentials. */
function kl_db_status(array $cfg): string {
    if (!kl_db_enabled($cfg)) return 'not_configured';
    try { return kl_db_version($cfg, kl_db($cfg)) >= KL_DB_SCHEMA ? 'ok' : 'needs_install'; }
    catch (Throwable) { return 'error'; }
}

/**
 * Numbered migrations. Each is a list of statements that is safe to run again (CREATE ... IF NOT
 * EXISTS, INSERT IGNORE). MySQL commits DDL implicitly, so a migration interrupted half-way is
 * simply re-run on the next install. Future migrations must ADD only (check information_schema
 * before ALTER TABLE ADD COLUMN: MySQL has no "ADD COLUMN IF NOT EXISTS").
 */
function kl_db_migrations(array $cfg): array {
    $t = fn(string $n) => kl_t($cfg, $n);
    $p = kl_db_cfg($cfg)['prefix'];
    $opt = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    return [
        1 => [
            "CREATE TABLE IF NOT EXISTS {$t('accounts')} (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
                code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                name VARCHAR(100) NOT NULL DEFAULT '',
                sync_enabled TINYINT(1) NOT NULL DEFAULT 1,
                quota_mb INT UNSIGNED NULL DEFAULT NULL,
                seq BIGINT UNSIGNED NOT NULL DEFAULT 0,
                key_salt VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL,
                key_iterations INT UNSIGNED NULL DEFAULT NULL,
                key_verifier TEXT CHARACTER SET ascii COLLATE ascii_bin NULL,
                key_set_at INT UNSIGNED NULL DEFAULT NULL,
                created_at INT UNSIGNED NOT NULL,
                last_seen_at INT UNSIGNED NOT NULL DEFAULT 0,
                UNIQUE KEY {$p}uq_account_code (code_hash)
            ) $opt",
            "CREATE TABLE IF NOT EXISTS {$t('devices')} (
                id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
                account_id BIGINT UNSIGNED NOT NULL,
                label VARCHAR(80) NOT NULL DEFAULT '',
                agent VARCHAR(120) NOT NULL DEFAULT '',
                created_at INT UNSIGNED NOT NULL,
                last_seen_at INT UNSIGNED NOT NULL DEFAULT 0,
                revoked_at INT UNSIGNED NULL DEFAULT NULL,
                KEY {$p}ix_device_account (account_id),
                CONSTRAINT {$p}fk_device_account FOREIGN KEY (account_id) REFERENCES {$t('accounts')} (id)
            ) $opt",
            "CREATE TABLE IF NOT EXISTS {$t('sync_items')} (
                account_id BIGINT UNSIGNED NOT NULL,
                item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                kind VARCHAR(4) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                rev INT UNSIGNED NOT NULL,
                seq BIGINT UNSIGNED NOT NULL,
                device_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                updated_at BIGINT UNSIGNED NOT NULL DEFAULT 0,
                size INT UNSIGNED NOT NULL,
                ciphertext MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                PRIMARY KEY (account_id, item_id),
                KEY {$p}ix_sync_seq (account_id, seq),
                CONSTRAINT {$p}fk_sync_account FOREIGN KEY (account_id) REFERENCES {$t('accounts')} (id)
            ) $opt",
        ],
        2 => [
            // remembers when the schema was first installed (informational; INSERT IGNORE keeps the first value)
            "INSERT IGNORE INTO {$t('meta')} (k, v) VALUES ('installed_at', '" . gmdate('Y-m-d\TH:i:s\Z') . "')",
        ],
    ];
}

/**
 * Create or upgrade the tables. Idempotent, never drops anything, serialised with a named lock so
 * two installers cannot run at once. Returns ['from' => n, 'to' => n, 'applied' => [numbers]].
 */
function kl_db_migrate(array $cfg, PDO $db): array {
    $meta = kl_t($cfg, 'meta');
    $db->exec("CREATE TABLE IF NOT EXISTS $meta (k VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY, v VARCHAR(255) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $lock = 'khmerlive_migrate_' . kl_db_cfg($cfg)['prefix'];
    $st = $db->prepare('SELECT GET_LOCK(?, 20)');
    $st->execute([$lock]);
    if ((int) $st->fetchColumn() !== 1) throw new RuntimeException('another installation is running');
    try {
        $from = kl_db_version($cfg, $db);
        $applied = [];
        foreach (kl_db_migrations($cfg) as $n => $statements) {
            if ($n <= $from) continue;
            foreach ($statements as $sql) {
                $isDml = (bool) preg_match('/^\s*(INSERT|UPDATE)\b/i', $sql);
                if ($isDml) { $db->beginTransaction(); $db->exec($sql); $db->commit(); }
                else $db->exec($sql); // DDL: MySQL commits implicitly; statements are IF NOT EXISTS
            }
            $up = $db->prepare("INSERT INTO $meta (k, v) VALUES ('schema_version', ?) ON DUPLICATE KEY UPDATE v = ?");
            $up->execute([(string) $n, (string) $n]);
            $applied[] = $n;
        }
        return ['from' => $from, 'to' => kl_db_version($cfg, $db), 'applied' => $applied];
    } finally {
        $db->prepare('SELECT RELEASE_LOCK(?)')->execute([$lock]);
    }
}

// ---- accounts and devices ---------------------------------------------------------------------

/** Secret used to hash access codes before they are stored (the database never holds a code). */
function kl_db_pepper(array $cfg): string {
    $p = kl_db_cfg($cfg)['pepper'];
    if (strlen($p) >= 32) return $p;
    return kl_store('secret', function (array &$d) {
        if (empty($d['p'])) $d['p'] = bin2hex(random_bytes(32));
        return $d['p'];
    });
}

function kl_code_hash(array $cfg, string $code): string {
    return hash_hmac('sha256', 'account:' . $code, kl_db_pepper($cfg));
}

/** The account of an access code; created on first login. Returns the account id. */
function kl_account_for_code(array $cfg, PDO $db, string $code, string $name): int {
    $now = time();
    $st = $db->prepare('INSERT INTO ' . kl_t($cfg, 'accounts') . ' (code_hash, name, created_at, last_seen_at) VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE name = ?, last_seen_at = ?, id = LAST_INSERT_ID(id)');
    $name = mb_substr($name, 0, 100);
    $st->execute([kl_code_hash($cfg, $code), $name, $now, $now, $name, $now]);
    return (int) $db->lastInsertId();
}

/** "Android 14 · Chrome" from the User-Agent header: a summary only, never the full string. */
function kl_agent_summary(string $ua): string {
    $os = '';
    if (preg_match('/Android\s+([\d.]+)/', $ua, $m)) $os = 'Android ' . explode('.', $m[1])[0];
    elseif (str_contains($ua, 'iPhone')) $os = 'iPhone';
    elseif (str_contains($ua, 'iPad')) $os = 'iPad';
    elseif (str_contains($ua, 'Windows')) $os = 'Windows';
    elseif (str_contains($ua, 'Mac OS X') || str_contains($ua, 'Macintosh')) $os = 'Mac';
    elseif (str_contains($ua, 'Linux')) $os = 'Linux';
    $br = '';
    if (str_contains($ua, 'KhmerLive')) $br = 'Khmer Live app';
    elseif (str_contains($ua, 'SamsungBrowser')) $br = 'Samsung Internet';
    elseif (str_contains($ua, 'Edg/')) $br = 'Edge';
    elseif (str_contains($ua, 'Firefox/') || str_contains($ua, 'FxiOS')) $br = 'Firefox';
    elseif (str_contains($ua, 'Chrome/') || str_contains($ua, 'CriOS')) $br = 'Chrome';
    elseif (str_contains($ua, 'Safari/')) $br = 'Safari';
    return mb_substr(trim($os . ($os && $br ? ' · ' : '') . $br), 0, 120);
}

/** A device label typed or detected on the phone: printable, at most 60 characters. */
function kl_clean_label(mixed $label): string {
    $s = is_string($label) ? $label : '';
    $s = preg_replace('/[\x00-\x1F\x7F\s]+/u', ' ', $s) ?? '';
    return mb_substr(trim($s), 0, 60);
}

function kl_device_register(array $cfg, PDO $db, int $account, string $label, string $agent): string {
    $id = bin2hex(random_bytes(16));
    $now = time();
    $db->prepare('INSERT INTO ' . kl_t($cfg, 'devices') . ' (id, account_id, label, agent, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)')
        ->execute([$id, $account, $label, $agent, $now, $now]);
    return $id;
}

/**
 * Is this device still allowed? Called by kl_verify() for every authenticated request when a
 * database is configured. The answer is cached for 60 s in data/devices.json so requests stay
 * cheap; a revocation made on this server is written to the cache at once. If the database is
 * unreachable, a device already known to be revoked stays refused and any other device is let
 * through (translation keeps working during a database outage; removing the access code from
 * config.php is the immediate kill switch).
 */
function kl_device_active(array $cfg, string $id): bool {
    if (!preg_match('/^[a-f0-9]{32}$/', $id)) return false;
    $now = time();
    $cached = kl_store('devices', fn(array &$d) => $d[$id] ?? null);
    if (is_array($cached) && $now - (int) $cached['t'] < 60) return empty($cached['r']);
    try {
        $db = kl_db($cfg);
        $st = $db->prepare('SELECT revoked_at FROM ' . kl_t($cfg, 'devices') . ' WHERE id = ?');
        $st->execute([$id]);
        $row = $st->fetch();
        $active = is_array($row) && $row['revoked_at'] === null; // unknown device = not allowed
        if ($active) $db->prepare('UPDATE ' . kl_t($cfg, 'devices') . ' SET last_seen_at = ? WHERE id = ?')->execute([$now, $id]);
    } catch (Throwable) {
        return is_array($cached) ? empty($cached['r']) : true;
    }
    kl_device_cache($id, !$active);
    return $active;
}

function kl_device_cache(string $id, bool $revoked): void {
    kl_store('devices', function (array &$d) use ($id, $revoked) {
        $now = time();
        foreach ($d as $k => $v) if (empty($v['r']) && $now - (int) ($v['t'] ?? 0) > 86400) unset($d[$k]);
        $d[$id] = ['r' => $revoked, 't' => $now];
    });
}

/**
 * The account and device of an authenticated request (devices.php, sync.php). Every query of
 * those endpoints is filtered by the account id returned here. Tokens issued before 3.0 have no
 * device: the app is told 'device_required' and registers one (devices.php op=register).
 */
function kl_db_who(array $cfg, PDO $db, array $who, bool $allowLegacy = false): array {
    $code = (string) ($who['c'] ?? '');
    if (empty($who['d'])) {
        if (!$allowLegacy) kl_fail(409, 'device_required', 'Sign in again or register this device');
        $acc = kl_account_for_code($cfg, $db, $code, (string) ($who['n'] ?? ''));
        return [$acc, null];
    }
    $st = $db->prepare('SELECT d.account_id, d.revoked_at, a.code_hash FROM ' . kl_t($cfg, 'devices') . ' d JOIN ' . kl_t($cfg, 'accounts') . ' a ON a.id = d.account_id WHERE d.id = ?');
    $st->execute([(string) $who['d']]);
    $row = $st->fetch();
    if (!is_array($row) || $row['revoked_at'] !== null || !hash_equals((string) $row['code_hash'], kl_code_hash($cfg, $code))) kl_fail(401, 'unauthorized');
    return [(int) $row['account_id'], (string) $who['d']];
}
