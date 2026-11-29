<?php
// DRAFT, not deployed. Airbnb helpers written against the real 28af data model:
// one MariaDB table docs(col, id, data JSON, updated_at); helpers db(), get_doc(), put_doc(), audit()
// come from common.php. To ship, paste these functions into api.php (new files are not allowed in
// update packages) and recompute the SHA-256 in dneth-update.json.
//
// Data shapes
//   stays/{id}  {roomId, src:'airbnb', kind:'daily', status:'booked'|'active'|'ended'|'cancelled',
//                name, checkIn, planEnd, abTotal, abFee, rate, icalUid?, created}
//   rooms/{id}.ab {on, open, listing, ical, token, lastSync, syncErr, ev:[{uid,from,to,blk,gone}]}
//   payments    method 'Airbnb' = payout received.  expenses  cat 'Airbnb — …'.
// Airbnb stays never get monthly bills, electricity/water or late fees (kind 'daily' already skips them).
declare(strict_types=1);
require_once __DIR__ . '/ical.php';

/** [a1,a2) and [b1,b2) overlap. Same-day turnover (a2 == b1) is allowed. */
function ab_overlap(string $a1, string $a2, string $b1, string $b2): bool { return $a1 < $b2 && $b1 < $a2; }

function ab_nights(string $in, string $out): int {
  return (int)((strtotime($out . ' 00:00:00 UTC') - strtotime($in . ' 00:00:00 UTC')) / 86400);
}

/** Returns a reason string if the room is busy for [in,out), or null. Run inside the booking transaction. */
function ab_conflict(string $roomId, string $in, string $out, string $ignoreId = '', string $ignoreUid = ''): ?string {
  $today = date('Y-m-d');
  // FOR UPDATE locks this room's stays until commit, so two parallel saves cannot both pass.
  $st = db()->prepare("SELECT id, data FROM docs WHERE col = 'stays' AND JSON_UNQUOTE(JSON_EXTRACT(data, '$.roomId')) = ? FOR UPDATE");
  $st->execute([$roomId]);
  foreach ($st as $r) {
    if ($r['id'] === $ignoreId) continue;
    $s = json_decode($r['data'], true) ?: [];
    $status = (string)($s['status'] ?? '');
    if ($status === 'cancelled' || $status === 'ended') continue;
    $from = (string)($s['checkIn'] ?? '');
    if (($s['src'] ?? '') === 'airbnb' || ($s['kind'] ?? '') === 'daily') {
      $to = (string)($s['planEnd'] ?? '');
    } else {                                   // long-term tenant: occupied until planEnd if still ahead, else open-ended
      $pe = (string)($s['planEnd'] ?? '');
      $to = ($pe !== '' && $pe > $today) ? $pe : '9999-12-31';
    }
    if ($from !== '' && $to !== '' && ab_overlap($in, $out, $from, $to)) return 'stay:' . $r['id'];
  }
  $room = get_doc('rooms', $roomId) ?? [];
  foreach (($room['ab']['ev'] ?? []) as $e) {   // imported Airbnb events not yet linked to a stay
    if (!empty($e['gone']) || ($e['uid'] ?? '') === $ignoreUid) continue;
    if (ab_linked_uid((string)$e['uid'])) continue;
    if (ab_overlap($in, $out, (string)$e['from'], (string)$e['to'])) return !empty($e['blk']) ? 'block' : 'ical:' . $e['uid'];
  }
  if (!empty($room['resv']['from']) && ab_overlap($in, $out, (string)$room['resv']['from'], (string)($room['resv']['to'] ?? '9999-12-31'))) return 'resv';
  return null;
}

function ab_linked_uid(string $uid): ?string {
  if ($uid === '') return null;
  $st = db()->prepare("SELECT id FROM docs WHERE col = 'stays' AND JSON_UNQUOTE(JSON_EXTRACT(data, '$.icalUid')) = ? LIMIT 1");
  $st->execute([$uid]);
  $id = $st->fetchColumn();
  return $id === false ? null : (string)$id;
}

