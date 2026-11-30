<?php
declare(strict_types=1);
/**
 * POST /api/selftest.php — "Test AI connection" (Settings). Sends one tiny fixed
 * Khmer question to the configured Claude model with the real API key and reports
 * the model that answered, the response time, token usage and cost. No document
 * content is involved. Counts against the rate and spending limits.
 */
require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/vendor/autoload.php';
require_once APP_DIR . '/lib/AiCall.php';

AiCall::boot(0.02);
$cfg = app_config();
$params = AiCall::base('You are a connection test for a Khmer document assistant. Answer in Khmer, in one short sentence.', 'low');
$params['maxTokens'] = 600;
$params['messages'] = [['role' => 'user', 'content' => 'សូមឆ្លើយជាភាសាខ្មែរមួយប្រយោគខ្លី៖ តើរាជធានីនៃព្រះរាជាណាចក្រកម្ពុជាមានឈ្មោះអ្វី?']];
$schema = [
    'type' => 'object', 'additionalProperties' => false, 'required' => ['answer_km'],
    'properties' => ['answer_km' => ['type' => 'string']],
];
$data = AiCall::json($params, $schema, 'selftest');
json_out([
    'ok' => true,
    'configuredModel' => (string) $cfg['model'],
    'model' => (string) ($data['_meta']['model'] ?? ''),
    'ms' => (int) ($data['_meta']['ms'] ?? 0),
    'usd' => (float) ($data['_meta']['usd'] ?? 0),
    'tokensIn' => (int) ($data['_meta']['in'] ?? 0),
    'tokensOut' => (int) ($data['_meta']['out'] ?? 0),
    'answer' => mb_substr((string) ($data['answer_km'] ?? ''), 0, 300),
    'usage' => Limits::summary(),
]);
