<?php
/**
 * Khmer Live — database installer (OPTIONAL: only needed for accounts, devices and sync).
 *
 * Protected by 'install_key' in config.php: without a key of at least 16 characters it refuses to
 * run. It refuses plain HTTP (except on localhost). It creates or upgrades the "kl_" tables in the
 * database named in config.php and NEVER drops, empties or alters anything else.
 * After installing: remove 'install_key' from config.php (the page then refuses) or delete this file.
 */
require __DIR__ . '/api/_lib.php';
$cfg = kl_config();
header('Content-Type: text/html; charset=utf-8');
header('X-Frame-Options: DENY');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'");
header('X-Robots-Tag: noindex');
$h = fn($s) => htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');

$local = in_array($_SERVER['SERVER_NAME'] ?? '', ['localhost', '127.0.0.1', '::1'], true);
$stop = null; // [Khmer, English]
$rows = []; // [ok, Khmer, English, detail]
if (!kl_is_https() && !$local) $stop = ['ទំព័រនេះដំណើរការតែតាម HTTPS ប៉ុណ្ណោះ។', 'This page only works over HTTPS.'];
elseif (strlen((string) $cfg['install_key']) < 16) $stop = ['សូមដាក់ \'install_key\' (យ៉ាងតិច 16 តួអក្សរ) ក្នុង config.php ជាមុនសិន។', 'Set \'install_key\' (at least 16 characters) in config.php first.'];
elseif (!kl_db_enabled($cfg)) $stop = ['មិនទាន់កំណត់មូលដ្ឋានទិន្នន័យក្នុង config.php ទេ (\'database\' => [\'dsn\' => ...])។ កម្មវិធីនៅតែដំណើរការធម្មតាដោយគ្មានវា។', 'No database is set in config.php (\'database\' => [\'dsn\' => ...]). The app keeps working without one.'];

/** A connection error explained without echoing the user name, host or password. */
function kl_install_error(Throwable $e): string {
    $code = $e instanceof PDOException ? (int) ($e->errorInfo[1] ?? 0) : 0;
    return match ($code) {
        1044, 1045 => 'Access denied: check the database user name and password, and that the user has privileges on this database (error ' . $code . ')',
        1049 => 'Unknown database: check the database name in the dsn (error 1049)',
        1142 => 'The database user lacks a privilege (CREATE, ALTER, INDEX, REFERENCES…) on this database (error 1142)',
        2002, 2003, 2005 => 'Cannot reach the database server: check host / socket in the dsn (error ' . $code . ')',
        default => $e instanceof PDOException ? 'Database error ' . ($e->errorInfo[1] ?? $e->getCode()) : preg_replace('/[\'"][^\'"]*[\'"]/', '…', $e->getMessage()),
    };
}

