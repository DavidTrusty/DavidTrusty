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
    'spending_mode' => $cfg['spending_mode'],
    'recognition_providers' => count(kl_providers($cfg, 'whisper')) + count(array_filter(kl_azure_resources($cfg), fn($r) => $r['enabled'] && $r['recognition'])),
    'translation_providers' => count(kl_providers($cfg, 'llm')),
    'azure_voice' => (bool) array_filter(kl_azure_resources($cfg), fn($r) => $r['enabled'] && $r['voice']), 'azure_resources' => count(kl_azure_resources($cfg)), 'gemini_voice' => kl_gtts_cfg($cfg)['available'], 'device_voice' => !empty($cfg['device_voice']),
    'simulated' => kl_simulated($cfg),
    'database' => kl_db_status($cfg), // not_configured | ok | needs_install | error (optional: accounts and sync)
]);
