<?php
declare(strict_types=1);
/**
 * v3.5 Claude connector — the owner's approval page (/oauth/authorize).
 * Claude opens this page in the owner's browser. The owner types the ChandyDocument password (and the two-step code
 * when it is on), ticks what Claude may do, and approves. Nothing is shared without that.
 * No PHP session: the request is carried in a signed, 15-minute form token, so the app's own session is untouched.
 */
require __DIR__ . '/_boot.php';
require_once APP_DIR . '/lib/ClaudeOAuth.php';
require_once APP_DIR . '/lib/Totp.php';

send_security_headers(true);
https_allowed_or_exit(false);

$h = static fn ($s) => htmlspecialchars((string) $s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

/** Plain page with a message (no redirect to Claude). */
$page = static function (string $titleKm, string $titleEn, string $inner, int $status = 200, string $formAction = '') use ($h): never {
    http_response_code($status);
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; form-action 'self'$formAction; base-uri 'none'; frame-ancestors 'none'");
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html lang="km"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<meta name="robots" content="noindex"><title>' . $h($titleKm) . ' · ChandyDocument</title><style>'
        . '@font-face{font-family:"Noto Sans Khmer";font-weight:400;src:url(/assets/fonts/noto-sans-khmer-khmer-400-normal.woff2) format("woff2");unicode-range:U+1780-17FF,U+19E0-19FF,U+200B-200D}'
        . '@font-face{font-family:"Noto Sans Khmer";font-weight:700;src:url(/assets/fonts/noto-sans-khmer-khmer-700-normal.woff2) format("woff2");unicode-range:U+1780-17FF,U+19E0-19FF,U+200B-200D}'
        . ':root{color-scheme:light dark;--bg:#f4f6fa;--card:#fff;--ink:#14284b;--mute:#5a6780;--line:#d5dbe6;--acc:#1e3a6e;--warn:#9a3b00}'
        . '@media (prefers-color-scheme:dark){:root{--bg:#0e1626;--card:#16213a;--ink:#eef2f8;--mute:#a8b3c7;--line:#2c3a58;--acc:#7fa6ff;--warn:#ffb070}}'
        . 'body{margin:0;background:var(--bg);color:var(--ink);font:18px/1.6 "Noto Sans Khmer",system-ui,sans-serif}'
        . 'main{max-width:560px;margin:0 auto;padding:24px 16px}.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px}'
        . 'h1{font-size:24px;margin:0 0 4px}.en{color:var(--mute);font-size:15px}.logo{display:flex;align-items:center;gap:10px;margin-bottom:14px;font-weight:700}'
        . 'label{display:block;margin:14px 0 4px;font-weight:700}input[type=password],input[type=text]{width:100%;box-sizing:border-box;font:inherit;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink)}'
        . '.scope{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid var(--line);font-weight:400}.scope input{width:24px;height:24px;margin-top:4px;flex:none}'
        . '.btns{display:flex;gap:12px;margin-top:20px;flex-wrap:wrap}button{font:inherit;font-weight:700;padding:12px 20px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer;flex:1;min-width:140px}'
        . 'button.ok{background:var(--acc);border-color:var(--acc);color:#fff}.note{font-size:15px;color:var(--mute);margin-top:14px}.err{color:var(--warn);font-weight:700}'
        . '</style></head><body><main><div class="logo"><img src="/assets/icons/icon.svg" width="36" height="36" alt="">ChandyDocument</div><div class="card">'
        . '<h1>' . $h($titleKm) . '</h1><div class="en">' . $h($titleEn) . '</div>' . $inner . '</div></main></body></html>';
    exit;
};

if (!ClaudeOAuth::available()) {
    $page('មិនមាន', 'Not available', '<p>Claude connector is switched off on this website.</p>', 404);
}

$method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method === 'POST') {
    $q = ClaudeOAuth::readFormToken((string) ($_POST['t'] ?? ''));
    if ($q === null) {
        $page('ទំព័រនេះផុតកំណត់ហើយ', 'This page has expired', '<p>សូមត្រឡប់ទៅ Claude ហើយចុច «Connect» ម្តងទៀត។</p><p class="en">Go back to Claude and press Connect again.</p>', 400);
    }
} else {
    $q = $_GET;
}
[$err, $r] = ClaudeOAuth::checkRequest($q);
if ($err !== null && !str_starts_with($err, 'redirect:')) {
    // unknown app or an address that is not Claude's: never redirect anywhere
    $page('សំណើមិនត្រឹមត្រូវ', 'This request is not valid', '<p>មានតែ Claude ប៉ុណ្ណោះដែលអាចភ្ជាប់បាន។ សូមភ្ជាប់ពីក្នុង Claude ម្តងទៀត។</p><p class="en">Only Claude can connect. Start again from Claude (Settings → Connectors).</p>', 400);
}
$origin = (string) parse_url($r['redirect_uri'], PHP_URL_SCHEME) . '://' . (string) parse_url($r['redirect_uri'], PHP_URL_HOST);
$fa = ' ' . $origin;
if ($err !== null) {
    header('Location: ' . ClaudeOAuth::errorRedirect($r, substr($err, 9)), true, 302);
    exit;
}

