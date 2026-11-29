<?php
// Run once from the command line or a protected admin URL AFTER a full database backup.
// Additive and re-runnable: creates new tables, adds one column, never drops or rewrites data.
declare(strict_types=1);
require __DIR__ . '/../includes/db.php'; // ASSUMPTION: provides $pdo
require __DIR__ . '/airbnb_lib.php';

$sql = file_get_contents(__DIR__ . '/../sql/001_airbnb_tables.sql');
foreach (array_filter(array_map('trim', preg_split('/;\s*\n/', preg_replace('/^--.*$/m', '', $sql)))) as $stmt) $pdo->exec($stmt);

$t = AB_TENANTS_TABLE;
$q = $pdo->prepare("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'tenant_type'");
$q->execute([$t]);
if (!(int)$q->fetchColumn()) {
    $pdo->exec("ALTER TABLE `$t` ADD COLUMN tenant_type ENUM('long_term','airbnb') NOT NULL DEFAULT 'long_term'");
    echo "Added tenants.tenant_type (all existing tenants are long_term).\n";
}
echo "Airbnb tables ready.\n";
