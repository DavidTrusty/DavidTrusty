<?php
// Shared Airbnb logic. Every write runs inside one transaction so the calendar,
// tenant record, room availability and money records always change together.
declare(strict_types=1);

const AB_ROOMS_TABLE   = 'rooms';    // ASSUMPTION: confirm against production schema
const AB_TENANTS_TABLE = 'tenants';  // ASSUMPTION
const AB_ROOM_NUMBER_COL = 'room_number'; // ASSUMPTION

final class AirbnbError extends RuntimeException {}

function ab_valid_date(string $d): bool {
    $p = DateTime::createFromFormat('!Y-m-d', $d);
    return $p !== false && $p->format('Y-m-d') === $d;
}

/** Returns a human message if the dates clash with another booking or a long-term tenant. */
function ab_conflict(PDO $db, int $roomId, string $in, string $out, ?int $ignoreId = null): ?string {
    // Same-day turnover allowed: overlap only if new.in < old.out AND old.in < new.out.
    $q = $db->prepare("SELECT id, guest_name, check_in, check_out, status FROM airbnb_reservations
        WHERE room_id = ? AND status <> 'cancelled' AND check_in < ? AND ? < check_out
        AND (? IS NULL OR id <> ?) LIMIT 1 FOR UPDATE");
    $q->execute([$roomId, $out, $in, $ignoreId, $ignoreId]);
    if ($r = $q->fetch(PDO::FETCH_ASSOC)) {
        $who = $r['guest_name'] ?: ($r['status'] === 'blocked' ? 'a blocked period' : 'an Airbnb booking');
        return "This room is already booked by $who from {$r['check_in']} to {$r['check_out']}.";
    }
    // ASSUMPTION: long-term tenants have room_id, move_in_date, move_out_date (NULL = still living there).
    $t = AB_TENANTS_TABLE;
    $q = $db->prepare("SELECT name FROM `$t` WHERE room_id = ? AND tenant_type = 'long_term'
        AND move_in_date < ? AND (move_out_date IS NULL OR move_out_date > ?) LIMIT 1");
    $q->execute([$roomId, $out, $in]);
    if ($name = $q->fetchColumn()) return "This room has a long-term tenant ($name) on these dates.";
    return null;
}

/** Finds the tenant record for this guest, or creates it, tagged as Airbnb. Prevents duplicates. */
function ab_tenant_for(PDO $db, string $guestName, int $roomId): int {
    $t = AB_TENANTS_TABLE;
    $name = preg_replace('/\s+/u', ' ', trim($guestName));
    $q = $db->prepare("SELECT id FROM `$t` WHERE tenant_type = 'airbnb' AND LOWER(name) = LOWER(?) LIMIT 1");
    $q->execute([$name]);
    if ($id = $q->fetchColumn()) return (int)$id;
    // ASSUMPTION about columns; Airbnb tenants never get recurring invoices (see README).
    $db->prepare("INSERT INTO `$t` (name, room_id, tenant_type) VALUES (?, ?, 'airbnb')")->execute([$name, $roomId]);
    return (int)$db->lastInsertId();
}

function ab_check_input(array $in): array {
    $roomId = (int)($in['room_id'] ?? 0);
    $guest  = trim((string)($in['guest_name'] ?? ''));
    $total  = $in['total_amount'] ?? '';
    $ci = (string)($in['check_in'] ?? ''); $co = (string)($in['check_out'] ?? '');
    if ($roomId <= 0) throw new AirbnbError('Please choose a room.');
    if ($guest === '' || mb_strlen($guest) > 190) throw new AirbnbError("Please type the guest's name.");
    if (!is_numeric($total) || (float)$total <= 0 || (float)$total > 1000000) throw new AirbnbError('Please enter the total price for the stay.');
    if (!ab_valid_date($ci) || !ab_valid_date($co)) throw new AirbnbError('Please choose check-in and check-out dates.');
    if ($co <= $ci) throw new AirbnbError('Check-out must be after check-in.');
    return [$roomId, $guest, number_format((float)$total, 2, '.', ''), $ci, $co];
}

function ab_room_open(PDO $db, int $roomId): void {
    $q = $db->prepare('SELECT is_airbnb, is_enabled FROM airbnb_rooms WHERE room_id = ? FOR UPDATE');
    $q->execute([$roomId]);
    $r = $q->fetch(PDO::FETCH_ASSOC);
    if (!$r || !$r['is_airbnb'] || !$r['is_enabled']) throw new AirbnbError('This room is not open for Airbnb bookings.');
}

/** Add Listing: one call saves reservation + tenant + availability. Safe to retry with the same request id. */
function ab_create_reservation(PDO $db, array $input, string $requestId): array {
    [$roomId, $guest, $total, $ci, $co] = ab_check_input($input);
    $db->beginTransaction();
    try {
        $q = $db->prepare('SELECT id FROM airbnb_reservations WHERE client_request_id = ?');
        $q->execute([$requestId]);
        if ($existing = $q->fetchColumn()) { $db->commit(); return ['id' => (int)$existing, 'repeat' => true]; }
        ab_room_open($db, $roomId);                     // row lock serialises bookings for this room
        if ($msg = ab_conflict($db, $roomId, $ci, $co)) throw new AirbnbError($msg);
        $tenantId = ab_tenant_for($db, $guest, $roomId);
        $db->prepare("INSERT INTO airbnb_reservations (room_id, tenant_id, guest_name, check_in, check_out, total_amount, status, source, client_request_id)
            VALUES (?, ?, ?, ?, ?, ?, 'confirmed', 'manual', ?)")->execute([$roomId, $tenantId, $guest, $ci, $co, $total, $requestId]);
        $id = (int)$db->lastInsertId();
        $db->commit();
        return ['id' => $id, 'repeat' => false];
    } catch (Throwable $e) { $db->rollBack(); throw $e; }
}

/** Edit, or complete an imported booking by adding the guest name and price. */
function ab_update_reservation(PDO $db, int $id, array $input): void {
    $db->beginTransaction();
    try {
        $q = $db->prepare('SELECT * FROM airbnb_reservations WHERE id = ? FOR UPDATE');
        $q->execute([$id]);
        $r = $q->fetch(PDO::FETCH_ASSOC);
        if (!$r || $r['status'] === 'cancelled') throw new AirbnbError('This reservation cannot be changed.');
        if ($r['source'] === 'ical') { $input['check_in'] = $r['check_in']; $input['check_out'] = $r['check_out']; } // dates owned by Airbnb feed
        [$roomId, $guest, $total, $ci, $co] = ab_check_input($input);
        ab_room_open($db, $roomId);
        if ($msg = ab_conflict($db, $roomId, $ci, $co, $id)) throw new AirbnbError($msg);
        $tenantId = ab_tenant_for($db, $guest, $roomId);
        $db->prepare("UPDATE airbnb_reservations SET room_id=?, tenant_id=?, guest_name=?, check_in=?, check_out=?, total_amount=?, status='confirmed' WHERE id=?")
           ->execute([$roomId, $tenantId, $guest, $ci, $co, $total, $id]);
        $db->commit();
    } catch (Throwable $e) { $db->rollBack(); throw $e; }
}

/** Cancel keeps the row (history) and frees the dates. Ledger entries are kept. */
function ab_cancel_reservation(PDO $db, int $id): void {
    $q = $db->prepare("UPDATE airbnb_reservations SET status='cancelled' WHERE id=? AND source='manual' AND status<>'cancelled'");
    $q->execute([$id]);
    if ($q->rowCount() !== 1) throw new AirbnbError('This reservation could not be cancelled.');
}

function ab_record_money(PDO $db, array $in, string $requestId): void {
    $kind = (string)($in['kind'] ?? '');
    if (!in_array($kind, ['payment', 'fee', 'expense', 'refund'], true)) throw new AirbnbError('Choose a type.');
    $amount = $in['amount'] ?? '';
    if (!is_numeric($amount) || (float)$amount <= 0) throw new AirbnbError('Enter an amount.');
    $date = (string)($in['entry_date'] ?? '');
    if (!ab_valid_date($date)) throw new AirbnbError('Choose a date.');
    $resId = isset($in['reservation_id']) && $in['reservation_id'] !== '' ? (int)$in['reservation_id'] : null;
    $roomId = (int)($in['room_id'] ?? 0);
    if ($resId) {
        $q = $db->prepare("SELECT room_id FROM airbnb_reservations WHERE id=? AND status='confirmed'");
        $q->execute([$resId]);
        $roomId = (int)$q->fetchColumn();
        if (!$roomId) throw new AirbnbError('Reservation not found.');
    } elseif ($kind !== 'expense') throw new AirbnbError('Choose the reservation.');
    $db->prepare('INSERT IGNORE INTO airbnb_ledger (reservation_id, room_id, kind, amount, entry_date, note, client_request_id) VALUES (?,?,?,?,?,?,?)')
       ->execute([$resId, $roomId, $kind, number_format((float)$amount, 2, '.', ''), $date, mb_substr(trim((string)($in['note'] ?? '')), 0, 255), $requestId]);
}
