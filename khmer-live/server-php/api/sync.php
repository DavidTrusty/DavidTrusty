<?php
/**
 * End-to-end encrypted sync (needs the optional database).
 *
 * The phone encrypts every item with a key derived from a passphrase only the user knows; this
 * endpoint stores and returns opaque ciphertext. Item ids are opaque too (an HMAC computed on the
 * phone). The server can see: how many items, their sizes, kinds (doc|rec|tomb), revisions and
 * times, and which device sent them. It cannot see titles, text, record names or the passphrase.
 *
 * POST {op:'status'}  -> {enabled, key:null|{salt,iterations,verifier,setAt}, used, quota, maxItemBytes, account, device, seq}
 * POST {op:'setKey', salt, iterations, verifier}   -> {ok}   (only once; 409 key_exists otherwise)
 * POST {op:'reset', confirm:true}                  -> {ok, deleted}   (forgotten passphrase: deletes this account's synced ciphertext)
 * POST {op:'pull', since, limit?}                  -> {items:[{id,kind,rev,seq,updatedAt,device,ciphertext}], cursor, more}
 * POST {op:'push', items:[{id,kind,baseRev,rev,updatedAt,ciphertext}]}
 *      -> {accepted:[{id,rev,seq}], conflicts:[{id,rev,seq}], rejected:[{id,error}], used, quota}
 *      An item whose server revision is newer than baseRev is a conflict and is NOT written.
 */
require __DIR__ . '/_lib.php';
[$cfg, $who] = kl_begin('POST');
$db = kl_db_require($cfg);
[$acc, $dev] = kl_db_who($cfg, $db, $who);
$sync = $cfg['sync'];
if (!kl_rate('sync:' . $acc, max(1, (int) $sync['rate_per_minute']), 60)) kl_fail(429, 'too_many_requests');
$maxItem = max(1024, (int) round((float) $sync['max_item_kb'] * 1024));
$req = kl_body(min(16 * 1048576, $maxItem * 4 + 65536));
$op = (string) ($req['op'] ?? '');
$T = fn(string $n) => kl_t($cfg, $n);

$account = function () use ($db, $T, $acc): array {
    $st = $db->prepare("SELECT sync_enabled, quota_mb, seq, key_salt, key_iterations, key_verifier, key_set_at FROM {$T('accounts')} WHERE id = ?");
    $st->execute([$acc]);
    return $st->fetch() ?: kl_fail(401, 'unauthorized');
};
$quotaOf = fn(array $a): int => (int) round((float) ($a['quota_mb'] ?? $sync['quota_mb']) * 1048576);
$enabled = fn(array $a): bool => !empty($sync['enabled']) && (bool) $a['sync_enabled'];
$used = function () use ($db, $T, $acc): int {
    $st = $db->prepare("SELECT COALESCE(SUM(size), 0) FROM {$T('sync_items')} WHERE account_id = ?");
    $st->execute([$acc]);
    return (int) $st->fetchColumn();
};

$a = $account();
if ($op === 'status') {
    kl_json([
        'enabled' => $enabled($a),
        'key' => $a['key_salt'] === null ? null : ['salt' => $a['key_salt'], 'iterations' => (int) $a['key_iterations'], 'verifier' => $a['key_verifier'], 'setAt' => (int) $a['key_set_at']],
        'used' => $used(), 'quota' => $quotaOf($a), 'maxItemBytes' => $maxItem,
        'account' => substr(hash_hmac('sha256', 'tag:' . $acc, kl_db_pepper($cfg)), 0, 16),
        'device' => $dev, 'seq' => (int) $a['seq'],
    ]);
}
if (!$enabled($a)) kl_fail(403, 'sync_disabled', 'Sync is turned off for this account');

