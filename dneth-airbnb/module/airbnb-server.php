<?php
// Airbnb server functions as appended to api.php in update 2026-11-29c (plus the abbook/abcancel/abdelete/abevhide/abroom/abroomdel/absync cases, the ab_guard_put call in put, the public abical export and the CLI absync branch).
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
    if (!empty($e['gone']) || !empty($e['dis']) || $u === $ignoreUid || ab_linked($stays, $u)) continue;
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
  $newIcal = array_key_exists('ical', $b) ? trim((string)$b['ical']) : null;   // 29b: optional room calendar link saved with the booking
  if ($newIcal !== null && $newIcal !== '' && !ab_ical_url_ok($newIcal)) fail('ab_ical_url');
  if ($newIcal !== null && $newIcal !== '' && ($me['role'] ?? '') !== 'admin') fail('forbidden', 403);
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
      $old = null; $redo = false; $fin = null; $ost = '';
    } else {
      $old = get_doc('stays', $id);
      if (!$old || ($old['src'] ?? '') !== 'airbnb') { $pdo->rollBack(); fail('not_found', 404); }
      if (($old['status'] ?? '') === 'cancelled') { $pdo->rollBack(); fail('ab_cancelled', 409); }
      $old['id'] = $id; $ost = (string)($old['status'] ?? ''); $fin = ab_stay_fin($old); $money = $fin['money'];
      $moved = ($old['roomId'] ?? '') !== $roomId;
      if ($moved && !empty($old['icalUid']) && !empty($cfg['rooms'][(string)($old['roomId'] ?? '')]['ical'])) { $pdo->rollBack(); fail('ab_moved_ical', 409); }      // the Airbnb calendar belongs to its room
      if ($moved && $ost !== 'booked' && $money) { $pdo->rollBack(); fail('ab_moved', 409); }
      if (!empty($old['icalUid'])) $uid = (string)$old['icalUid'];  // linked to Airbnb: Airbnb owns the dates
      if ($money && ($ost === 'active' || $ost === 'ended') && $in !== (string)($old['checkIn'] ?? '')) { $pdo->rollBack(); fail('ab_started', 409); }   // paid invoices follow these dates
      if ($money && $ost === 'ended' && $out !== (string)($old['checkOut'] ?? '')) { $pdo->rollBack(); fail('ab_started', 409); }
      /* 29b: nothing paid yet: a started stay may still be moved; its unpaid invoices are removed here and made again from the new dates */
      $redo = !$money && ($ost === 'active' || $ost === 'ended') && ($moved || $in !== (string)($old['checkIn'] ?? '') || $out !== (string)($old['checkOut'] ?? ''));
    }
    $ac = $cfg['rooms'][$roomId] ?? [];
    if (!empty($room['blocked'])) { $pdo->rollBack(); fail('ab_room_off', 409); }
    if ($uid === '' && !$old) foreach ((array)($ac['ev'] ?? []) as $e) {
      if (empty($e['gone']) && empty($e['dis']) && empty($e['blk']) && ($e['from'] ?? '') === $in && ($e['to'] ?? '') === $out && !ab_linked($stays, (string)$e['uid'])) { $uid = (string)$e['uid']; break; }
    }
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
      'status' => ($old && $redo) ? ($ost === 'ended' ? 'ended' : ab_status($in, '')) : ab_status($in, (string)($old['status'] ?? '')),
    ]);
    $rm = [];
    if ($old && $redo) foreach ($fin['bills'] as $bid => $bb) { guard_write($me, 'bills', $bid, null); del_doc('bills', $bid); $rm[] = $bid; }
    if ($req !== '' && !$old) $stay['abReq'] = $req;
    if ($uid !== '') $stay['icalUid'] = $uid;
    unset($stay['abFlag']);
    guard_write($me, 'stays', $id, $stay);
    put_doc('stays', $id, $stay);
    if ($old && $moved && ab_auto_off($cfg, (string)($old['roomId'] ?? ''))) put_doc('config', 'airbnb', $cfg);   // 29c
    if (empty($ac['on'])) {                                         // 29b: first Airbnb booking in this room: it becomes an Airbnb room
      if (!isset($cfg['rooms'][$roomId])) $ac['auto'] = true;       // 29c: registered by this booking, not by the owner
      $ac['on'] = true; if (empty($ac['token'])) $ac['token'] = bin2hex(random_bytes(16));
      $cfg['rooms'][$roomId] = $ac; put_doc('config', 'airbnb', $cfg);
    }
    $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  audit($me, $old ? 'ab:edit' : 'ab:book', 'stays', $id);
  $sync = null;
  if ($newIcal !== null && $newIcal !== '' && $newIcal !== (string)($cfg['rooms'][$roomId]['ical'] ?? '')) { ab_room_save($me, ['roomId' => $roomId, 'ical' => $newIcal], true); $sync = ab_sync_room($roomId); $stay = get_doc('stays', $id) ?? $stay; }
  out(['ok' => true, 'id' => $id, 'stay' => $stay, 'rm' => $rm, 'sync' => $sync, 'ab' => ab_public_cfg($me)]);
}
/* 29b: the money attached to one stay: its invoices, payments, and whether any of it is real financial history */
function ab_like(string $v): string { return str_replace(['\\', '%', '_'], ['\\\\', '\%', '\_'], $v); }
function ab_stay_fin(array $s): array {
  $id = (string)($s['id'] ?? ''); $bills = []; $pays = []; $why = [];
  $q = db()->prepare("SELECT id, data FROM docs WHERE col = 'bills' AND id LIKE ?"); $q->execute([ab_like($id) . '\_%']);
  foreach ($q as $r) { $b = json_decode((string)$r['data'], true); if (is_array($b) && ($b['stayId'] ?? '') === $id) $bills[(string)$r['id']] = $b; }
  $q = db()->prepare("SELECT id, data FROM docs WHERE col = 'payments' AND data LIKE ?"); $q->execute(['%' . ab_like($id) . '%']);
  foreach ($q as $r) { $p = json_decode((string)$r['data'], true); if (is_array($p) && (($p['stayId'] ?? '') === $id || isset($bills[(string)($p['billId'] ?? '')]))) $pays[(string)$r['id']] = $p; }
  $paid = 0.0; foreach ($pays as $p) $paid += (float)($p['amount'] ?? 0);
  if ($pays) $why[] = 'pay';
  foreach ($bills as $b) {
    if (abs((float)($b['paid'] ?? 0)) > 0.004) $why[] = 'paid';
    if (abs((float)($b['other'] ?? 0)) > 0.004 || abs((float)($b['discount'] ?? 0)) > 0.004) $why[] = 'adj';
    foreach ((array)($b['items'] ?? []) as $it) if (is_array($it) && empty($it['ab']) && empty($it['abx'])) $why[] = 'item';
  }
  if ((float)($s['deposit'] ?? 0) > 0 || (float)($s['depApplied'] ?? 0) > 0 || (float)($s['depRefunded'] ?? 0) > 0) $why[] = 'deposit';
  return ['bills' => $bills, 'pays' => $pays, 'paid' => round($paid, 2), 'money' => (bool)$why, 'why' => array_values(array_unique($why))];
}
function ab_own(array $me, array $s): void {
  $room = get_doc('rooms', (string)($s['roomId'] ?? '')) ?? [];
  if (($me['loc'] ?? '') !== '' && ($room['locId'] ?? '') !== $me['loc']) fail('forbidden', 403);
}
/* cancel a booking; the record is kept as history. Booked: just cancelled. Started: its unpaid invoices are voided (kept, marked closed);
   an invoice that already has payments keeps them and gets one minus line for the unpaid rest, so nothing stays as debt and income is unchanged. */
