<?php
declare(strict_types=1);
/**
 * One-time setup: creates the access password.
 * Requires the 'setup_key' from app/config.php. Disables itself afterwards.
 */
require __DIR__ . '/_boot.php';
send_security_headers(true);
https_allowed_or_exit(false);
start_secure_session();
header('Content-Type: text/html; charset=utf-8');

$cfg = app_config();
$msg = '';
$done = Auth::passwordConfigured();
$keyConfigured = is_string($cfg['setup_key']) && strlen($cfg['setup_key']) >= 12;

if (!$done && $keyConfigured && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $t = Store::read('throttle/setup.json');
    if (!empty($t['until']) && $t['until'] > time()) {
        $msg = 'សូមរង់ចាំបន្តិច រួចព្យាយាមម្តងទៀត។ (Too many attempts, wait 15 minutes.)';
    } elseif (!hash_equals(csrf_token(), (string) ($_POST['csrf'] ?? ''))) {
        $msg = 'Session expired — please reload.';
    } elseif (!hash_equals((string) $cfg['setup_key'], (string) ($_POST['setup_key'] ?? ''))) {
        Store::update('throttle/setup.json', static function (array $t) {
            $t['fails'] = ($t['fails'] ?? 0) + 1;
            if ($t['fails'] >= 5) {
                $t['until'] = time() + 900;
                $t['fails'] = 0;
            }
            return $t;
        });
        $msg = 'Setup key មិនត្រឹមត្រូវ។ (Wrong setup key.)';
    } else {
        $p1 = (string) ($_POST['password'] ?? '');
        $p2 = (string) ($_POST['password2'] ?? '');
        if ($p1 !== $p2) {
            $msg = 'ពាក្យសម្ងាត់ទាំងពីរមិនដូចគ្នា។ (Passwords do not match.)';
        } elseif (mb_strlen($p1) < 10) {
            $msg = 'ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច ១០ តួ។ (At least 10 characters.)';
        } else {
            Auth::setPassword($p1);
            $done = true;
            $msg = 'ok';
        }
    }
}
$e = static fn (string $s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
?><!doctype html>
<html lang="km">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Setup — ChandyDocument</title>
<link rel="stylesheet" href="assets/css/app.css">
</head>
<body class="setup-page">
<main class="setup-card">
  <h1>ការរៀបចំដំបូង · First-time setup</h1>
  <?php if ($done): ?>
    <p class="ok"><?= $msg === 'ok' ? 'បានបង្កើតពាក្យសម្ងាត់ដោយជោគជ័យ។ Password created.' : 'ពាក្យសម្ងាត់ត្រូវបានកំណត់រួចហើយ។ Setup is already complete.' ?></p>
    <p>ទំព័រនេះត្រូវបានបិទ។ This page is now disabled. To change the password later, use <code>php app/bin/set-password.php</code>.</p>
    <p><a class="btn-primary" href="./">បើកកម្មវិធី · Open the app</a></p>
  <?php elseif (!$keyConfigured): ?>
    <p class="err">Please set a <code>setup_key</code> (at least 12 characters) in <code>app/config.php</code> first.</p>
  <?php else: ?>
    <?php if ($msg !== ''): ?><p class="err"><?= $e($msg) ?></p><?php endif; ?>
    <form method="post" autocomplete="off">
      <input type="hidden" name="csrf" value="<?= $e(csrf_token()) ?>">
      <label>Setup key (from app/config.php)<input type="password" name="setup_key" required></label>
      <label>ពាក្យសម្ងាត់ថ្មី · New password (10+ characters)<input type="password" name="password" minlength="10" required autocomplete="new-password"></label>
      <label>បញ្ជាក់ពាក្យសម្ងាត់ · Confirm password<input type="password" name="password2" minlength="10" required autocomplete="new-password"></label>
      <button class="btn-primary" type="submit">រក្សាទុក · Save</button>
    </form>
  <?php endif; ?>
</main>
</body>
</html>
