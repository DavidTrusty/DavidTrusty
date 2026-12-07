<?php
declare(strict_types=1);
/**
 * v3.5 Claude connector — MCP endpoint (https://<site>/mcp, rewritten here by public/.htaccess).
 * Streamable HTTP, stateless: every POST carries one JSON-RPC message and gets one JSON answer. GET (server-sent
 * events) is not offered. Every request needs a valid OAuth access token; without one the answer is 401 with the
 * address of our OAuth metadata, which is how Claude starts the sign-in.
 */
require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/lib/Mcp.php';

send_security_headers(false);
header('Cache-Control: no-store');
https_allowed_or_exit(true);

if (!ClaudeOAuth::available()) {
    json_out(['error' => 'not_found'], 404);
}

// Browsers must not reach this endpoint from other websites (DNS-rebinding guard); Claude's servers send no Origin.
$origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
if ($origin !== '' && !in_array($origin, ['https://claude.ai', 'https://claude.com', ClaudeOAuth::base()], true)) {
    json_out(['error' => 'bad_origin'], 403);
}

$method = (string) ($_SERVER['REQUEST_METHOD'] ?? '');
if ($method !== 'POST') {
    header('Allow: POST');
    json_out(['error' => 'method_not_allowed'], 405);
}

$auth = (string) ($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
if ($auth === '' && function_exists('getallheaders')) {
    foreach (getallheaders() as $k => $v) {
        if (strcasecmp((string) $k, 'Authorization') === 0) {
            $auth = (string) $v;
        }
    }
}
$grant = ClaudeOAuth::bearer($auth);
if ($grant === null) {
    header('WWW-Authenticate: Bearer resource_metadata="' . ClaudeOAuth::base() . '/.well-known/oauth-protected-resource/mcp"' . ($auth !== '' ? ', error="invalid_token"' : ''));
    json_out(['error' => 'unauthorized'], 401);
}

$raw = file_get_contents('php://input', false, null, 0, 1048577);
if ($raw === false || strlen($raw) > 1048576) {
    json_out(['jsonrpc' => '2.0', 'id' => null, 'error' => ['code' => -32600, 'message' => 'Request too large']], 413);
}
$msg = json_decode($raw, true);
if (!is_array($msg) || array_is_list($msg)) {
    json_out(['jsonrpc' => '2.0', 'id' => null, 'error' => ['code' => -32700, 'message' => 'Parse error (send one JSON-RPC object)']], 400);
}
if (isset($msg['method'])) {
    @set_time_limit(120);
    $out = Mcp::handle($msg, $grant);
    if ($out === null) {
        http_response_code(202);
        exit;
    }
    json_out($out);
}
// a JSON-RPC response or anything else from the client: accepted, nothing to say
http_response_code(202);
exit;
