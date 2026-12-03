<?php
// TEST-ONLY: RFC 6238 / RFC 4226 test vectors for app/lib/Totp.php. Run: php tests/totp-test.php
declare(strict_types=1);
require __DIR__ . '/../app/lib/Totp.php';
$fail = 0; $n = 0;
$ok = function (bool $c, string $m) use (&$fail, &$n) { $n++; if (!$c) { $fail++; echo "FAIL $m\n"; } else { echo "ok   $m\n"; } };
// RFC 6238 appendix B, SHA-1 key "12345678901234567890", 8 digits → the last 6 digits are the 6-digit code
$secret = Totp::b32encode('12345678901234567890');
$ok($secret === 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'base32 of the RFC key');
$ok(Totp::b32decode($secret) === '12345678901234567890', 'base32 round trip');
foreach ([59 => '287082', 1111111109 => '081804', 1111111111 => '050471', 1234567890 => '005924', 2000000000 => '279037', 20000000000 => '353130'] as $t => $want) {
    $ok(Totp::code($secret, intdiv($t, 30)) === $want, "RFC 6238 vector T=$t → $want");
}
// RFC 4226 appendix D (HOTP counter 0..2)
foreach ([0 => '755224', 1 => '287082', 2 => '359152'] as $c => $want) {
    $ok(Totp::code($secret, $c) === $want, "RFC 4226 vector counter $c");
}
$now = 1111111111; $step = intdiv($now, 30);
$ok(Totp::verify($secret, '050471', -1, $now) === $step, 'current code accepted');
$ok(Totp::verify($secret, '050 471', -1, $now) === $step, 'spaces ignored');
$ok(Totp::verify($secret, Totp::code($secret, $step - 1), -1, $now) === $step - 1, 'previous step accepted (clock drift)');
$ok(Totp::verify($secret, Totp::code($secret, $step - 2), -1, $now) === null, 'two steps old refused');
$ok(Totp::verify($secret, '050471', $step, $now) === null, 'the same code cannot be used twice');
$ok(Totp::verify($secret, '12345', -1, $now) === null && Totp::verify($secret, 'abcdef', -1, $now) === null, 'malformed refused');
$codes = Totp::newBackupCodes();
$ok(count($codes) === 10 && count(array_unique($codes)) === 10 && preg_match('/^[A-Z2-7]{5}-[A-Z2-7]{5}$/', $codes[0]) === 1, 'ten distinct backup codes');
$ok(strlen(Totp::newSecret()) === 32, '160-bit secret');
$ok(str_starts_with(Totp::uri($secret), 'otpauth://totp/ChandyDocument%3Aowner?secret='), 'otpauth address');
echo "\ntotp: " . ($n - $fail) . " passed, $fail failed\n";
exit($fail ? 1 : 0);
