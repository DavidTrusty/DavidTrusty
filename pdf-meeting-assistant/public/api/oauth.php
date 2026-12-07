<?php
declare(strict_types=1);
/**
 * v3.5 Claude connector — OAuth endpoints (reached through the rewrites in public/.htaccess):
 *   /.well-known/oauth-protected-resource[/mcp]  → ?op=prm
 *   /.well-known/oauth-authorization-server       → ?op=asm   (also /.well-known/openid-configuration)
 *   /oauth/register                               → ?op=register  (JSON)
 *   /oauth/token                                  → ?op=token     (form)
 *   /oauth/revoke                                 → ?op=revoke    (form)
 * No PHP session is started here: Claude's servers call these directly, never the owner's browser.
 */
require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/lib/ClaudeOAuth.php';

send_security_headers(false);
header('Cache-Control: no-store');
https_allowed_or_exit(true);

$op = (string) ($_GET['op'] ?? '');
$method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');

if (!ClaudeOAuth::available()) {
    json_out(['error' => 'not_found'], 404);
}

/** Body of a POST: form-encoded (standard) or JSON. */
$body = static function (): array {
    $ct = strtolower((string) ($_SERVER['CONTENT_TYPE'] ?? ''));
    if (str_starts_with($ct, 'application/json')) {
        $raw = file_get_contents('php://input', false, null, 0, 65537);
        if ($raw === false || strlen($raw) > 65536) {
            json_out(['error' => 'invalid_request'], 413);
        }
        $d = json_decode($raw, true);
        return is_array($d) ? $d : [];
    }
    return $_POST;
};

switch ($op) {
    case 'prm':
        json_out(ClaudeOAuth::protectedResourceMetadata());
    case 'asm':
        json_out(ClaudeOAuth::serverMetadata());
    case 'register':
        if ($method !== 'POST') {
            json_out(['error' => 'invalid_request'], 405);
        }
        [$code, $out] = ClaudeOAuth::register($body());
        json_out($out, $code);
    case 'token':
        if ($method !== 'POST') {
            json_out(['error' => 'invalid_request'], 405);
        }
        header('Pragma: no-cache');
        [$code, $out] = ClaudeOAuth::token($body());
        json_out($out, $code);
    case 'revoke':
        if ($method !== 'POST') {
            json_out(['error' => 'invalid_request'], 405);
        }
        $t = (string) ($body()['token'] ?? '');
        if ($t !== '' && ClaudeOAuth::hit('rev', 60, 3600)) {
            ClaudeOAuth::revokeToken($t);
        }
        json_out([]);
    default:
        json_out(['error' => 'not_found'], 404);
}
