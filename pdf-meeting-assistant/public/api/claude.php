<?php
declare(strict_types=1);
/**
 * POST /api/claude.php — v3.5 Claude connector, for the signed-in app (session + CSRF):
 *   status                       connector switch, "ask before every change", connected Claude accounts, activity
 *   set {enabled?, ask_all?}     change the switches (switching off disconnects every Claude account)
 *   disconnect {id}              end one Claude connection
 *   poll {dev, name, busy?}      this device collects a waiting Claude request (only when allowed on the device)
 *   answer {dev, id, result}     this device sends the answer back
 *   leave {dev}                  this device stops collecting
 */
require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/lib/ClaudeOAuth.php';
require_once APP_DIR . '/lib/Bridge.php';

api_boot();
$req = require_post_json_csrf();
Auth::requireAuth();
session_write_close();

if (!ClaudeOAuth::available()) {
    json_out(['error' => 'claude_off'], 404);
}
$action = (string) ($req['action'] ?? 'status');
$dev = (string) ($req['dev'] ?? '');
$devOk = static fn () => preg_match('/^[a-f0-9]{16,64}$/', $dev) === 1;

switch ($action) {
    case 'status':
        json_out(['enabled' => ClaudeOAuth::enabled(), 'ask_all' => ClaudeOAuth::askAll(), 'url' => ClaudeOAuth::resource(),
            'grants' => ClaudeOAuth::grants(), 'activity' => ClaudeOAuth::activity(40), 'devices' => Bridge::devicesOnline(),
            'scopes' => ClaudeOAuth::SCOPES]);
    case 'set': {
        $in = array_intersect_key($req, ['enabled' => 1, 'ask_all' => 1]);
        $r = ClaudeOAuth::setOptions($in);
        if (array_key_exists('enabled', $in)) {
            SecLog::add($r['enabled'] ? 'claude_on' : 'claude_off');
            if (!$r['enabled']) {
                Bridge::clearAll();
            }
        }
        json_out(['ok' => true] + $r);
    }
    case 'disconnect': {
        $id = (string) ($req['id'] ?? '');
        $ok = preg_match('/^g_[a-f0-9]{16}$/', $id) === 1 && ClaudeOAuth::revokeGrant($id);
        if ($ok) {
            SecLog::add('claude_disconnect');
        }
        json_out(['ok' => $ok]);
    }
    case 'poll':
        if (!$devOk() || !ClaudeOAuth::enabled()) {
            json_out(['job' => null, 'off' => !ClaudeOAuth::enabled(), 'next_ms' => 60000]);
        }
        json_out(Bridge::poll($dev, mb_substr(trim((string) ($req['name'] ?? '')), 0, 60), !empty($req['busy'])));
    case 'answer': {
        $id = (string) ($req['id'] ?? '');
        $res = is_array($req['result'] ?? null) ? $req['result'] : ['error' => 'empty'];
        json_out(['ok' => $devOk() && preg_match('/^r[a-f0-9]{16}$/', $id) === 1 && Bridge::answer($dev, $id, $res)]);
    }
    case 'leave':
        if ($devOk()) {
            Bridge::leave($dev);
        }
        json_out(['ok' => true]);
    default:
        json_out(['error' => 'bad_action'], 400);
}
