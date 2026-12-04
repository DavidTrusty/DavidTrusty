<?php
/**
 * Devices of the signed-in person (needs the optional database).
 *
 * POST {op:'list'}                                 -> {current, account:{name, syncEnabled}, devices:[{id,label,agent,createdAt,lastSeenAt,current}]}
 * POST {op:'rename', id, label}                    -> {ok:true}
 * POST {op:'revoke', id, confirm?}                 -> {ok:true}   (revoking THIS device needs confirm:true)
 * POST {op:'revokeOthers'}                         -> {ok:true, revoked:n}
 * POST {op:'register', device?}                    -> {token, device}  (upgrades a pre-3.0 token that has no device id)
 *
 * Every query is filtered by the caller's account id: a device of another person is "not found".
 */
require __DIR__ . '/_lib.php';
[$cfg, $who] = kl_begin('POST');
$db = kl_db_require($cfg);
if (!kl_rate('devices', 60, 60)) kl_fail(429, 'too_many_requests');
$req = kl_body(4096);
$op = (string) ($req['op'] ?? 'list');
$T = fn(string $n) => kl_t($cfg, $n);

if ($op === 'register') {
    [$acc, $dev] = kl_db_who($cfg, $db, $who, true);
    if ($dev !== null) kl_fail(400, 'already_registered');
    $id = kl_device_register($cfg, $db, $acc, kl_clean_label($req['device'] ?? ''), kl_agent_summary((string) ($_SERVER['HTTP_USER_AGENT'] ?? '')));
    $payload = ['c' => (string) $who['c'], 'n' => (string) ($who['n'] ?? ''), 'exp' => (int) $who['exp'], 'd' => $id];
    kl_json(['token' => kl_sign($cfg, $payload), 'device' => $id]);
}

[$acc, $dev] = kl_db_who($cfg, $db, $who);

function kl_dev_id(array $req): string {
    $id = (string) ($req['id'] ?? '');
    if (!preg_match('/^[a-f0-9]{32}$/', $id)) kl_fail(400, 'bad_request', 'device id expected');
    return $id;
}

switch ($op) {
    case 'list':
        $st = $db->prepare("SELECT id, label, agent, created_at, last_seen_at FROM {$T('devices')} WHERE account_id = ? AND revoked_at IS NULL ORDER BY last_seen_at DESC LIMIT 100");
        $st->execute([$acc]);
        $list = array_map(fn($r) => ['id' => $r['id'], 'label' => $r['label'], 'agent' => $r['agent'], 'createdAt' => (int) $r['created_at'], 'lastSeenAt' => (int) $r['last_seen_at'], 'current' => $r['id'] === $dev], $st->fetchAll());
        $a = $db->prepare("SELECT name, sync_enabled FROM {$T('accounts')} WHERE id = ?");
        $a->execute([$acc]);
        $row = $a->fetch();
        kl_json(['current' => $dev, 'account' => ['name' => (string) $row['name'], 'syncEnabled' => (bool) $row['sync_enabled'] && !empty($cfg['sync']['enabled'])], 'devices' => $list]);

    case 'rename':
        $id = kl_dev_id($req);
        $label = kl_clean_label($req['label'] ?? '');
        if ($label === '') kl_fail(400, 'bad_request', 'label expected');
        $st = $db->prepare("UPDATE {$T('devices')} SET label = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL");
        $st->execute([$label, $id, $acc]);
        $chk = $db->prepare("SELECT 1 FROM {$T('devices')} WHERE id = ? AND account_id = ? AND revoked_at IS NULL");
        $chk->execute([$id, $acc]);
        if (!$chk->fetchColumn()) kl_fail(404, 'not_found');
        kl_json(['ok' => true]);

    case 'revoke':
        $id = kl_dev_id($req);
        if ($id === $dev && ($req['confirm'] ?? false) !== true) kl_fail(400, 'confirm_required', 'Revoking this device signs it out');
        $st = $db->prepare("UPDATE {$T('devices')} SET revoked_at = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL");
        $st->execute([time(), $id, $acc]);
        if ($st->rowCount() !== 1) kl_fail(404, 'not_found');
        kl_device_cache($id, true);
        kl_json(['ok' => true]);

    case 'revokeOthers':
        $st = $db->prepare("SELECT id FROM {$T('devices')} WHERE account_id = ? AND id <> ? AND revoked_at IS NULL");
        $st->execute([$acc, $dev]);
        $ids = $st->fetchAll(PDO::FETCH_COLUMN);
        $up = $db->prepare("UPDATE {$T('devices')} SET revoked_at = ? WHERE account_id = ? AND id <> ? AND revoked_at IS NULL");
        $up->execute([time(), $acc, $dev]);
        foreach ($ids as $i) kl_device_cache((string) $i, true);
        kl_json(['ok' => true, 'revoked' => count($ids)]);

    default:
        kl_fail(400, 'bad_request', 'unknown op');
}