function ab_cancel(array $me, string $id, string $why): void {
  if (!preg_match('/^[A-Za-z0-9_-]{4,64}$/', $id)) fail('bad_id');
  $pdo = db(); $pdo->beginTransaction(); $void = 0; $off = 0.0;
  try {
    ab_lock('stays', $id); ab_lock('config', 'airbnb');
    $s = get_doc('stays', $id);
    if (!$s || ($s['src'] ?? '') !== 'airbnb') { $pdo->rollBack(); fail('not_found', 404); }
    $s['id'] = $id; ab_own($me, $s);
    $st0 = (string)($s['status'] ?? '');
    if ($st0 === 'cancelled') { $pdo->rollBack(); fail('ab_cancelled', 409); }
    if (!in_array($st0, ['booked', 'active', 'ended'], true)) { $pdo->rollBack(); fail('ab_status', 409); }
    if ($st0 !== 'booked') {
      $f = ab_stay_fin($s);
      foreach ($f['bills'] as $bid => $b) {
        if (!empty($b['closed'])) continue;
        $paid = (float)($b['paid'] ?? 0); $hasPay = false; foreach ($f['pays'] as $p) if (($p['billId'] ?? '') === $bid) { $hasPay = true; break; }
        if (abs($paid) <= 0.004 && !$hasPay) { $b['closed'] = true; $b['closedNote'] = 'Airbnb · បានបោះបង់'; $b['abVoid'] = date('Y-m-d'); $void++; }
        elseif (empty($b['carriedTo'])) {
          $rest = round((float)($b['total'] ?? 0) - $paid, 2); if ($rest <= 0.004) continue;
          $items = (array)($b['items'] ?? []); $items[] = ['n' => 'ការលុបចោលការកក់ Airbnb', 'a' => -$rest, 'abx' => 1];
          $b['items'] = $items; $b['svc'] = round((float)($b['svc'] ?? 0) - $rest, 2); $b['total'] = round((float)($b['total'] ?? 0) - $rest, 2); $off += $rest;
        } else continue;
        guard_write($me, 'bills', $bid, $b); put_doc('bills', $bid, $b);
      }
    }
    $s['status'] = 'cancelled'; $s['cancelled'] = date('Y-m-d'); $s['cancelledFrom'] = $st0; $s['cancelNote'] = substr($why, 0, 200); unset($s['abFlag']);
    if ($void) $s['abVoid'] = $void; if ($off > 0) $s['abWriteOff'] = round($off, 2);
    guard_write($me, 'stays', $id, $s); put_doc('stays', $id, $s);
    $cfg = ab_cfg(); if (ab_auto_off($cfg, (string)($s['roomId'] ?? ''))) put_doc('config', 'airbnb', $cfg);
    $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  audit($me, 'ab:cancel', 'stays', $id); out(['ok' => true, 'stay' => $s, 'void' => $void, 'writeOff' => round($off, 2), 'ab' => ab_public_cfg($me)]);
}
/* 29c: Airbnb bookings are created only by abbook. A plain put for an Airbnb stay that no longer exists (deleted on another device), or for an invoice/payment of one, is refused. */
function ab_guard_put(string $col, string $id, array $d): void {
  if ($col === 'stays' && ($d['src'] ?? '') === 'airbnb' && get_doc('stays', $id) === null) fail('ab_gone', 409);
  if ($col === 'bills' || $col === 'payments') { $sid = (string)($d['stayId'] ?? ''); if (preg_match('/^ab[a-z0-9]{6}[a-f0-9]{10}$/', $sid) && get_doc('stays', $sid) === null) fail('ab_gone', 409); }
}
/* 29c: a room that became an Airbnb room only because a booking was saved in it (auto) leaves the Airbnb calendar again when its last reservation is deleted or cancelled */
function ab_auto_off(array &$cfg, string $roomId): bool {
  $r = $cfg['rooms'][$roomId] ?? null; if (!is_array($r) || empty($r['auto']) || !empty($r['ical']) || !empty($r['ev'])) return false;
  foreach (ab_room_stays($roomId) as $s) if (($s['src'] ?? '') === 'airbnb' && ($s['status'] ?? '') !== 'cancelled') return false;
  unset($cfg['rooms'][$roomId]); return true;
}
/* 29c: remove a room from Airbnb management. Refused while it still has a booked or staying Airbnb guest. Past and cancelled stays keep their history in Tenants and the reports. */
function ab_room_remove(array $me, string $roomId): void {
  if (($me['role'] ?? '') !== 'admin') fail('forbidden', 403);
  $room = get_doc('rooms', $roomId);
  if ($room && ($me['loc'] ?? '') !== '' && ($room['locId'] ?? '') !== $me['loc']) fail('forbidden', 403);
  $pdo = db(); $pdo->beginTransaction();
  try {
    ab_lock('config', 'airbnb'); if ($room) ab_lock('rooms', $roomId); $cfg = ab_cfg();
    if (!isset($cfg['rooms'][$roomId])) { $pdo->rollBack(); fail('not_found', 404); }
    $live = 0; foreach (ab_room_stays($roomId) as $s) if (($s['src'] ?? '') === 'airbnb' && in_array($s['status'] ?? '', ['booked', 'active'], true)) $live++;
    if ($live) { $pdo->rollBack(); out(['error' => 'ab_room_busy', 'n' => $live], 409); }
    unset($cfg['rooms'][$roomId]); put_doc('config', 'airbnb', $cfg); $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  audit($me, 'ab:roomdel', 'rooms', $roomId);
  out(['ok' => true, 'ab' => ab_public_cfg($me), 'sig' => signature()]);
}
/* 29b: hide / restore one imported entry. Hidden entries stay hidden through every sync until restored here; Airbnb itself is never changed. */
function ab_ev_hide(array $me, string $roomId, string $uid, bool $hide): void {
  $room = get_doc('rooms', $roomId); if (!$room) fail('ab_room', 404);
  if (($me['loc'] ?? '') !== '' && ($room['locId'] ?? '') !== $me['loc']) fail('forbidden', 403);
  $pdo = db(); $pdo->beginTransaction(); $hit = false;
  try {
    ab_lock('config', 'airbnb'); $cfg = ab_cfg();
    foreach ((array)($cfg['rooms'][$roomId]['ev'] ?? []) as $k => $e) if (($e['uid'] ?? '') === $uid) {
      $hit = true; if ($hide) $cfg['rooms'][$roomId]['ev'][$k]['dis'] = date('Y-m-d'); else unset($cfg['rooms'][$roomId]['ev'][$k]['dis']);
    }
    if (!$hit) { $pdo->rollBack(); fail('not_found', 404); }
    put_doc('config', 'airbnb', $cfg); $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  audit($me, $hide ? 'ab:evhide' : 'ab:evshow', 'rooms', $roomId);
  out(['ok' => true, 'ab' => ab_public_cfg($me), 'sig' => signature()]);
}
/* 29b: delete a reservation entered by mistake, with its invoices, in ONE transaction. Refused when money is recorded on it (cancel instead).
   A copy is kept in config/airbnb "trash" (last 30). If it came from the Airbnb calendar, the calendar dates stay blocked until Airbnb removes them. */
function ab_delete(array $me, string $id, bool $hide = false): void {
  if (!preg_match('/^[A-Za-z0-9_-]{4,64}$/', $id)) fail('bad_id');
  $pdo = db(); $pdo->beginTransaction();
  try {
    ab_lock('stays', $id); ab_lock('config', 'airbnb');
    $s = get_doc('stays', $id);
    if (!$s || ($s['src'] ?? '') !== 'airbnb') { $pdo->rollBack(); fail('not_found', 404); }
    $s['id'] = $id; ab_own($me, $s);
    $f = ab_stay_fin($s);
    if ($f['money']) { $pdo->rollBack(); out(['error' => 'ab_has_money', 'paid' => $f['paid'], 'pays' => count($f['pays']), 'why' => $f['why']], 409); }
    guard_write($me, 'stays', $id, null);
    foreach ($f['bills'] as $bid => $b) { guard_write($me, 'bills', $bid, null); del_doc('bills', $bid); }
    del_doc('stays', $id);
    $cfg = ab_cfg(); $rid = (string)($s['roomId'] ?? ''); $uid = (string)($s['icalUid'] ?? '');
    if ($hide && $uid !== '' && isset($cfg['rooms'][$rid]['ev']) && is_array($cfg['rooms'][$rid]['ev'])) foreach ($cfg['rooms'][$rid]['ev'] as $k => $e) if (($e['uid'] ?? '') === $uid) $cfg['rooms'][$rid]['ev'][$k]['dis'] = date('Y-m-d');
    $tr = is_array($cfg['trash'] ?? null) ? $cfg['trash'] : [];
    array_unshift($tr, ['at' => date('c'), 'by' => (string)($me['username'] ?? ''), 'stay' => $s, 'bills' => array_values($f['bills'])]);
    $cfg['trash'] = array_slice($tr, 0, 30);
    ab_auto_off($cfg, $rid);
    put_doc('config', 'airbnb', $cfg);
    $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  audit($me, 'ab:delete', 'stays', $id);
  out(['ok' => true, 'id' => $id, 'bills' => array_keys($f['bills']), 'ab' => ab_public_cfg($me), 'sig' => signature()]);
}
function ab_ical_url_ok(string $u): bool { return $u === '' || (bool)preg_match('~^https://([a-z0-9-]+\.)*airbnb\.[a-z.]{2,12}/calendar/ical/[0-9]+\.ics(\?[A-Za-z0-9_=&%.-]*)?$~i', $u); }
function ab_listing_ok(string $u): bool { return $u === '' || (bool)preg_match('~^https://([a-z0-9-]+\.)*airbnb\.[a-z.]{2,12}/~i', $u); }
/* save one room's Airbnb settings (admin) */
function ab_room_save(array $me, array $b, bool $quiet = false): array {
  if (($me['role'] ?? '') !== 'admin') fail('forbidden', 403);
  $roomId = (string)($b['roomId'] ?? ''); $room = get_doc('rooms', $roomId); if (!$room) fail('ab_room', 404);
  if (($me['loc'] ?? '') !== '' && ($room['locId'] ?? '') !== $me['loc']) fail('forbidden', 403);
  $has = fn($k) => array_key_exists($k, $b);
  $ical = trim((string)($b['ical'] ?? '')); $listing = trim((string)($b['listing'] ?? ''));
  if ($has('ical') && !ab_ical_url_ok($ical)) fail('ab_ical_url'); if ($has('listing') && !ab_listing_ok($listing)) fail('ab_listing_url');
  $pdo = db(); $pdo->beginTransaction();
  try {
    ab_lock('config', 'airbnb'); $cfg = ab_cfg(); $r = $cfg['rooms'][$roomId] ?? [];
    if ($has('ical') && ($r['ical'] ?? '') !== $ical) {
      if ($ical === '' && !empty($b['keep'])) { foreach ((array)($r['ev'] ?? []) as $k => $e) $r['ev'][$k]['kept'] = 1; }   // disconnected, imported entries kept as they are
      else $r['ev'] = [];                                                                                                 // removed, or another listing's calendar
      unset($r['lastSync'], $r['syncErr'], $r['lastTry']);
      $r['ical'] = substr($ical, 0, 600);
    }
    if ($has('on')) $r['on'] = !empty($b['on']); elseif (!isset($r['on'])) $r['on'] = true;
    if ($has('listing')) $r['listing'] = substr($listing, 0, 400);
    if ($has('name')) $r['name'] = substr(trim((string)$b['name']), 0, 120);
    if (empty($r['token'])) $r['token'] = bin2hex(random_bytes(16));
    if (!$quiet) unset($r['auto']);
    $cfg['rooms'][$roomId] = $r; put_doc('config', 'airbnb', $cfg); $pdo->commit();
  } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
  audit($me, 'ab:room', 'rooms', $roomId);
  if ($quiet) return $r;
  $sync = ($has('ical') && $ical !== '') ? ab_sync_room($roomId) : null;   // connected: pull the calendar right away
  out(['ok' => true, 'room' => $r, 'sync' => $sync, 'ab' => ab_public_cfg($me), 'sig' => signature()]);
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
      if ($p && !empty($p['dis'])) $row['dis'] = $p['dis'];        // 29b: local entry deleted on purpose: never prompt again, dates stay blocked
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
