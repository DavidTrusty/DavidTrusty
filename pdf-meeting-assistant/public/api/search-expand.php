<?php
declare(strict_types=1);
/**
 * POST /api/search-expand.php — AI query expansion for semantic search.
 * Sends ONLY the user's search query to Claude (no document content). Returns
 * Khmer keywords, synonyms and related legal terms; the actual search then
 * runs locally on the tablet.
 */
require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/vendor/autoload.php';
require_once APP_DIR . '/lib/AiCall.php';

$req = AiCall::boot(0.04);
$query = trim(AiCall::str($req, 'query', 300, true));

$system = <<<'TXT'
You help search long Cambodian government documents (laws, royal decrees, sub-decrees, prakas, letters, reports), usually in Khmer. You receive only a search query typed by a senior official; you never see the document.
Return search terms that will find the relevant passages with plain text matching:
- the key words of the query itself (without question words such as តើ, ដែរឬទេ, យ៉ាងដូចម្តេច, ណា, អ្វី),
- Khmer synonyms and the formal legal/administrative terms a document would use for the same idea (e.g. ទោស / ទណ្ឌកម្ម / ពិន័យ, កាលកំណត់ / រយៈពេល, រាយការណ៍ / របាយការណ៍),
- common spelling variants (្ត/្ដ, ឲ្យ/ឱ្យ, Khmer and Arabic digits),
- English equivalents only if the query is in English or mixes languages.
Prefer short terms (one to three words) that occur verbatim in official Khmer documents. At most 12 terms, most important first. Do not invent article numbers. intent_km: restate in one short Khmer sentence what is being looked for.
TXT;

$params = AiCall::base($system, 'low');
$params['maxTokens'] = 2000;
$params['messages'] = [['role' => 'user', 'content' => "Search query:\n" . AiCall::clean($query, 300)]];
$schema = [
    'type' => 'object',
    'additionalProperties' => false,
    'required' => ['terms', 'intent_km'],
    'properties' => [
        'terms' => ['type' => 'array', 'items' => ['type' => 'string']],
        'intent_km' => ['type' => 'string'],
    ],
];
$data = AiCall::json($params, $schema, 'search_expand');
$terms = [];
foreach (array_slice((array) ($data['terms'] ?? []), 0, 12) as $t) {
    if (is_string($t) && ($t = trim($t)) !== '' && mb_strlen($t) <= 60) {
        $terms[] = $t;
    }
}
json_out(['terms' => array_values(array_unique($terms)), 'intent' => mb_substr((string) ($data['intent_km'] ?? ''), 0, 200), 'meta' => $data['_meta']]);