switch ($op) {
    case 'setKey':
        $salt = (string) ($req['salt'] ?? '');
        $verifier = (string) ($req['verifier'] ?? '');
        $iter = $req['iterations'] ?? 0;
        if (!preg_match('/^[A-Za-z0-9+\/=_-]{16,64}$/', $salt) || !preg_match('/^[A-Za-z0-9+\/=_.:-]{16,1024}$/', $verifier) || !is_int($iter) || $iter < 100000 || $iter > 10000000) kl_fail(400, 'bad_request');
        $st = $db->prepare("UPDATE {$T('accounts')} SET key_salt = ?, key_iterations = ?, key_verifier = ?, key_set_at = ? WHERE id = ? AND key_salt IS NULL");
        $st->execute([$salt, $iter, $verifier, time(), $acc]);
        if ($st->rowCount() !== 1) kl_fail(409, 'key_exists', 'A sync passphrase is already set for this account');
        kl_json(['ok' => true]);

    case 'reset':
        if (($req['confirm'] ?? false) !== true) kl_fail(400, 'confirm_required');
        $db->beginTransaction();
        $db->prepare("SELECT id FROM {$T('accounts')} WHERE id = ? FOR UPDATE")->execute([$acc]);
        $del = $db->prepare("DELETE FROM {$T('sync_items')} WHERE account_id = ?");
        $del->execute([$acc]);
        $db->prepare("UPDATE {$T('accounts')} SET key_salt = NULL, key_iterations = NULL, key_verifier = NULL, key_set_at = NULL WHERE id = ?")->execute([$acc]);
        $db->commit();
        kl_json(['ok' => true, 'deleted' => $del->rowCount()]);

    case 'pull':
        $since = $req['since'] ?? 0;
        $limit = $req['limit'] ?? 100;
        if (!is_int($since) || $since < 0 || !is_int($limit)) kl_fail(400, 'bad_request');
        $limit = max(1, min(200, $limit));
        $st = $db->prepare("SELECT item_id, kind, rev, seq, updated_at, device_id, ciphertext FROM {$T('sync_items')} WHERE account_id = ? AND seq > ? ORDER BY seq ASC LIMIT " . ($limit + 1));
        $st->execute([$acc, $since]);
        $items = []; $bytes = 0; $more = false; $cursor = $since;
        foreach ($st->fetchAll() as $i => $r) {
            if ($i >= $limit || ($items && $bytes + strlen($r['ciphertext']) > 4 * 1048576)) { $more = true; break; }
            $bytes += strlen($r['ciphertext']);
            $items[] = ['id' => $r['item_id'], 'kind' => $r['kind'], 'rev' => (int) $r['rev'], 'seq' => (int) $r['seq'], 'updatedAt' => (int) $r['updated_at'], 'device' => $r['device_id'], 'ciphertext' => $r['ciphertext']];
            $cursor = (int) $r['seq'];
        }
        kl_json(['items' => $items, 'cursor' => $cursor, 'more' => $more]);

    case 'push':
        $list = $req['items'] ?? null;
        if (!is_array($list) || !array_is_list($list) || count($list) > 100) kl_fail(400, 'bad_request', 'items: at most 100');
        $accepted = []; $conflicts = []; $rejected = [];
        $db->beginTransaction();
        try {
            // the account row lock serialises pushes of one account, so sequence numbers are
            // committed in order and a pull never skips an item
            $lock = $db->prepare("SELECT seq, quota_mb FROM {$T('accounts')} WHERE id = ? FOR UPDATE");
            $lock->execute([$acc]);
            $row = $lock->fetch();
            $seq = (int) $row['seq'];
            $quota = $quotaOf($row + ['quota_mb' => null]);
            $usedNow = $used();
            $get = $db->prepare("SELECT rev, seq, size FROM {$T('sync_items')} WHERE account_id = ? AND item_id = ? FOR UPDATE");
            $put = $db->prepare("INSERT INTO {$T('sync_items')} (account_id, item_id, kind, rev, seq, device_id, updated_at, size, ciphertext) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE kind = VALUES(kind), rev = VALUES(rev), seq = VALUES(seq), device_id = VALUES(device_id), updated_at = VALUES(updated_at), size = VALUES(size), ciphertext = VALUES(ciphertext)");
            foreach ($list as $it) {
                $id = is_array($it) ? (string) ($it['id'] ?? '') : '';
                if (!preg_match('/^[A-Za-z0-9_-]{16,64}$/', $id)) { $rejected[] = ['id' => $id === '' ? null : substr($id, 0, 64), 'error' => 'bad_item']; continue; }
                $kind = $it['kind'] ?? '';
                $base = $it['baseRev'] ?? -1;
                $rev = $it['rev'] ?? 0;
                $upd = $it['updatedAt'] ?? 0;
                $ct = $it['ciphertext'] ?? '';
                if (!in_array($kind, ['doc', 'rec', 'tomb'], true) || !is_int($base) || $base < 0 || !is_int($rev) || $rev < 1 || !is_int($upd) || $upd < 0 || !is_string($ct) || $ct === '' || !preg_match('/^[A-Za-z0-9+\/=_.:-]+$/', $ct)) { $rejected[] = ['id' => $id, 'error' => 'bad_item']; continue; }
                $size = strlen($ct);
                if ($size > $maxItem) { $rejected[] = ['id' => $id, 'error' => 'too_large']; continue; }
                $get->execute([$acc, $id]);
                $cur = $get->fetch() ?: null;
                if ($cur && (int) $cur['rev'] > $base) { $conflicts[] = ['id' => $id, 'rev' => (int) $cur['rev'], 'seq' => (int) $cur['seq']]; continue; }
                $old = $cur ? (int) $cur['size'] : 0;
                if ($kind !== 'tomb' && $quota > 0 && $usedNow - $old + $size > $quota) { $rejected[] = ['id' => $id, 'error' => 'quota_exceeded']; continue; }
                $newRev = max($rev, $cur ? (int) $cur['rev'] + 1 : 1);
                $seq++;
                $put->execute([$acc, $id, $kind, $newRev, $seq, $dev, $upd, $size, $ct]);
                $usedNow += $size - $old;
                $accepted[] = ['id' => $id, 'rev' => $newRev, 'seq' => $seq];
            }
            $db->prepare("UPDATE {$T('accounts')} SET seq = ? WHERE id = ?")->execute([$seq, $acc]);
            $db->commit();
        } catch (Throwable $e) {
            $db->rollBack();
            error_log('khmer-live sync: ' . $e->getMessage());
            kl_fail(500, 'storage', 'The items could not be saved');
        }
        kl_json(['accepted' => $accepted, 'conflicts' => $conflicts, 'rejected' => $rejected, 'used' => $usedNow, 'quota' => $quota]);

    default:
        kl_fail(400, 'bad_request', 'unknown op');
}