/**
 * Create or update one Airbnb booking in a single transaction. Idempotent: the client sends a
 * random reqId per form submit and a retry with the same reqId returns the same stay.
 */
function ab_book(array $me, array $b): array {
  $roomId = (string)($b['roomId'] ?? ''); $name = trim((string)($b['name'] ?? ''));
  $in = (string)($b['checkIn'] ?? ''); $out = (string)($b['checkOut'] ?? '');
  $total = round((float)($b['total'] ?? 0), 2); $fee = round((float)($b['fee'] ?? 0), 2);
  $reqId = preg_replace('/[^a-z0-9]/i', '', (string)($b['reqId'] ?? ''));
  $id = (string)($b['id'] ?? ''); $uid = (string)($b['icalUid'] ?? '');
  if ($name === '' || mb_strlen($name) > 120) fail('ab_name');
  if (!ical_date(str_replace('-', '', $in)) || !ical_date(str_replace('-', '', $out)) || $out <= $in) fail('ab_dates');
  if ($total <= 0 || $fee < 0 || $fee > $total) fail('ab_total');
  $room = get_doc('rooms', $roomId); if (!$room || empty($room['ab']['on'])) fail('ab_room');
  if (($me['loc'] ?? '') !== '' && ($room['locId'] ?? '') !== $me['loc']) fail('forbidden', 403);
  if ($id === '') $id = 'ab-' . ($reqId !== '' ? substr($reqId, 0, 24) : bin2hex(random_bytes(8)));

  $pdo = db(); $pdo->beginTransaction();
  try {
    $old = get_doc('stays', $id);
    if ($old && ($old['reqId'] ?? '') === $reqId && $reqId !== '' && empty($b['id'])) { $pdo->commit(); return ['ok' => true, 'id' => $id, 'stay' => $old, 'repeat' => true]; }
    if ($uid !== '' && ($linked = ab_linked_uid($uid)) && $linked !== $id) { $pdo->rollBack(); fail('ab_dup_ical'); }
    // duplicate guest: same name, same room, same dates
    $d = $pdo->prepare("SELECT id FROM docs WHERE col='stays' AND id <> ? AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.roomId')) = ? AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.checkIn')) = ? AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.planEnd')) = ? AND LOWER(JSON_UNQUOTE(JSON_EXTRACT(data,'$.name'))) = LOWER(?) AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.status')) <> 'cancelled' LIMIT 1");
    $d->execute([$id, $roomId, $in, $out, $name]);
    if ($d->fetchColumn() !== false) { $pdo->rollBack(); fail('ab_dup_guest'); }
    if ($c = ab_conflict($roomId, $in, $out, $id, $uid)) { $pdo->rollBack(); out(['ok' => false, 'err' => 'ab_conflict', 'with' => $c], 409); }
    $n = ab_nights($in, $out); $today = date('Y-m-d');
    $stay = array_merge($old ?? [], [
      'roomId' => $roomId, 'src' => 'airbnb', 'kind' => 'daily', 'name' => $name,
      'checkIn' => $in, 'planEnd' => $out, 'abTotal' => $total, 'abFee' => $fee, 'rate' => round($total / $n, 2),
      'status' => $out <= $today ? 'ended' : ($in <= $today ? 'active' : 'booked'),
      'reqId' => $reqId, 'phone' => (string)($b['phone'] ?? ($old['phone'] ?? '')), 'note' => (string)($b['note'] ?? ($old['note'] ?? '')),
    ]);
    if ($uid !== '') $stay['icalUid'] = $uid;
    if (!$old) $stay['created'] = date('c');
    put_doc('stays', $id, $stay);
    $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  audit($me, $old ? 'abedit' : 'abbook', 'stays', $id);
  return ['ok' => true, 'id' => $id, 'stay' => $stay];
}

function ab_cancel(array $me, string $id): array {
  $s = get_doc('stays', $id); if (!$s || ($s['src'] ?? '') !== 'airbnb') fail('not_found', 404);
  $room = get_doc('rooms', (string)$s['roomId']) ?? [];
  if (($me['loc'] ?? '') !== '' && ($room['locId'] ?? '') !== $me['loc']) fail('forbidden', 403);
  $s['status'] = 'cancelled'; $s['cancelled'] = date('c');   // history is kept, never deleted
  put_doc('stays', $id, $s); audit($me, 'abcancel', 'stays', $id);
  return ['ok' => true, 'stay' => $s];
}

/** Daily: booked -> active on check-in day, active -> ended after checkout. */
function ab_roll_status(): int {
  $today = date('Y-m-d'); $n = 0;
  foreach (db()->query("SELECT id, data FROM docs WHERE col='stays' AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.src')) = 'airbnb'") as $r) {
    $s = json_decode($r['data'], true) ?: []; $st = $s['status'] ?? '';
    $new = $st;
    if ($st === 'booked' && ($s['checkIn'] ?? '') <= $today) $new = 'active';
    if (($new === 'active') && ($s['planEnd'] ?? '') <= $today) $new = 'ended';
    if ($new !== $st) { $s['status'] = $new; put_doc('stays', $r['id'], $s); $n++; }
  }
  return $n;
}

/** Pull one room's Airbnb iCal feed. Only stores dates and UIDs: Airbnb feeds carry no guest names or prices. */
function ab_sync_room(string $roomId): array {
  $room = get_doc('rooms', $roomId); $ab = $room['ab'] ?? [];
  if (empty($ab['on']) || empty($ab['ical'])) return ['ok' => false, 'err' => 'no_ical'];
  $url = (string)$ab['ical'];
  if (!preg_match('~^https://(www\.)?airbnb\.[a-z.]+/calendar/ical/\d+\.ics(\?[\w=&%.-]*)?$~i', $url)) return ['ok' => false, 'err' => 'bad_url'];
  $ctx = stream_context_create(['http' => ['timeout' => 20, 'user_agent' => 'DnethCalendarSync/1.0'], 'ssl' => ['verify_peer' => true]]);
  $txt = @file_get_contents($url, false, $ctx, 0, 2000000);
  $room = get_doc('rooms', $roomId); $ab = $room['ab'] ?? [];
  if ($txt === false || !str_contains($txt, 'BEGIN:VCALENDAR')) {
    $ab['syncErr'] = 'fetch'; $ab['lastTry'] = date('c'); $room['ab'] = $ab; put_doc('rooms', $roomId, $room);
    return ['ok' => false, 'err' => 'fetch'];
  }
  $own = ab_export_uids($roomId);                          // our own exported events come back in the feed; skip them
  $prev = []; foreach (($ab['ev'] ?? []) as $e) $prev[$e['uid']] = $e;
  $seen = []; $changes = ['new' => 0, 'changed' => 0, 'gone' => 0, 'conflicts' => []];
  foreach (ical_parse($txt) as $e) {
    if (isset($own[$e['uid']])) continue;
    $row = ['uid' => $e['uid'], 'from' => $e['start'], 'to' => $e['end'], 'blk' => $e['blocked'], 'gone' => false];
    if (!isset($prev[$e['uid']])) $changes['new']++;
    elseif ($prev[$e['uid']]['from'] !== $row['from'] || $prev[$e['uid']]['to'] !== $row['to']) $changes['changed']++;
    $seen[$e['uid']] = $row;
    if ($sid = ab_linked_uid($e['uid'])) {               // dates moved on Airbnb: move the linked stay, flag if it now clashes
      $s = get_doc('stays', $sid);
      if ($s && (($s['checkIn'] ?? '') !== $row['from'] || ($s['planEnd'] ?? '') !== $row['to'])) {
        $c = ab_conflict($roomId, $row['from'], $row['to'], $sid, $e['uid']);
        if ($c) { $s['syncFlag'] = 'conflict:' . $c; $changes['conflicts'][] = $sid; }
        else { $s['checkIn'] = $row['from']; $s['planEnd'] = $row['to']; $n = ab_nights($row['from'], $row['to']); $s['rate'] = round((float)$s['abTotal'] / max(1, $n), 2); unset($s['syncFlag']); }
        put_doc('stays', $sid, $s);
      }
    } elseif (!$row['blk'] && ($c = ab_conflict($roomId, $row['from'], $row['to'], '', $e['uid']))) {
      $changes['conflicts'][] = $e['uid'] . '|' . $c;
    }
  }
  foreach ($prev as $uid => $e) {                          // disappeared from the feed = cancelled on Airbnb
    if (isset($seen[$uid]) || !empty($e['gone'])) continue;
    $changes['gone']++;
    if ($e['to'] >= date('Y-m-d')) { $e['gone'] = true; $seen[$uid] = $e; }
    if ($sid = ab_linked_uid($uid)) { $s = get_doc('stays', $sid); if ($s && ($s['status'] ?? '') === 'booked') { $s['syncFlag'] = 'cancelled_on_airbnb'; put_doc('stays', $sid, $s); } }
  }
  $ab['ev'] = array_values($seen); $ab['lastSync'] = date('c'); $ab['lastTry'] = $ab['lastSync']; unset($ab['syncErr']);
  $room['ab'] = $ab; put_doc('rooms', $roomId, $room);
  return ['ok' => true] + $changes;
}

function ab_sync_all(): array {
  $res = [];
  foreach (db()->query("SELECT id FROM docs WHERE col='rooms' AND JSON_EXTRACT(data,'$.ab.on') = true") as $r) {
    try { $res[$r['id']] = ab_sync_room((string)$r['id']); } catch (Throwable $e) { $res[$r['id']] = ['ok' => false, 'err' => 'error']; error_log('absync ' . $r['id'] . ': ' . $e->getMessage()); }
  }
  ab_roll_status();
  return $res;
}

function ab_export_uids(string $roomId): array {
  $u = [];
  $st = db()->prepare("SELECT id FROM docs WHERE col='stays' AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.roomId')) = ?");
  $st->execute([$roomId]);
  foreach ($st as $r) $u['dneth-' . $r['id'] . '@dnethmanagement.com'] = true;
  return $u;
}

/** Public iCal export so Airbnb blocks dates taken by long-term tenants and direct bookings. No names or prices. */
function ab_ical_export(string $token): void {
  if (!preg_match('/^[a-f0-9]{32}$/', $token)) { http_response_code(404); exit; }
  $st = db()->prepare("SELECT id, data FROM docs WHERE col='rooms' AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.ab.token')) = ? LIMIT 1");
  $st->execute([$token]); $r = $st->fetch();
  if (!$r) { http_response_code(404); exit; }
  $roomId = (string)$r['id']; $today = date('Y-m-d');
  $lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dneth Apartment//Calendar//EN', 'CALSCALE:GREGORIAN'];
  $q = db()->prepare("SELECT id, data FROM docs WHERE col='stays' AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.roomId')) = ?");
  $q->execute([$roomId]);
  foreach ($q as $s) {
    $d = json_decode($s['data'], true) ?: [];
    if (in_array($d['status'] ?? '', ['cancelled', 'ended'], true) || !empty($d['icalUid'])) continue;  // Airbnb already knows its own bookings
    $from = (string)($d['checkIn'] ?? ''); $pe = (string)($d['planEnd'] ?? '');
    $to = ($pe !== '' && $pe > $from) ? $pe : date('Y-m-d', strtotime('+1 year'));
    if ($from === '' || $to < $today) continue;
    array_push($lines, 'BEGIN:VEVENT', 'UID:dneth-' . $s['id'] . '@dnethmanagement.com', 'DTSTAMP:' . gmdate('Ymd\THis\Z'),
      'DTSTART;VALUE=DATE:' . str_replace('-', '', $from), 'DTEND;VALUE=DATE:' . str_replace('-', '', $to), 'SUMMARY:' . ical_escape('Not available'), 'END:VEVENT');
  }
  $lines[] = 'END:VCALENDAR';
  header('Content-Type: text/calendar; charset=utf-8'); header('Cache-Control: no-store');
  echo implode("\r\n", $lines) . "\r\n"; exit;
}
