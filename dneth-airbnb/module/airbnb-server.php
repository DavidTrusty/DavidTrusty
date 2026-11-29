<?php
// Airbnb server functions as appended to api.php in update 2026-11-29a (plus the abbook/abcancel/abroom/absync cases, the public abical export and the CLI absync branch).
/* ===== 29a: Airbnb / short-term rentals =====
   Bookings are ordinary daily stays (kind 'daily', so no electricity/water, no late fee, no monthly rent)
   with src 'airbnb', abTotal (whole stay), abFee (Airbnb service fee), status booked|active|ended|cancelled.
   Per-room Airbnb settings + imported iCal events live in ONE doc: config/airbnb {rooms:{roomId:{…}}},
   so editing a room never touches them. Works on MySQL/MariaDB (production) and SQLite (staging): no JSON SQL. */
function ab_today(): string { return date('Y-m-d'); }
function ab_date_ok(string $d): bool { return (bool)preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $d, $m) && checkdate((int)$m[2], (int)$m[3], (int)$m[1]); }
function ab_add_days(string $d, int $n): string { return date('Y-m-d', strtotime($d . ' 12:00:00 ' . ($n >= 0 ? '+' : '') . $n . ' days')); }
function ab_nights(string $in, string $out): int { return (int)round((strtotime($out . ' 12:00:00') - strtotime($in . ' 12:00:00')) / 86400); }
function ab_overlap(string $a1, string $a2, string $b1, string $b2): bool { return $a1 < $b2 && $b1 < $a2; }  // same-day turnover allowed
function ab_cfg(): array { $c = get_doc('config', 'airbnb'); if (!is_array($c)) $c = []; if (!isset($c['rooms']) || !is_array($c['rooms'])) $c['rooms'] = []; return $c; }
/* row lock for the rest of the transaction (InnoDB row lock on MySQL, write lock on SQLite); no data changes */
function ab_lock(string $col, string $id): void { db()->prepare('UPDATE docs SET data = data WHERE col = ? AND id = ?')->execute([$col, $id]); }
function ab_room_stays(string $roomId): array {
  $out = [];
  foreach (db()->query("SELECT id, data FROM docs WHERE col = 'stays'") as $r) {
    $s = json_decode((string)$r['data'], true);
    if (is_array($s) && ($s['roomId'] ?? '') === $roomId) { $s['id'] = (string)$r['id']; $out[] = $s; }
  }
  return $out;
}
/* the dates a stay occupies, or null if it no longer blocks the room */
function ab_span(array $s): ?array {
  $st = (string)($s['status'] ?? ''); $in = (string)($s['checkIn'] ?? '');
  if ($in === '' || $st === 'ended' || $st === 'cancelled') return null;
  $t = ab_today();
  if (($s['kind'] ?? '') === 'daily') {
    $out = (string)($s['checkOut'] ?? '');
    if ($out === '' || $out <= $in) $out = '9999-12-31';
    if ($st === 'active' && $out <= $t) $out = ab_add_days($t, 1);   // not checked out yet: still in the room today
    return [$in, $out];
  }
  $pe = (string)($s['planEnd'] ?? '');
  return [$in, ($pe !== '' && $pe > $t) ? $pe : '9999-12-31'];        // long-term tenant
}
function ab_linked(array $stays, string $uid): ?array { if ($uid === '') return null; foreach ($stays as $s) if (($s['icalUid'] ?? '') === $uid && ($s['status'] ?? '') !== 'cancelled') return $s; return null; }
/* first clash for [in,out) in a room, or null */
function ab_conflict(string $roomId, string $in, string $out, string $ignoreId, string $ignoreUid, array $stays, array $cfg): ?array {
  $room = get_doc('rooms', $roomId) ?? [];
  if (!empty($room['blocked'])) return ['type' => 'off'];
  foreach ($stays as $s) {
    if ($s['id'] === $ignoreId) continue;
    $sp = ab_span($s);
    if ($sp && ab_overlap($in, $out, $sp[0], $sp[1])) return ['type' => 'stay', 'id' => $s['id'], 'name' => (string)($s['name'] ?? ''), 'from' => $sp[0], 'to' => $sp[1], 'kind' => (string)($s['kind'] ?? '')];
  }
  $rv = $room['resv'] ?? null;
  if (is_array($rv) && !empty($rv['name'])) {
    $f = (string)($rv['from'] ?? '') ?: ab_today(); $to = (string)($rv['to'] ?? '') ?: '9999-12-31';
    if (ab_overlap($in, $out, $f, $to)) return ['type' => 'resv', 'name' => (string)$rv['name'], 'from' => $f];
  }
  foreach ((array)($cfg['rooms'][$roomId]['ev'] ?? []) as $e) {
    $u = (string)($e['uid'] ?? '');
    if (!empty($e['gone']) || $u === $ignoreUid || ab_linked($stays, $u)) continue;
    if (ab_overlap($in, $out, (string)$e['from'], (string)$e['to'])) return ['type' => !empty($e['blk']) ? 'block' : 'ical', 'from' => (string)$e['from'], 'to' => (string)$e['to']];
  }
  return null;
}
function ab_status(string $in, string $old): string {
  if (in_array($old, ['active', 'ended'], true)) return $old;      // never move a checked-in guest back to "booked"
  return $in <= ab_today() ? 'active' : 'booked';
}
/* add or edit one booking: everything in ONE transaction; a retry with the same reqId returns the same booking */
function ab_book(array $me, array $b): void {
  $roomId = (string)($b['roomId'] ?? ''); $name = trim(preg_replace('/\s+/u', ' ', (string)($b['name'] ?? '')));
  $in = (string)($b['checkIn'] ?? ''); $out = (string)($b['checkOut'] ?? '');
  $total = round((float)($b['total'] ?? 0), 2); $fee = round((float)($b['fee'] ?? 0), 2);
  $req = substr(preg_replace('/[^A-Za-z0-9]/', '', (string)($b['reqId'] ?? '')), 0, 32);
  $id = (string)($b['id'] ?? ''); $uid = substr((string)($b['icalUid'] ?? ''), 0, 255);
  if (mb_strlen($name) < 2 || mb_strlen($name) > 120) fail('ab_name');
  if (!ab_date_ok($in) || !ab_date_ok($out) || $out <= $in) fail('ab_dates');
  if (ab_nights($in, $out) > 366) fail('ab_dates');
  if (!($total > 0) || $total > 1000000 || $fee < 0 || $fee >= $total) fail('ab_total');
  if ($req === '' && $id === '') fail('ab_req');
  if ($id !== '' && !preg_match('/^[A-Za-z0-9_-]{4,64}$/', $id)) fail('bad_id');
  $room = get_doc('rooms', $roomId); if (!$room) fail('ab_room', 404);
  if (($me['loc'] ?? '') !== '' && ($room['locId'] ?? '') !== $me['loc']) fail('forbidden', 403);
  $pdo = db(); $pdo->beginTransaction();
  try {
    ab_lock('rooms', $roomId); ab_lock('config', 'airbnb');
    $stays = ab_room_stays($roomId); $cfg = ab_cfg();
    if ($id === '') {                                               // new booking: idempotent by reqId
      foreach ($stays as $s) if (($s['abReq'] ?? '') === $req) { $pdo->commit(); out(['ok' => true, 'id' => $s['id'], 'stay' => $s, 'repeat' => true]); }
      $id = 'ab' . substr(base_convert((string)time(), 10, 36), -6) . bin2hex(random_bytes(5));
      $old = null;
    } else {
      $old = get_doc('stays', $id);
      if (!$old || ($old['src'] ?? '') !== 'airbnb') { $pdo->rollBack(); fail('not_found', 404); }
      if (($old['status'] ?? '') === 'cancelled') { $pdo->rollBack(); fail('ab_cancelled', 409); }
      if (($old['roomId'] ?? '') !== $roomId && ($old['status'] ?? '') !== 'booked') { $pdo->rollBack(); fail('ab_moved', 409); }
      if (!empty($old['icalUid'])) $uid = (string)$old['icalUid'];  // linked to Airbnb: Airbnb owns the dates
      $ost = (string)($old['status'] ?? '');
      if (($ost === 'active' || $ost === 'ended') && $in !== (string)($old['checkIn'] ?? '')) { $pdo->rollBack(); fail('ab_started', 409); }   // invoices already follow these dates
      if ($ost === 'ended' && $out !== (string)($old['checkOut'] ?? '')) { $pdo->rollBack(); fail('ab_started', 409); }
    }
    $ac = $cfg['rooms'][$roomId] ?? [];
    if (!$old && empty($ac['on'])) { $pdo->rollBack(); fail('ab_room_off', 409); }
    if ($uid !== '') { $l = ab_linked($stays, $uid); if ($l && $l['id'] !== $id) { $pdo->rollBack(); fail('ab_dup_ical', 409); } }
    foreach ($stays as $s) {                                        // the same guest twice for the same dates
      if ($s['id'] === $id || ($s['status'] ?? '') === 'cancelled') continue;
      if (mb_strtolower((string)($s['name'] ?? '')) === mb_strtolower($name) && ($s['checkIn'] ?? '') === $in && ($s['checkOut'] ?? '') === $out) { $pdo->rollBack(); fail('ab_dup_guest', 409); }
    }
    if ($c = ab_conflict($roomId, $in, $out, $id, $uid, $stays, $cfg)) { $pdo->rollBack(); out(['error' => 'ab_conflict', 'with' => $c], 409); }
    $n = ab_nights($in, $out);
    $base = ['fpcs' => ['ok' => false, 'reg' => '', 'exp' => ''], 'ppExp' => '', 'entryDate' => '', 'visaType' => '', 'visaExp' => '', 'visaNo' => '', 'idType' => '', 'gender' => '', 'noId' => true, 'idno' => '',
      'address' => '', 'addr' => ['text' => ''], 'dob' => '', 'nationality' => '', 'deposit' => 0, 'depositDate' => '', 'elecRate' => 0, 'elecStart' => 0, 'waterRate' => 0, 'waterStart' => 0, 'planEnd' => '', 'created' => date('Y-m-d')];
    $stay = array_merge($base, $old ?? [], [
      'id' => $id, 'roomId' => $roomId, 'kind' => 'daily', 'src' => 'airbnb', 'name' => $name,
      'phone' => substr(trim((string)($b['phone'] ?? ($old['phone'] ?? ''))), 0, 40), 'people' => max(1, min(30, (int)($b['people'] ?? ($old['people'] ?? 1)))),
      'note' => substr(trim((string)($b['note'] ?? ($old['note'] ?? ''))), 0, 500),
      'checkIn' => $in, 'billStart' => $in, 'checkOut' => $out, 'abTotal' => $total, 'abFee' => $fee, 'abNights' => $n, 'rate' => $total / $n,
      'status' => ab_status($in, (string)($old['status'] ?? '')),
    ]);
    if ($req !== '' && !$old) $stay['abReq'] = $req;
    if ($uid !== '') $stay['icalUid'] = $uid;
    unset($stay['abFlag']);
    guard_write($me, 'stays', $id, $stay);
    put_doc('stays', $id, $stay);
    $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  audit($me, $old ? 'ab:edit' : 'ab:book', 'stays', $id);
  out(['ok' => true, 'id' => $id, 'stay' => $stay]);
}
/* cancel a booking that has not started; the record is kept as history */
function ab_cancel(array $me, string $id, string $why): void {
  $pdo = db(); $pdo->beginTransaction();
  try {
    $s = get_doc('stays', $id);
    if (!$s || ($s['src'] ?? '') !== 'airbnb') { $pdo->rollBack(); fail('not_found', 404); }
    $room = get_doc('rooms', (string)($s['roomId'] ?? '')) ?? [];
    if (($me['loc'] ?? '') !== '' && ($room['locId'] ?? '') !== $me['loc']) { $pdo->rollBack(); fail('forbidden', 403); }
    if (($s['status'] ?? '') !== 'booked') { $pdo->rollBack(); fail('ab_not_booked', 409); }
    $s['status'] = 'cancelled'; $s['cancelled'] = date('Y-m-d'); $s['cancelNote'] = substr($why, 0, 200); unset($s['abFlag']);
    guard_write($me, 'stays', $id, $s); put_doc('stays', $id, $s); $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  audit($me, 'ab:cancel', 'stays', $id); out(['ok' => true, 'stay' => $s]);
}
function ab_ical_url_ok(string $u): bool { return $u === '' || (bool)preg_match('~^https://([a-z0-9-]+\.)*airbnb\.[a-z.]{2,12}/calendar/ical/[0-9]+\.ics(\?[A-Za-z0-9_=&%.-]*)?$~i', $u); }
function ab_listing_ok(string $u): bool { return $u === '' || (bool)preg_match('~^https://([a-z0-9-]+\.)*airbnb\.[a-z.]{2,12}/~i', $u); }
/* save one room's Airbnb settings (admin) */
function ab_room_save(array $me, array $b): void {
  if (($me['role'] ?? '') !== 'admin') fail('forbidden', 403);
  $roomId = (string)($b['roomId'] ?? ''); $room = get_doc('rooms', $roomId); if (!$room) fail('ab_room', 404);
  if (($me['loc'] ?? '') !== '' && ($room['locId'] ?? '') !== $me['loc']) fail('forbidden', 403);
  $ical = trim((string)($b['ical'] ?? '')); $listing = trim((string)($b['listing'] ?? ''));
  if (!ab_ical_url_ok($ical)) fail('ab_ical_url'); if (!ab_listing_ok($listing)) fail('ab_listing_url');
  $pdo = db(); $pdo->beginTransaction();
  try {
    ab_lock('config', 'airbnb'); $cfg = ab_cfg(); $r = $cfg['rooms'][$roomId] ?? [];
    if (($r['ical'] ?? '') !== $ical) { $r['ev'] = []; unset($r['lastSync'], $r['syncErr'], $r['lastTry']); }
    $r['on'] = !empty($b['on']); $r['listing'] = substr($listing, 0, 400); $r['ical'] = substr($ical, 0, 600);
    $r['name'] = substr(trim((string)($b['name'] ?? ($r['name'] ?? ''))), 0, 120);
    if (empty($r['token'])) $r['token'] = bin2hex(random_bytes(16));
    $cfg['rooms'][$roomId] = $r; put_doc('config', 'airbnb', $cfg); $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  audit($me, 'ab:room', 'rooms', $roomId); out(['ok' => true, 'room' => $r]);
}
/* what the browser gets: tokens and feed links only for administrators; location users see only their rooms */
function ab_public_cfg(?array $me): array {
  $c = ab_cfg(); $out = ['rooms' => []]; $loc = (string)($me['loc'] ?? ''); $adm = ($me['role'] ?? '') === 'admin';
  foreach ($c['rooms'] as $rid => $r) {
    if ($loc !== '') { $room = get_doc('rooms', (string)$rid); if (($room['locId'] ?? '') !== $loc) continue; }
    $r['hasIcal'] = !empty($r['ical']);
    if (!$adm) unset($r['token'], $r['ical']);
    $out['rooms'][$rid] = $r;
  }
  return ['rooms' => (object)$out['rooms']];
}
/* never let the Airbnb settings stop the app from loading */
function ab_safe_cfg(?array $me): array { try { return ab_public_cfg($me); } catch (Throwable $e) { error_log('dneth ab cfg: ' . $e->getMessage()); return ['rooms' => (object)[]]; } }
function ab_fetch(string $url): ?string {
  if (!function_exists('curl_init')) return null;
  $ch = curl_init($url);
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 25,
    CURLOPT_USERAGENT => 'DnethApartment-CalendarSync/1.0', CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_MAXFILESIZE => 3000000]);
  $raw = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
  return ($code === 200 && is_string($raw) && strpos($raw, 'BEGIN:VCALENDAR') !== false) ? $raw : null;
}
function ab_ical_date(string $v): ?string { if (!preg_match('/^(\d{4})(\d{2})(\d{2})/', $v, $m)) return null; return checkdate((int)$m[2], (int)$m[3], (int)$m[1]) ? "$m[1]-$m[2]-$m[3]" : null; }
/* minimal RFC 5545 reader: UID, DTSTART, DTEND, SUMMARY, STATUS. Airbnb feeds carry no guest names or prices. */
function ab_ical_parse(string $text): array {
  $text = preg_replace("/\n[ \t]/", '', str_replace(["\r\n", "\r"], "\n", $text)); $evs = []; $cur = null;
  foreach (explode("\n", $text) as $line) {
    if ($line === 'BEGIN:VEVENT') { $cur = []; continue; }
    if ($line === 'END:VEVENT') { if ($cur) $evs[] = $cur; $cur = null; continue; }
    if ($cur === null || strpos($line, ':') === false) continue;
    [$k, $v] = explode(':', $line, 2); $k = strtoupper(explode(';', $k)[0]);
    if (in_array($k, ['UID', 'DTSTART', 'DTEND', 'SUMMARY', 'STATUS'], true)) $cur[$k] = trim($v);
  }
  $out = [];
  foreach ($evs as $e) {
    $f = ab_ical_date($e['DTSTART'] ?? ''); $t = ab_ical_date($e['DTEND'] ?? '');
    if (!$f || empty($e['UID'])) continue; if (!$t || $t <= $f) $t = ab_add_days($f, 1);
    if (strtoupper($e['STATUS'] ?? '') === 'CANCELLED') continue;
    $out[] = ['uid' => substr($e['UID'], 0, 255), 'from' => $f, 'to' => $t, 'blk' => stripos($e['SUMMARY'] ?? '', 'not available') !== false || stripos($e['SUMMARY'] ?? '', 'blocked') !== false];
  }
  return $out;
}
/* pull one room's feed; dates moved on Airbnb move a linked booking that has not started, anything else is flagged for a person */
function ab_sync_room(string $roomId): array {
  $cfg0 = ab_cfg(); $url = (string)($cfg0['rooms'][$roomId]['ical'] ?? '');
  if (empty($cfg0['rooms'][$roomId]['on']) || $url === '') return ['ok' => false, 'err' => 'no_ical'];
  if (!ab_ical_url_ok($url)) return ['ok' => false, 'err' => 'bad_url'];
  $raw = ab_fetch($url);                                          // network call outside the transaction
  $pdo = db(); $pdo->beginTransaction();
  try {
    ab_lock('config', 'airbnb'); ab_lock('rooms', $roomId); $cfg = ab_cfg(); $r = $cfg['rooms'][$roomId] ?? []; $r['lastTry'] = date('c');
    if ($raw === null) { $r['syncErr'] = 'fetch'; $cfg['rooms'][$roomId] = $r; put_doc('config', 'airbnb', $cfg); $pdo->commit(); return ['ok' => false, 'err' => 'fetch']; }
    $own = 'dneth-'; $prev = []; foreach ((array)($r['ev'] ?? []) as $e) $prev[(string)$e['uid']] = $e;
    $stays = ab_room_stays($roomId); $seen = []; $res = ['ok' => true, 'new' => 0, 'changed' => 0, 'gone' => 0, 'flags' => 0]; $t = ab_today();
    foreach (ab_ical_parse($raw) as $e) {
      if (strpos($e['uid'], $own) === 0) continue;                 // our own export coming back
      if ($e['to'] < ab_add_days($t, -60)) continue;               // keep only recent and future dates
      $p = $prev[$e['uid']] ?? null;
      if (!$p) $res['new']++; elseif ($p['from'] !== $e['from'] || $p['to'] !== $e['to']) $res['changed']++;
      $row = ['uid' => $e['uid'], 'from' => $e['from'], 'to' => $e['to'], 'blk' => $e['blk']];
      if (!$e['blk'] && !ab_linked($stays, $e['uid'])) {             // a booking typed in by hand before the calendar was connected: same room, same dates = same booking
        foreach ($stays as $k => $s0) if (($s0['src'] ?? '') === 'airbnb' && empty($s0['icalUid']) && in_array($s0['status'] ?? '', ['booked', 'active'], true) && ($s0['checkIn'] ?? '') === $e['from'] && ($s0['checkOut'] ?? '') === $e['to']) {
          $s1 = get_doc('stays', $s0['id']); if ($s1) { $s1['icalUid'] = $e['uid']; put_doc('stays', $s0['id'], $s1); $stays[$k]['icalUid'] = $e['uid']; $res['linked'] = ($res['linked'] ?? 0) + 1; } break;
        }
      }
      if ($l = ab_linked($stays, $e['uid'])) {
        if (($l['checkIn'] ?? '') !== $e['from'] || ($l['checkOut'] ?? '') !== $e['to']) {
          $c = ($l['status'] ?? '') === 'booked' ? ab_conflict($roomId, $e['from'], $e['to'], $l['id'], $e['uid'], $stays, $cfg) : ['type' => 'started'];
          $s = get_doc('stays', $l['id']);
          if ($s) {
            if ($c) { $s['abFlag'] = 'dates|' . $e['from'] . '|' . $e['to']; $res['flags']++; }
            else { $n = ab_nights($e['from'], $e['to']); $s['checkIn'] = $e['from']; $s['billStart'] = $e['from']; $s['checkOut'] = $e['to']; $s['abNights'] = $n; $s['rate'] = (float)$s['abTotal'] / max(1, $n); unset($s['abFlag']); }
            put_doc('stays', $l['id'], $s);
          }
        } elseif (!empty($l['abFlag'])) { $s = get_doc('stays', $l['id']); if ($s) { unset($s['abFlag']); put_doc('stays', $l['id'], $s); } }
      }
      $seen[$e['uid']] = $row;
    }
    foreach ($prev as $u => $e) {                                  // gone from the feed = cancelled or unblocked on Airbnb
      if (isset($seen[$u])) continue;
      if (empty($e['gone'])) $res['gone']++;
      $l = ab_linked($stays, (string)$u);
      if ($l && ($l['status'] ?? '') === 'booked') { $s = get_doc('stays', $l['id']); if ($s && ($s['abFlag'] ?? '') !== 'gone') { $s['abFlag'] = 'gone'; put_doc('stays', $l['id'], $s); $res['flags']++; } }
      if ($l && (string)($e['to'] ?? '') >= $t) { $e['gone'] = true; $seen[$u] = $e; }
    }
    $r['ev'] = array_values($seen); $r['lastSync'] = date('c'); unset($r['syncErr']);
    $cfg['rooms'][$roomId] = $r; put_doc('config', 'airbnb', $cfg); $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  return $res;
}
function ab_sync_all(bool $onlyDue = false): array {
  $out = [];
  foreach (ab_cfg()['rooms'] as $rid => $r) {
    if (empty($r['on']) || empty($r['ical'])) continue;
    if ($onlyDue && !empty($r['lastTry']) && strtotime((string)$r['lastTry']) > time() - 1500) continue;   // at most every 25 minutes
    try { $out[$rid] = ab_sync_room((string)$rid); } catch (Throwable $e) { error_log('dneth absync ' . $rid . ': ' . $e->getMessage()); $out[$rid] = ['ok' => false, 'err' => 'error']; }
  }
  return $out;
}
/* public feed for Airbnb to import ("Import calendar" on Airbnb): dates taken by other guests and long-term tenants. No names, no prices. */
function ab_ical_export(string $token): void {
  if (!preg_match('/^[a-f0-9]{32}$/', $token)) { http_response_code(404); exit; }
  $roomId = null; foreach (ab_cfg()['rooms'] as $rid => $r) if (!empty($r['token']) && hash_equals((string)$r['token'], $token)) { $roomId = (string)$rid; break; }
  if ($roomId === null) { http_response_code(404); exit; }
  $L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dneth Apartment//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']; $t = ab_today(); $stamp = gmdate('Ymd\THis\Z');
  $room = get_doc('rooms', $roomId) ?? [];
  if (!empty($room['blocked'])) array_push($L, 'BEGIN:VEVENT', 'UID:dneth-off-' . $roomId . '@dnethmanagement.com', 'DTSTAMP:' . $stamp, 'DTSTART;VALUE=DATE:' . str_replace('-', '', $t), 'DTEND;VALUE=DATE:' . str_replace('-', '', ab_add_days($t, 365)), 'SUMMARY:Not available', 'END:VEVENT');
  foreach (ab_room_stays($roomId) as $s) {
    if (!empty($s['icalUid'])) continue;                              // Airbnb already knows its own bookings
    $sp = ab_span($s); if (!$sp || $sp[1] <= $t) continue;
    $to = $sp[1] === '9999-12-31' ? ab_add_days(max($t, $sp[0]), 365) : $sp[1]; $sp[0] = max($sp[0], ab_add_days($t, -1));
    array_push($L, 'BEGIN:VEVENT', 'UID:dneth-' . preg_replace('/[^A-Za-z0-9_-]/', '', $s['id']) . '@dnethmanagement.com', 'DTSTAMP:' . $stamp,
      'DTSTART;VALUE=DATE:' . str_replace('-', '', $sp[0]), 'DTEND;VALUE=DATE:' . str_replace('-', '', $to), 'SUMMARY:Not available', 'END:VEVENT');
  }
  $L[] = 'END:VCALENDAR';
  header('Content-Type: text/calendar; charset=utf-8'); header('Cache-Control: no-store'); header('X-Content-Type-Options: nosniff');
  echo implode("\r\n", $L) . "\r\n"; exit;
}