$action = '';
if ($stop === null && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $ok = kl_rate('install', 5, 600, false) && hash_equals((string) $cfg['install_key'], (string) ($_POST['key'] ?? ''));
    if (!$ok) { kl_rate('install', 5, 600); http_response_code(403); $rows[] = [false, 'លេខសម្ងាត់ដំឡើងមិនត្រឹមត្រូវ (ឬព្យាយាមច្រើនដងពេក — រង់ចាំ 10 នាទី)។', 'Wrong install key (or too many attempts — wait 10 minutes).', '']; }
    else {
        $action = (string) ($_POST['action'] ?? 'test');
        try {
            $db = kl_db($cfg);
            $ver = (string) $db->query('SELECT VERSION()')->fetchColumn();
            $rows[] = [true, 'ភ្ជាប់ទៅមូលដ្ឋានទិន្នន័យបាន', 'Connected to the database', $ver];
            $cs = (string) $db->query("SELECT @@character_set_connection")->fetchColumn();
            $rows[] = [$cs === 'utf8mb4', 'ការអ៊ិនកូដ utf8mb4 (ខ្មែរ)', 'utf8mb4 encoding (Khmer text)', $cs];
            $before = kl_db_version($cfg, $db);
            if ($action === 'install') {
                $r = kl_db_migrate($cfg, $db);
                $rows[] = [true, 'តារាងត្រូវបានបង្កើត/ធ្វើបច្ចុប្បន្នភាព', 'Tables created / upgraded', 'schema ' . $r['from'] . ' → ' . $r['to'] . ($r['applied'] ? ' (applied ' . implode(', ', $r['applied']) . ')' : ' (already up to date)')];
            } else {
                $rows[] = [$before >= KL_DB_SCHEMA, 'កំណែតារាង', 'Schema version', $before . ' / ' . KL_DB_SCHEMA . ($before < KL_DB_SCHEMA ? ' — press Install' : '')];
            }
            $st = $db->prepare('SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE ? ORDER BY table_name');
            $st->execute([addcslashes(kl_db_cfg($cfg)['prefix'], '_%\\') . '%']);
            $tables = $st->fetchAll(PDO::FETCH_COLUMN);
            $rows[] = [true, 'តារាងរបស់ Khmer Live', 'Khmer Live tables', $tables ? implode(', ', $tables) : '—'];
        } catch (Throwable $e) {
            $rows[] = [false, 'មិនអាចភ្ជាប់ ឬដំឡើងបាន', 'Could not connect or install', kl_install_error($e)];
        }
    }
}
?><!doctype html><html lang="km"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Khmer Live — database installer</title>
<style>body{font:16px/1.6 system-ui,"Noto Sans Khmer",sans-serif;background:#EDF1F6;color:#171D26;max-width:760px;margin:0 auto;padding:24px}
h1{font-size:22px}.card{background:#fff;border:1px solid #D5DDE7;border-radius:16px;padding:18px;margin:16px 0}
input,button{font:inherit;padding:12px 14px;border-radius:12px;border:1px solid #D5DDE7}button{background:#8EAAD3;color:#111317;border:0;font-weight:700;cursor:pointer;margin:4px 4px 0 0}
table{width:100%;border-collapse:collapse}td{padding:10px 6px;border-bottom:1px solid #D5DDE7;vertical-align:top}.ok{color:#1F7A4D}.no{color:#C4333B}small,.en{color:#728094}</style></head><body>
<h1>Khmer Live — ដំឡើងមូលដ្ឋានទិន្នន័យ <span class="en">/ database installer</span></h1>
<div class="card"><p>មូលដ្ឋានទិន្នន័យជាជម្រើស៖ ត្រូវការតែសម្រាប់គណនី ឧបករណ៍ និងការធ្វើសមកាលកម្ម។ ទំព័រនេះបង្កើតតែតារាងដែលចាប់ផ្តើមដោយ <b><?= $h(kl_db_cfg($cfg)['prefix']) ?></b> ហើយមិនលុបអ្វីទាំងអស់។</p>
<p class="en">The database is optional: only accounts, devices and sync need it. This page only creates tables starting with <b><?= $h(kl_db_cfg($cfg)['prefix']) ?></b> and never deletes anything.</p></div>
<?php if ($stop): ?>
<div class="card no"><p><?= $h($stop[0]) ?></p><p><?= $h($stop[1]) ?></p></div>
<?php else: ?>
<form method="post" class="card" autocomplete="off">
<label>លេខសម្ងាត់ដំឡើង <span class="en">/ install key</span><br><input type="password" name="key" required></label><br>
<button name="action" value="test">ពិនិត្យការភ្ជាប់ / Test connection</button>
<button name="action" value="install">ដំឡើង ឬធ្វើបច្ចុប្បន្នភាព / Install or upgrade</button>
</form>
<?php endif; ?>
<?php if ($rows): ?><div class="card"><table><?php foreach ($rows as [$ok, $km, $en, $detail]): ?>
<tr><td class="<?= $ok ? 'ok' : 'no' ?>"><?= $ok ? '✓' : '✗' ?></td><td><?= $h($km) ?><br><span class="en"><?= $h($en) ?></span></td><td><small><?= $h($detail) ?></small></td></tr>
<?php endforeach; ?></table></div>
<?php if ($action === 'install'): ?><div class="card"><p>រួចរាល់។ សូមលុប 'install_key' ចេញពី config.php ឬលុបឯកសារ install.php នេះ។</p><p class="en">Done. Now remove 'install_key' from config.php or delete this install.php file.</p></div><?php endif; ?>
<?php endif; ?>
</body></html>
