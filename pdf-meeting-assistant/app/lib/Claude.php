<?php
declare(strict_types=1);

require_once __DIR__ . '/Prompt.php';

use Anthropic\Client;

/**
 * Builds the Claude client and request parameters. Shared by api/ask.php and
 * the CLI benchmark so both use exactly the same model settings.
 */
final class Claude
{
    public static function client(): Client
    {
        $cfg = app_config();
        $args = [
            'apiKey' => app_api_key(),
            'requestOptions' => [
                'timeout' => (float) $cfg['api_timeout_seconds'],
                'maxRetries' => (int) $cfg['api_max_retries'],
            ],
            'openTelemetry' => false,
        ];
        if (getenv('APP_ENV') === 'test' && getenv('APP_TEST_ANTHROPIC_BASE_URL')) {
            $args['baseUrl'] = (string) getenv('APP_TEST_ANTHROPIC_BASE_URL');
        }
        return new Client(...$args);
    }

    /**
     * @param array $req validated request (see ask.php)
     * @param array<int,array{data:string,mediaType:string,role:string}> $images
     */
    public static function params(array $req, array $images): array
    {
        $cfg = app_config();
        $detail = ($req['mode'] ?? 'brief') === 'detail';
        $compare = !empty($req['compare']);
        if (!empty($req['chat'])) {
            // "សួរ AI" conversation turn: earlier turns as real messages, the new question last
            $messages = [];
            foreach ($req['chat']['history'] as $h) {
                $n = count($messages);
                if ($n && $messages[$n - 1]['role'] === $h['role']) {
                    $messages[$n - 1]['content'] .= "\n\n" . $h['text'];
                } elseif ($n || $h['role'] === 'user') {
                    $messages[] = ['role' => $h['role'], 'content' => $h['text']];
                }
            }
            if ($messages && $messages[count($messages) - 1]['role'] === 'user') {
                array_pop($messages);                 // an unanswered earlier question: the new turn replaces it
            }
            $messages[] = ['role' => 'user', 'content' => Prompt::chatContent($req, $images)];
            $p = [
                'model' => (string) $cfg['model'],
                'maxTokens' => 7000,
                'system' => [['type' => 'text', 'text' => Prompt::chatSystem(), 'cacheControl' => ['type' => 'ephemeral']]],
                'messages' => $messages,
                'thinking' => ['type' => 'adaptive'],
                'outputConfig' => ['effort' => (string) $cfg['effort_brief']],
            ];
            if (!empty($cfg['use_fallbacks'])) {
                $p['fallbacks'] = 'default';
                $p['betas'] = ['server-side-fallback-2026-07-01'];
            }
            return $p;
        }
        $params = [
            'model' => (string) $cfg['model'],
            // Thinking tokens count towards max_tokens; keep headroom.
            'maxTokens' => $compare ? ($detail ? 12000 : 7000) : ($detail ? 8000 : 4000),
            'system' => [
                ['type' => 'text', 'text' => $compare ? Prompt::compareSystem() : Prompt::system(), 'cacheControl' => ['type' => 'ephemeral']],
            ],
            'messages' => [
                ['role' => 'user', 'content' => $compare ? Prompt::compareContent($req, $images) : Prompt::userContent($req, $images)],
            ],
            'thinking' => ['type' => 'adaptive'],
            'outputConfig' => ['effort' => (string) ($detail ? $cfg['effort_detail'] : $cfg['effort_brief'])],
        ];
        if (!empty($cfg['use_fallbacks'])) {
            // Server-side refusal fallback (beta): Anthropic retries a declined
            // request on a recommended fallback model.
            $params['fallbacks'] = 'default';
            $params['betas'] = ['server-side-fallback-2026-07-01'];
        }
        return $params;
    }
}