$problem = '';
if ($method === 'POST') {
    if (($_POST['decision'] ?? '') !== 'allow') {
        ClaudeOAuth::log('connect', false, ['client' => $r['client_name'], 'why' => 'denied']);
        header("Content-Security-Policy: default-src 'none'; form-action 'self'$fa; frame-ancestors 'none'");
        header('Location: ' . ClaudeOAuth::errorRedirect($r, 'access_denied'), true, 302);
        exit;
    }
    if (!ClaudeOAuth::enabled()) {
        $problem = 'off';
    } else {
        $res = Auth::login((string) ($_POST['password'] ?? ''), false);
        if (!$res['ok']) {
            $problem = $res['error'] === 'locked' ? 'locked' : 'password';
        } elseif (Totp::enabled()) {
            $otp = trim((string) ($_POST['otp'] ?? ''));
            if ($otp === '' || Totp::check($otp) === null) {
                SecLog::add('otp_fail');
                Auth::countFailure();
                $problem = 'otp';
            }
        }
    }
    if ($problem === '') {
        $chosen = array_values(array_intersect($r['scopes'], (array) ($_POST['scopes'] ?? [])));
        if (!$chosen) {
            $problem = 'none';
        } else {
            SecLog::add('claude_connect');
            header("Content-Security-Policy: default-src 'none'; form-action 'self'$fa; frame-ancestors 'none'");
            header('Location: ' . ClaudeOAuth::issueCode($r, $chosen), true, 302);
            exit;
        }
    }
}

$msgs = [
    'off' => ['សូមបើក Claude នៅក្នុង ChandyDocument → ការកំណត់ → Claude ជាមុនសិន។', 'First switch on Claude in ChandyDocument → Settings → Claude.'],
    'password' => ['ពាក្យសម្ងាត់មិនត្រឹមត្រូវ។', 'The password is not correct.'],
    'locked' => ['ព្យាយាមច្រើនដងពេក។ សូមរង់ចាំបន្តិចសិន។', 'Too many tries. Please wait and try again later.'],
    'otp' => ['លេខកូដពីរជំហានមិនត្រឹមត្រូវ។', 'The two-step code is not correct.'],
    'none' => ['សូមជ្រើសរើសយ៉ាងហោចណាស់មួយ។', 'Tick at least one item.'],
];
$inner = '';
if (!ClaudeOAuth::enabled() && $problem === '') {
    $problem = 'off';
}
if ($problem !== '') {
    $inner .= '<p class="err">' . $h($msgs[$problem][0]) . '<br><span class="en">' . $h($msgs[$problem][1]) . '</span></p>';
}
$inner .= '<p><b>' . $h($r['client_name']) . '</b> សុំភ្ជាប់ទៅ ChandyDocument របស់អ្នក។</p><p class="en">' . $h($r['client_name']) . ' wants to connect to your ChandyDocument.</p>'
    . '<form method="post" action="/oauth/authorize" autocomplete="off"><input type="hidden" name="t" value="' . $h(ClaudeOAuth::formToken($r)) . '">'
    . '<label>អ្វីដែល Claude អាចធ្វើ <span class="en">What Claude may do</span></label>';
foreach ($r['scopes'] as $s) {
    $d = ClaudeOAuth::SCOPES[$s];
    $checked = $method !== 'POST' || in_array($s, (array) ($_POST['scopes'] ?? []), true);
    $inner .= '<label class="scope"><input type="checkbox" name="scopes[]" value="' . $h($s) . '"' . ($checked ? ' checked' : '') . '><span>' . $h($d['km']) . '<br><span class="en">' . $h($d['en']) . '</span></span></label>';
}
$inner .= '<label for="pw">ពាក្យសម្ងាត់ ChandyDocument <span class="en">ChandyDocument password</span></label><input id="pw" type="password" name="password" required autocomplete="current-password">';
if (Totp::enabled()) {
    $inner .= '<label for="otp">លេខកូដពីរជំហាន <span class="en">Two-step code</span></label><input id="otp" type="text" name="otp" inputmode="numeric" autocomplete="one-time-code" required>';
}
$inner .= '<div class="btns"><button class="ok" type="submit" name="decision" value="allow">អនុញ្ញាត · Allow</button><button type="submit" name="decision" value="deny" formnovalidate>បដិសេធ · Deny</button></div>'
    . '<p class="note">Claude មិនអាចមើលពាក្យសម្ងាត់ សោអ៊ិនគ្រីប ឬឯកសារសម្ងាត់/ហាមឃាត់បានទេ។ Claude នឹងសួរអ្នកជាមុនសិន មុនពេលលុប ឬផ្លាស់ប្តូរធំៗ។ អ្នកអាចផ្តាច់បានគ្រប់ពេលនៅក្នុង ការកំណត់ → Claude។</p>'
    . '<p class="note">Claude never sees your password, your encryption key, or confidential and restricted documents. It asks before deleting or making big changes. You can disconnect at any time in Settings → Claude.</p></form>';
$page('ភ្ជាប់ Claude', 'Connect Claude', $inner, $problem !== '' ? 400 : 200, $fa);
