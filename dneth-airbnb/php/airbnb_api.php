<?php
// JSON endpoint used by the Airbnb page. Returns success only after the transaction commits.
// INTEGRATION: replace the two require lines with the site's existing DB connection and
// login check (the same ones the Tenants page uses). Do not create a second login system.
declare(strict_types=1);
require __DIR__ . '/../includes/db.php';        // ASSUMPTION: provides $pdo (PDO, utf8mb4, ERRMODE_EXCEPTION)
require __DIR__ . '/../includes/auth_check.php'; // ASSUMPTION: exits with 401 when not logged in
require __DIR__ . '/airbnb_lib.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function reply(int $code, array $body): never { http_response_code($code); echo json_encode($body, JSON_UNESCAPED_UNICODE); exit; }

if ($_SERVER['REQUEST_METHOD'] !== 'POST') reply(405, ['ok' => false, 'error' => 'POST only']);
$in = json_decode(file_get_contents('php://input') ?: '', true);
if (!is_array($in)) reply(400, ['ok' => false, 'error' => 'Bad request']);
// CSRF: reuse the site's existing token check if it has one. ASSUMPTION: $_SESSION['csrf'].
if (isset($_SESSION['csrf']) && !hash_equals((string)$_SESSION['csrf'], (string)($in['csrf'] ?? ''))) reply(403, ['ok' => false, 'error' => 'Session expired. Your form is kept. Please log in again and press Save.']);

$requestId = (string)($in['request_id'] ?? '');
if (!preg_match('/^[0-9a-f-]{36}$/i', $requestId)) reply(400, ['ok' => false, 'error' => 'Missing request id']);

try {
    switch ($in['action'] ?? '') {
        case 'create': $r = ab_create_reservation($pdo, $in, $requestId); reply(200, ['ok' => true] + $r);
        case 'update': ab_update_reservation($pdo, (int)($in['id'] ?? 0), $in); reply(200, ['ok' => true]);
        case 'cancel': ab_cancel_reservation($pdo, (int)($in['id'] ?? 0)); reply(200, ['ok' => true]);
        case 'money':  ab_record_money($pdo, $in, $requestId); reply(200, ['ok' => true]);
        case 'cleaned':
            $pdo->prepare('UPDATE airbnb_reservations SET cleaned_at = NOW() WHERE id = ? AND cleaned_at IS NULL')->execute([(int)($in['id'] ?? 0)]);
            reply(200, ['ok' => true]);
        default: reply(400, ['ok' => false, 'error' => 'Unknown action']);
    }
} catch (AirbnbError $e) {
    reply(422, ['ok' => false, 'error' => $e->getMessage()]);
} catch (Throwable $e) {
    error_log('airbnb_api: ' . $e->getMessage());
    reply(500, ['ok' => false, 'error' => 'Could not save. Nothing was changed. Please try again.']);
}
