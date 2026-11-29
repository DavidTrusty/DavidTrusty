<?php
// Calendar link that Airbnb imports (Airbnb > Calendar > Availability > Import calendar),
// so dates booked or occupied in Dneth Management are closed on Airbnb.
// URL: https://dnethmanagement.com/airbnb/ical_export.php?room=101&key=<export_token>
// Exposes dates only. No guest names, prices or personal details.
declare(strict_types=1);
require __DIR__ . '/../includes/db.php'; // ASSUMPTION: provides $pdo
require __DIR__ . '/ical.php';
require __DIR__ . '/airbnb_lib.php';

$key = (string)($_GET['key'] ?? '');
if (!preg_match('/^[a-f0-9]{40}$/', $key)) { http_response_code(404); exit; }
$q = $pdo->prepare('SELECT room_id FROM airbnb_rooms WHERE export_token = ?');
$q->execute([$key]);
$roomId = (int)$q->fetchColumn();
if (!$roomId) { http_response_code(404); exit; }

$busy = [];
// Manual bookings only: imported ones came from Airbnb, so echoing them back is pointless.
$q = $pdo->prepare("SELECT id, check_in, check_out FROM airbnb_reservations WHERE room_id=? AND source='manual' AND status='confirmed' AND check_out >= CURDATE()");
$q->execute([$roomId]);
foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $r) $busy[] = ["res{$r['id']}", $r['check_in'], $r['check_out']];
// Long-term occupancy. ASSUMPTION about column names.
$t = AB_TENANTS_TABLE;
$q = $pdo->prepare("SELECT id, move_in_date, COALESCE(move_out_date, DATE_ADD(CURDATE(), INTERVAL 18 MONTH)) AS out_d FROM `$t`
                    WHERE room_id=? AND tenant_type='long_term' AND (move_out_date IS NULL OR move_out_date >= CURDATE())");
$q->execute([$roomId]);
foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $l) $busy[] = ["lt{$l['id']}", max($l['move_in_date'], date('Y-m-d')), $l['out_d']];

header('Content-Type: text/calendar; charset=utf-8');
$lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dneth Management//Airbnb export//EN', 'CALSCALE:GREGORIAN'];
$stamp = gmdate('Ymd\THis\Z');
foreach ($busy as [$uid, $a, $b]) {
    if ($b <= $a) continue;
    $lines[] = 'BEGIN:VEVENT';
    $lines[] = "UID:$uid-room$roomId@dnethmanagement.com";
    $lines[] = "DTSTAMP:$stamp";
    $lines[] = 'DTSTART;VALUE=DATE:' . str_replace('-', '', $a);
    $lines[] = 'DTEND;VALUE=DATE:' . str_replace('-', '', $b);
    $lines[] = 'SUMMARY:' . ical_escape('Not available');
    $lines[] = 'END:VEVENT';
}
$lines[] = 'END:VCALENDAR';
echo implode("\r\n", $lines) . "\r\n";
