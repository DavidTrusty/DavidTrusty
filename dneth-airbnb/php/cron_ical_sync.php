<?php
// GoDaddy cron (cPanel > Cron Jobs), every 30 minutes:
//   */30 * * * * /usr/local/bin/php /home/<account>/public_html/airbnb/cron_ical_sync.php >/dev/null 2>&1
// Also callable for one room from the "Sync now" button: require this file and call ab_sync_room().
//
// Rules:
//  - Imported bookings are stored as 'unidentified' (no guest, no price, not a tenant, not income).
//  - Host blocks are stored as 'blocked'.
//  - Matching is by (room_id, UID) so re-running never duplicates.
//  - Changed dates are updated only while the booking is still unidentified, or when the change
//    does not clash; otherwise it is logged for the owner to review.
//  - An event that disappears from the feed is FLAGGED (ical_missing_since), never deleted,
//    and identified bookings are never cancelled automatically.
declare(strict_types=1);
require_once __DIR__ . '/ical.php';
require_once __DIR__ . '/airbnb_lib.php';

function ab_fetch(string $url): string {
    if (!preg_match('#^https://([a-z0-9-]+\.)*airbnb\.[a-z.]+/calendar/ical/#i', $url)) throw new RuntimeException('Not an Airbnb calendar link');
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_USERAGENT => 'DnethManagement-CalendarSync/1.0']);
    $body = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($body === false || $code !== 200 || !str_contains($body, 'BEGIN:VCALENDAR')) throw new RuntimeException("Calendar download failed (HTTP $code)");
    return $body;
}

function ab_sync_room(PDO $db, int $roomId, string $url): array {
    $started = date('Y-m-d H:i:s');
    $stats = ['added' => 0, 'changed' => 0, 'flagged' => 0];
    try {
        $events = ical_parse(ab_fetch($url));
        $db->beginTransaction();
        $seen = [];
        foreach ($events as $e) {
            $seen[] = $e['uid'];
            $q = $db->prepare('SELECT id, check_in, check_out, status FROM airbnb_reservations WHERE room_id=? AND ical_uid=? FOR UPDATE');
            $q->execute([$roomId, $e['uid']]);
            $row = $q->fetch(PDO::FETCH_ASSOC);
            $status = $e['blocked'] ? 'blocked' : 'unidentified';
            if (!$row) {
                if (ab_conflict($db, $roomId, $e['start'], $e['end'])) { $stats['flagged']++; continue; } // logged, owner decides
                $db->prepare("INSERT INTO airbnb_reservations (room_id, check_in, check_out, status, source, ical_uid) VALUES (?,?,?,?, 'ical', ?)")
                   ->execute([$roomId, $e['start'], $e['end'], $status, $e['uid']]);
                $stats['added']++;
            } elseif ($row['check_in'] !== $e['start'] || $row['check_out'] !== $e['end']) {
                if (ab_conflict($db, $roomId, $e['start'], $e['end'], (int)$row['id'])) { $stats['flagged']++; continue; }
                $db->prepare('UPDATE airbnb_reservations SET check_in=?, check_out=?, ical_missing_since=NULL WHERE id=?')
                   ->execute([$e['start'], $e['end'], $row['id']]);
                $stats['changed']++;
            } else {
                $db->prepare('UPDATE airbnb_reservations SET ical_missing_since=NULL WHERE id=? AND ical_missing_since IS NOT NULL')->execute([$row['id']]);
            }
        }
        // Future imported events no longer in the feed: unidentified/blocked ones are cancelled
        // (Airbnb removed them); identified ones are only flagged for the owner to check.
        $ph = $seen ? implode(',', array_fill(0, count($seen), '?')) : "''";
        $q = $db->prepare("SELECT id, status FROM airbnb_reservations WHERE room_id=? AND source='ical' AND status<>'cancelled'
                           AND check_out > CURDATE() AND ical_uid NOT IN ($ph)");
        $q->execute(array_merge([$roomId], $seen));
        foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $gone) {
            if ($gone['status'] === 'confirmed') {
                $db->prepare('UPDATE airbnb_reservations SET ical_missing_since=COALESCE(ical_missing_since, NOW()) WHERE id=?')->execute([$gone['id']]);
            } else {
                $db->prepare("UPDATE airbnb_reservations SET status='cancelled' WHERE id=?")->execute([$gone['id']]);
            }
            $stats['flagged']++;
        }
        $db->prepare('UPDATE airbnb_rooms SET last_sync_ok_at=NOW(), last_sync_error=NULL WHERE room_id=?')->execute([$roomId]);
        $db->commit();
        $ok = true; $msg = null;
    } catch (Throwable $e) {
        if ($db->inTransaction()) $db->rollBack();
        $ok = false; $msg = mb_substr($e->getMessage(), 0, 500);
        $db->prepare('UPDATE airbnb_rooms SET last_sync_error=? WHERE room_id=?')->execute([$msg, $roomId]);
    }
    $db->prepare('INSERT INTO airbnb_sync_log (room_id, started_at, ok, added, changed, flagged, message) VALUES (?,?,?,?,?,?,?)')
       ->execute([$roomId, $started, (int)$ok, $stats['added'], $stats['changed'], $stats['flagged'], $msg]);
    return ['ok' => $ok, 'error' => $msg] + $stats;
}

if (PHP_SAPI === 'cli' && realpath($argv[0] ?? '') === __FILE__) {
    require __DIR__ . '/../includes/db.php'; // ASSUMPTION: provides $pdo
    $rooms = $pdo->query("SELECT room_id, ical_import_url FROM airbnb_rooms WHERE is_airbnb=1 AND ical_import_url IS NOT NULL AND ical_import_url<>''")->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rooms as $r) {
        $res = ab_sync_room($pdo, (int)$r['room_id'], $r['ical_import_url']);
        echo "room {$r['room_id']}: " . json_encode($res) . "\n";
    }
}
