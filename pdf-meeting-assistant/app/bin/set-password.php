<?php
declare(strict_types=1);
/**
 * CLI: set or change the access password (invalidates all sessions).
 * Usage (cPanel → Terminal):  php app/bin/set-password.php
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require dirname(__DIR__) . '/bootstrap.php';

fwrite(STDOUT, "New password (min 10 chars): ");
system('stty -echo 2>/dev/null');
$p1 = trim((string) fgets(STDIN));
fwrite(STDOUT, "\nRepeat: ");
$p2 = trim((string) fgets(STDIN));
system('stty echo 2>/dev/null');
fwrite(STDOUT, "\n");
if ($p1 !== $p2 || mb_strlen($p1) < 10) {
    fwrite(STDERR, "Passwords differ or too short.\n");
    exit(1);
}
Auth::setPassword($p1);
fwrite(STDOUT, "Password saved. All existing sessions were signed out.\n");
