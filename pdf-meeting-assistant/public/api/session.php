<?php
declare(strict_types=1);
require __DIR__ . '/../_boot.php';
api_boot();

$cfg = app_config();
$authed = Auth::check(false);
json_out([
    'authenticated' => $authed,
    'csrf' => csrf_token(),
    'setupRequired' => !Auth::passwordConfigured(),
    'apiConfigured' => app_api_key() !== '',
    'lockAfterMinutes' => (int) $cfg['lock_after_minutes'],
    'wipeLockedAfterMinutes' => (int) $cfg['wipe_locked_document_after_minutes'],
    'sessionIdleMinutes' => (int) $cfg['session_idle_minutes'],
    'maxPdfMb' => (int) $cfg['max_pdf_mb'],
    'version' => APP_VERSION,
    'usage' => $authed ? Limits::summary() : null,
    'aiPricing' => $authed ? ($cfg['pricing'][(string) $cfg['model']] ?? null) : null,
]);
