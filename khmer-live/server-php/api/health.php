<?php
/** GET -> installation check. Shows what is configured, never the keys themselves. */
require __DIR__ . '/_lib.php';
$cfg = kl_config();
$dir = kl_data();
if (!is_dir($dir)) @mkdir($dir, 0700, true);
$writable = is_dir($dir) && is_writable($dir);
$dataProtected = is_file($dir . '/.htaccess');
kl_json([
    'ok' => $writable && function_exists('curl_init') && PHP_VERSION_ID >= 80000,
    'service' => 'khmer-live', 'v' => KL_VERSION,
    'php' => PHP_VERSION, 'curl' => function_exists('curl_init'), 'https' => kl_is_https(),
    'config_file' => $cfg['_configured'], 'data_writable' => $writable, 'data_protected' => $dataProtected,
    'access_codes' => count($cfg['access_codes']),
    'stt' => $cfg['stt'], 'tts' => $cfg['tts'], 'llm_providers' => count($cfg['llm']),
    'simulated' => kl_simulated($cfg),
]);
