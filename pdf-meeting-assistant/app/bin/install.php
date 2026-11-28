<?php
declare(strict_types=1);
/**
 * One-command installer (run in cPanel → Terminal):
 *   php ~/meeting-assistant/app/bin/install.php
 * Asks for the Anthropic API key and the access password (typed hidden),
 * writes app/config.php (permissions 600), creates the password hash,
 * secures folders and checks the hosting. Safe to run again.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
if (version_compare(PHP_VERSION, '8.2.0', '<')) {
    fwrite(STDERR, "PHP " . PHP_VERSION . " is too old. Run with PHP 8.3, e.g.:\n  /opt/cpanel/ea-php83/root/usr/bin/php " . $argv[0] . "\n");
    exit(1);
}
$appDir = dirname(__DIR__);
$root = dirname($appDir);

function ask(string $q, bool $hidden = false): string
{
    fwrite(STDOUT, $q);
    if ($hidden) {
        @system('stty -echo 2>/dev/null');
    }
    $v = trim((string) fgets(STDIN));
    if ($hidden) {
        @system('stty echo 2>/dev/null');
        fwrite(STDOUT, "\n");
    }
    return $v;
}

echo "\n=== ជំនួយការឯកសារ AI — installer ===\n\n";

// 1. API key
$cfgFile = $appDir . '/config.php';
$existing = is_file($cfgFile) ? (require $cfgFile) : [];
$key = '';
while (!str_starts_with($key, 'sk-ant-')) {
    $hint = !empty($existing['anthropic_api_key']) ? ' (Enter = keep current key)' : '';
    $key = ask("1) Paste your Anthropic API key$hint: ", true);
    if ($key === '' && !empty($existing['anthropic_api_key'])) {
        $key = (string) $existing['anthropic_api_key'];
    }
    if (!str_starts_with($key, 'sk-ant-')) {
        echo "   The key should start with sk-ant-  Please try again.\n";
    }
}

// 2. Budget
$budget = ask("2) Daily spending limit in US$ (Enter = 3): ");
$budget = is_numeric($budget) && (float) $budget > 0 ? (float) $budget : 3.0;

// 3. Write config.php from the sample
$sample = (string) file_get_contents($appDir . '/config.sample.php');
$repl = [
    "'anthropic_api_key' => ''," => "'anthropic_api_key' => " . var_export($key, true) . ',',
    "'setup_key' => ''," => "'setup_key' => " . var_export(bin2hex(random_bytes(16)), true) . ',',
    "'daily_budget_usd'      => 3.00," => "'daily_budget_usd'      => " . var_export($budget, true) . ',',
    "'monthly_budget_usd'    => 40.00," => "'monthly_budget_usd'    => " . var_export(max(40.0, round($budget * 15, 2)), true) . ',',
];
$cfg = strtr($sample, $repl);
$old = umask(0077);
file_put_contents($cfgFile, $cfg);
umask($old);
chmod($cfgFile, 0600);
echo "   ✓ app/config.php written (permissions 600)\n";

// 4. Folders
@mkdir($root . '/storage', 0700, true);
@chmod($root . '/storage', 0700);
@chmod($appDir, 0750);
echo "   ✓ storage/ secured\n";

// 5. Password
require $appDir . '/bootstrap.php';
if (Auth::passwordConfigured() && strtolower(ask("3) A password already exists. Change it? (y/N): ")) !== 'y') {
    echo "   ✓ keeping existing password\n";
} else {
    for (;;) {
        $p1 = ask("3) Choose the app password (10+ characters): ", true);
        $p2 = ask("   Repeat the password: ", true);
        if ($p1 === $p2 && mb_strlen($p1) >= 10) {
            break;
        }
        echo "   Passwords differ or are shorter than 10 characters. Try again.\n";
    }
    Auth::setPassword($p1);
    echo "   ✓ password saved (stored only as a hash)\n";
}

// 6. Checks
echo "\n4) Checking the hosting…\n";
$ok = true;
foreach (['curl', 'json', 'mbstring', 'openssl'] as $ext) {
    $has = extension_loaded($ext);
    $ok = $ok && $has;
    echo '   ' . ($has ? '✓' : '✗') . " PHP extension $ext\n";
}
echo '   ✓ PHP ' . PHP_VERSION . "\n";
if (!is_file($appDir . '/vendor/autoload.php')) {
    echo "   ✗ app/vendor missing — re-extract the ZIP\n";
    exit(1);
}
require $appDir . '/vendor/autoload.php';
try {
    $client = new Anthropic\Client(apiKey: $key, openTelemetry: false);
    $t = microtime(true);
    $m = $client->messages->create(
        model: (string) app_config()['model'],
        maxTokens: 400,
        outputConfig: ['effort' => 'low'],
        messages: [['role' => 'user', 'content' => 'Reply with the single Khmer word: បាទ']],
    );
    echo '   ✓ Claude API works (' . $m->model . ', ' . (int) ((microtime(true) - $t) * 1000) . " ms)\n";
} catch (Throwable $e) {
    $ok = false;
    echo '   ✗ Claude API test failed: ' . get_class($e) . "\n     (check the key, account credit, or ask GoDaddy to allow HTTPS to api.anthropic.com)\n";
}
$pub = $root . '/public';
echo "\nDone" . ($ok ? '' : ' (with warnings above)') . ".\n";
echo "Make sure your subdomain's document root is:\n  $pub\n";
echo "Then open https://<your-subdomain>/ on the iPhone in Safari.\n";
echo "Optional quality/cost test: php $appDir/bin/benchmark.php\n\n";
