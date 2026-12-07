<?php
declare(strict_types=1);
require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/lib/Sync.php';
api_boot();

$cfg = app_config();
$authed = Auth::check(false);
json_out([
    'authenticated' => $authed,
    'csrf' => csrf_token(),
    'setupRequired' => !Auth::passwordConfigured(),
    'apiConfigured' => app_api_key() !== '',
    'lockAfterMinutes' => !empty($cfg['stay_signed_in']) ? 0 : (int) $cfg['lock_after_minutes'],   // 0 = never locks
    'staySignedIn' => !empty($cfg['stay_signed_in']),
    'wipeLockedAfterMinutes' => (int) $cfg['wipe_locked_document_after_minutes'],
    'sessionIdleMinutes' => (int) $cfg['session_idle_minutes'],
    'maxPdfMb' => (int) $cfg['max_pdf_mb'],
    'version' => APP_VERSION,
    // v3.4.3: is cloud sync switched on in config.php? (on/off only, so it can be checked from outside after an update)
    'syncEnabled' => Sync::configOn(),              // v3.5: the central library (on/off only)
    'recording' => $authed && !empty($cfg['allow_recording']),      // v2.7: meeting audio recording switched on by the owner
    'usage' => $authed ? Limits::summary() : null,
    'google' => ($authed && $cfg['google_client_id'] !== '') ? ['clientId' => (string) $cfg['google_client_id'], 'apiKey' => (string) $cfg['google_api_key'], 'appId' => (string) $cfg['google_app_id']] : null,
    // v2.1 two-step sign-in status for Settings (signed-in only; no secret, just on/off and how many backup codes are left)
    'totp' => $authed ? (static function (): array { require_once APP_DIR . '/lib/Totp.php'; return ['enabled' => Totp::enabled(), 'backupLeft' => Totp::backupLeft()]; })() : null,
    'aiPricing' => $authed ? ($cfg['pricing'][(string) $cfg['model']] ?? null) : null,
]);
