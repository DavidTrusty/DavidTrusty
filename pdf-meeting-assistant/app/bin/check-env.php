<?php
declare(strict_types=1);
/**
 * Hosting compatibility check. Run:  php app/bin/check-env.php
 * (Also runs a live 1-token API test if --api is passed.)
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require dirname(__DIR__) . '/bootstrap.php';

$ok = true;
$row = static function (string $name, bool $pass, string $info = '') use (&$ok) {
    $ok = $ok && $pass;
    printf("[%s] %-34s %s\n", $pass ? ' OK ' : 'FAIL', $name, $info);
};
$row('PHP >= 8.2', version_compare(PHP_VERSION, '8.2.0', '>='), PHP_VERSION);
foreach (['curl', 'json', 'mbstring', 'openssl'] as $ext) {
    $row("ext-$ext", extension_loaded($ext));
}
$row('ext-gd or getimagesizefromstring', function_exists('getimagesizefromstring'));
$row('app/config.php present', !app_config()['_missing']);
$row('API key configured', app_api_key() !== '');
$dir = storage_dir();
$row('storage writable', is_dir($dir) && is_writable($dir), $dir);
$row('vendor installed', is_file(APP_DIR . '/vendor/autoload.php'));
$row('password configured', Auth::passwordConfigured(), 'run setup.php or bin/set-password.php');
// sync only (optional feature): the server index is a SQLite file in storage/sync — informational, never fails the check
$sq = class_exists('PDO') && in_array('sqlite', PDO::getAvailableDrivers(), true);
printf("[%s] %-34s %s\n", $sq ? ' OK ' : 'INFO', 'pdo_sqlite (central library, v3.5)', $sq ? '' : 'NOT available: the central library cannot run on this PHP');

if (in_array('--api', $argv, true) && app_api_key() !== '') {
    require APP_DIR . '/vendor/autoload.php';
    try {
        $client = new Anthropic\Client(apiKey: app_api_key(), openTelemetry: false);
        $t = microtime(true);
        $m = $client->messages->create(
            model: (string) app_config()['model'],
            maxTokens: 400,
            outputConfig: ['effort' => 'low'],
            messages: [['role' => 'user', 'content' => 'ឆ្លើយតែពាក្យ "បាទ"។']],
        );
        $txt = '';
        foreach ($m->content as $b) {
            if ($b->type === 'text') {
                $txt .= $b->text;
            }
        }
        $row('Live Claude API call', true, sprintf('%s, %d ms, "%s"', $m->model, (int) ((microtime(true) - $t) * 1000), mb_substr($txt, 0, 40)));
    } catch (Throwable $e) {
        $row('Live Claude API call', false, get_class($e));
    }
}
exit($ok ? 0 : 1);
