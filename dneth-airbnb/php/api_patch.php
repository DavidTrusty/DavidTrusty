<?php
// DRAFT, not deployed. Where each piece goes in the live api.php (28af).
// This file is a reference for the merge; it is not meant to run on its own.
declare(strict_types=1);

// 1) Top of api.php, right after `$a = $_GET['a'] ?? '';`:
//    cron runs:  /usr/local/bin/php /home/dy70oyhys334/public_html/api.php absync   (every 30 minutes)
if (PHP_SAPI === 'cli' && ($argv[1] ?? '') === 'absync') {
  require_once __DIR__ . '/common.php';
  require_once __DIR__ . '/airbnb.php';     // or the pasted functions
  $r = ab_sync_all();
  echo date('c') . ' absync ' . count($r) . " rooms\n";
  exit(0);
}

// 2) Before `$me = require_user();` (public, token-protected export for Airbnb to import):
if (($a ?? '') === 'abical') { ab_ical_export((string)($_GET['k'] ?? '')); }

// 3) New cases inside `switch ($a)`, after case 'bulk':
function ab_cases(string $a, array $me, bool $post): void {
  switch ($a) {
    case 'abbook':                          // add or edit one Airbnb booking (one transaction, idempotent by reqId)
      if (!$post) fail('method', 405);
      out(ab_book($me, body()));
    case 'abcancel':
      if (!$post) fail('method', 405);
      out(ab_cancel($me, (string)(body()['id'] ?? '')));
    case 'absync':                          // "Sync now" button in Manage Airbnb Rooms
      if (!$post) fail('method', 405);
      $rid = (string)(body()['roomId'] ?? '');
      out($rid === '' ? ['ok' => true, 'rooms' => ab_sync_all()] : ab_sync_room($rid));
    case 'abroom':                          // save a room's Airbnb settings (admin); creates the export token once
      if (!$post) fail('method', 405);
      if ($me['role'] !== 'admin') fail('forbidden', 403);
      $b = body(); $room = get_doc('rooms', (string)($b['roomId'] ?? '')); if (!$room) fail('not_found', 404);
      $ab = $room['ab'] ?? [];
      $ab['on'] = !empty($b['on']); $ab['open'] = !empty($b['open']);
      $ab['listing'] = substr(trim((string)($b['listing'] ?? '')), 0, 300);
      $ab['ical'] = substr(trim((string)($b['ical'] ?? '')), 0, 500);
      if (empty($ab['token'])) $ab['token'] = bin2hex(random_bytes(16));
      $room['ab'] = $ab; put_doc('rooms', (string)$b['roomId'], $room); audit($me, 'abroom', 'rooms', (string)$b['roomId']);
      out(['ok' => true, 'ab' => $ab]);
  }
}
