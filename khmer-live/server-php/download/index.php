<?php
/**
 * Public APK download page: https://<site>/download/
 *
 * Shows the Android app that the owner published in updates/ (updates/android.json + the .apk),
 * with its version, size, SHA-256 and signing-certificate fingerprint, and checks on the server
 * that the file really has the SHA-256 written in the manifest (cached by size + date in data/).
 * Install steps in Khmer and English. The APK holds no key; the app still needs an access code.
 * No access code, token or configuration value is shown here.
 */
declare(strict_types=1);
require dirname(__DIR__) . '/api/_lib.php';
$cfg = kl_config();
kl_guard_https($cfg);
header('Content-Type: text/html; charset=utf-8');
header('X-Robots-Tag: noindex, nofollow');
$h = fn($s) => htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');

$dir = getenv('KHMERLIVE_UPDATES') ?: kl_root() . '/updates';
$m = is_file("$dir/android.json") ? json_decode((string) file_get_contents("$dir/android.json"), true) : null;
$apk = null; $problem = '';
if (!is_array($m)) $problem = 'not_published';
else {
    $name = (string) ($m['apkUrl'] ?? '');
    if (!preg_match('/^[A-Za-z0-9._-]+\.apk$/', $name)) $problem = 'bad_manifest';
    elseif (!is_file("$dir/$name")) $problem = 'missing_file';
    else {
        $size = (int) filesize("$dir/$name"); $mtime = (int) filemtime("$dir/$name");
        $want = strtolower((string) ($m['sha256'] ?? ''));
        // hashing ~35 MB on every visit is wasteful: remember the result for this exact file
        $cacheFile = kl_data() . '/apk-hash.json';
        $cache = is_file($cacheFile) ? (json_decode((string) file_get_contents($cacheFile), true) ?: []) : [];
        $key = "$name|$size|$mtime";
        if (($cache['key'] ?? '') !== $key) {
            $cache = ['key' => $key, 'sha256' => hash_file('sha256', "$dir/$name")];
            if (is_dir(kl_data()) || @mkdir(kl_data(), 0700, true)) @file_put_contents($cacheFile, json_encode($cache), LOCK_EX);
        }
        $apk = [
            'name' => $name, 'size' => $size, 'sha256' => $cache['sha256'], 'matches' => preg_match('/^[a-f0-9]{64}$/', $want) && hash_equals($want, (string) $cache['sha256']),
            'version' => (string) ($m['versionName'] ?? ''), 'code' => (int) ($m['versionCode'] ?? 0),
            'cert' => preg_match('/^[a-fA-F0-9:]{64,95}$/', (string) ($m['certSha256'] ?? '')) ? strtolower((string) $m['certSha256']) : '',
            'published' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($m['published'] ?? '')) ? $m['published'] : '',
            'notesKm' => mb_substr((string) ($m['notesKm'] ?? ''), 0, 300), 'notesEn' => mb_substr((string) ($m['notesEn'] ?? ''), 0, 300),
        ];
        if (!$apk['matches']) $problem = 'hash_mismatch';
    }
}
$mb = $apk ? number_format($apk['size'] / 1048576, 1) : '';
?><!doctype html><html lang="km"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>Khmer Live — Android</title>
<style>
body{margin:0;font:17px/1.65 "Kantumruy Pro",system-ui,sans-serif;background:#EDF1F6;color:#171D26}
main{max-width:640px;margin:0 auto;padding:22px 18px 48px}
.card{background:#FFFFFF;border:1px solid #D5DDE7;border-radius:22px;padding:20px;margin:16px 0}
.hero{background:#1C2533;color:#F5F7FA;border-color:#22262B}
h1{font-size:26px;margin:4px 0}h2{font-size:19px;margin:0 0 8px}
.btn{display:block;text-align:center;background:#8EAAD3;color:#111317;font-weight:700;font-size:20px;text-decoration:none;border-radius:999px;padding:16px;margin-top:14px}
.btn.off{background:#728094;color:#F5F7FA;pointer-events:none}
.dim{color:#728094;font-size:14px}.hero .dim{color:#DDE3EB}
code{font-size:12px;word-break:break-all;background:#F5F7FA;border-radius:8px;padding:2px 6px}
ol{padding-left:22px}li{margin:6px 0}.warn{background:#E0EAF9;border-radius:14px;padding:12px 14px;font-size:15px}
.bad{color:#9b2c2c;font-weight:600}
</style></head><body><main>
<div class="card hero">
  <div class="dim">Khmer Live · Android</div>
  <h1>ទាញយកកម្មវិធី Khmer Live</h1>
  <div class="dim">Download the Khmer Live app for Android (Samsung and other Android 10+ phones and tablets)</div>
  <?php if ($apk && !$problem): ?>
    <a class="btn" href="../updates/<?= $h(rawurlencode($apk['name'])) ?>" download>ទាញយក · Download (<?= $h($mb) ?> MB)</a>
    <p class="dim">កំណែ · Version <?= $h($apk['version']) ?> (<?= $h($apk['code']) ?>)<?= $apk['published'] ? ' · ' . $h($apk['published']) : '' ?></p>
  <?php else: ?>
    <a class="btn off">មិនទាន់មាន · Not available yet</a>
    <p class="bad"><?= $h([
        'not_published' => 'មិនទាន់បានដាក់កម្មវិធីទេ។ The owner has not published the APK yet (updates/android.json).',
        'bad_manifest' => 'ឯកសារ updates/android.json មិនត្រឹមត្រូវ។ The manifest is not valid.',
        'missing_file' => 'រកមិនឃើញឯកសារ APK ។ The APK named in the manifest is not in updates/.',
        'hash_mismatch' => 'ឯកសារ APK មិនត្រូវនឹង SHA-256 ក្នុង manifest ទេ — កុំដំឡើង។ The APK does not match the SHA-256 in the manifest: do not install it.',
    ][$problem] ?? '') ?></p>
  <?php endif; ?>
</div>
<?php if ($apk && !$problem && ($apk['notesKm'] || $apk['notesEn'])): ?><div class="card"><h2>អ្វីដែលថ្មី · What's new</h2><p><?= $h($apk['notesKm']) ?></p><p class="dim"><?= $h($apk['notesEn']) ?></p></div><?php endif; ?>
<div class="card">
  <h2>របៀបដំឡើង · How to install</h2>
  <ol>
    <li>ចុច <b>ទាញយក</b> ខាងលើ។ <span class="dim">Tap Download above.</span></li>
    <li>បើ Chrome ព្រមានថា ឯកសារអាចមានគ្រោះថ្នាក់ ចុច <b>ទាញយកដដែល</b> (តែពីទំព័រនេះប៉ុណ្ណោះ)។ <span class="dim">If Chrome warns about the file, choose "Download anyway" — only for this page.</span></li>
    <li>បើកឯកសារដែលបានទាញយក។ ទូរសព្ទនឹងសួរឲ្យអនុញ្ញាត <b>«ដំឡើងកម្មវិធីមិនស្គាល់»</b> សម្រាប់ Chrome៖ បើក ហើយត្រឡប់ក្រោយ។ <span class="dim">Open the file. Android asks to allow "Install unknown apps" for Chrome: allow it, then go back.</span></li>
    <li>ចុច <b>ដំឡើង</b>។ Samsung អាចសួរ Play Protect៖ ជ្រើស «ដំឡើងដដែល»។ <span class="dim">Tap Install. Play Protect may ask: choose "Install anyway".</span></li>
    <li>បើក Khmer Live ហើយវាយ <b>លេខកូដចូល</b> ដែលបានទទួល។ មិនចាំបាច់កំណត់អ្វីផ្សេងទៀតទេ។ <span class="dim">Open Khmer Live and type the access code you were given. Nothing else to set up — no API keys on the phone.</span></li>
    <li>ក្រោយដំឡើងរួច អាចបិទ «ដំឡើងកម្មវិធីមិនស្គាល់» វិញបាន។ <span class="dim">Afterwards you may switch "Install unknown apps" off again.</span></li>
  </ol>
  <p class="warn">ការធ្វើបច្ចុប្បន្នភាពនៅពេលក្រោយ៖ កម្មវិធីនឹងប្រាប់ ហើយទូរសព្ទសួរមុនដំឡើង — មិនដែលដំឡើងដោយស្ងាត់ៗទេ។<br><span class="dim">Later updates: the app tells you, and Android asks before installing — never silently.</span></p>
</div>
<?php if ($apk): ?>
<div class="card">
  <h2>ពិនិត្យសុវត្ថិភាព · Verify</h2>
  <p class="dim">SHA-256 (<?= $apk['matches'] ? 'checked on the server: the file matches the manifest' : '<span class="bad">does NOT match the manifest</span>' ?>)</p>
  <code><?= $h($apk['sha256']) ?></code>
  <?php if ($apk['cert']): ?><p class="dim">Signing certificate SHA-256</p><code><?= $h($apk['cert']) ?></code><?php endif; ?>
</div>
<?php endif; ?>
<p class="dim">Khmer Live</p>
</main></body></html>
