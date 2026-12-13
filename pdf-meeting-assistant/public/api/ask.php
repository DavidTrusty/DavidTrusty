<?php
declare(strict_types=1);

/**
 * POST /api/ask.php — streams a Khmer summary/explanation of a marked passage.
 * Request: JSON (selected text, small context, cropped image(s)). The PDF itself
 * never reaches this server. Response: text/event-stream (SSE).
 */

require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/lib/Claude.php';
require_once APP_DIR . '/vendor/autoload.php';

use Anthropic\Core\Exceptions\APIConnectionException;
use Anthropic\Core\Exceptions\APIStatusException;
use Anthropic\Core\Exceptions\APITimeoutException;
use Anthropic\Core\Exceptions\AuthenticationException;
use Anthropic\Core\Exceptions\BadRequestException;
use Anthropic\Core\Exceptions\InternalServerException;
use Anthropic\Core\Exceptions\NotFoundException;
use Anthropic\Core\Exceptions\OverloadedException;
use Anthropic\Core\Exceptions\PaymentRequiredException;
use Anthropic\Core\Exceptions\PermissionDeniedException;
use Anthropic\Core\Exceptions\RateLimitException;

api_boot();
$req = require_post_json_csrf();
Auth::requireAuth();

$cfg = app_config();
$apiKey = app_api_key();
if ($apiKey === '') {
    json_out(['error' => 'api_not_configured'], 503);
}

// ------------------------------------------------------------------ validate
function str_field(array $a, string $k, int $max): string
{
    $v = $a[$k] ?? '';
    if (!is_string($v)) {
        json_out(['error' => 'bad_field', 'field' => $k], 400);
    }
    if (mb_strlen($v) > $max) {
        json_out(['error' => 'field_too_long', 'field' => $k], 413);
    }
    return $v;
}

/** @return array<int,array{data:string,mediaType:string,role:string}> */
function read_images(array $in, int $max, string $defaultRole = 'selection'): array
{
    $images = [];
    $imgIn = is_array($in['images'] ?? null) ? array_slice($in['images'], 0, $max) : [];
    foreach ($imgIn as $img) {
        if (!is_array($img) || !is_string($img['data'] ?? null)) {
            json_out(['error' => 'bad_image'], 400);
        }
        $b64 = $img['data'];
        if (strlen($b64) > 2_800_000 || !preg_match('/^[A-Za-z0-9+\/]+={0,2}$/', $b64)) {
            json_out(['error' => 'bad_image'], 413);
        }
        $bin = base64_decode($b64, true);
        if ($bin === false) {
            json_out(['error' => 'bad_image'], 400);
        }
        if (str_starts_with($bin, "\xFF\xD8\xFF")) {
            $mt = 'image/jpeg';
        } elseif (str_starts_with($bin, "\x89PNG\r\n\x1A\n")) {
            $mt = 'image/png';
        } else {
            json_out(['error' => 'bad_image_type'], 415);
        }
        $info = @getimagesizefromstring($bin);
        if (!$info || $info[0] < 8 || $info[1] < 8 || $info[0] > 2600 || $info[1] > 2600) {
            json_out(['error' => 'bad_image_size'], 400);
        }
        $images[] = ['data' => $b64, 'mediaType' => $mt, 'role' => $defaultRole === 'selection' ? (string) ($img['role'] ?? 'selection') : $defaultRole];
    }
    return $images;
}

/** One marked passage: text, page, short context. */
function read_passage(array $in): array
{
    $p = [];
    $p['gesture'] = in_array($in['gesture'] ?? '', ['circle', 'underline', 'vertical', 'area'], true) ? $in['gesture'] : 'area';
    $p['page'] = max(1, min(100000, (int) ($in['page'] ?? 1)));
    $p['selectedText'] = str_field($in, 'selectedText', 8000);
    $p['textReliable'] = (bool) ($in['textReliable'] ?? false);
    $ctxIn = is_array($in['context'] ?? null) ? $in['context'] : [];
    $p['context'] = [
        'heading' => str_field($ctxIn, 'heading', 600),
        'before' => str_field($ctxIn, 'before', 3500),
        'after' => str_field($ctxIn, 'after', 3000),
        'docStart' => str_field($ctxIn, 'docStart', 1200),
    ];
    return $p;
}

$isCompare = defined('MAS_COMPARE');
$clean = [];
$clean['requestId'] = str_field($req, 'requestId', 64);
if (!preg_match('/^[A-Za-z0-9\-]{6,64}$/', $clean['requestId'])) {
    json_out(['error' => 'bad_field', 'field' => 'requestId'], 400);
}
$clean['mode'] = in_array($req['mode'] ?? '', ['brief', 'detail'], true) ? $req['mode'] : 'brief';
$clean['docTitle'] = str_field($req, 'docTitle', 300);
$clean['previousAnswer'] = str_field($req, 'previousAnswer', 4000);

$isChat = defined('MAS_CHAT');
if ($isChat) {
    // "សួរ AI": a typed and/or handwritten question, the earlier turns, and (only for the selected-passage
    // and current-document scopes) the passages the device chose. General questions carry no document content.
    $scope = in_array($req['scope'] ?? '', ['general', 'selection', 'document'], true) ? $req['scope'] : 'general';
    $chat = ['scope' => $scope];
    $chat['question'] = str_field($req, 'question', 4000);
    // v4.0 Chandy AI Anywhere adds translate, detail, legal, improve and terms (one-tap actions on selected text)
    $chat['action'] = in_array($req['action'] ?? '', ['summarise', 'explain', 'compare', 'examples', 'meeting', 'translate', 'detail', 'legal', 'improve', 'terms'], true) ? $req['action'] : '';
    // v4.0: 'external' = text the user highlighted in ANOTHER app and sent with "Ask Chandy AI". The first selCount
    // passages are that text; any further passages come from his own library ("search my library", chosen by him).
    $chat['origin'] = ($req['origin'] ?? '') === 'external' ? 'external' : 'app';
    $chat['selCount'] = $chat['origin'] === 'external' ? max(0, min(12, (int) ($req['selCount'] ?? 0))) : 0;
    $hist = [];
    $budget = 16000;
    foreach (array_reverse(array_slice(is_array($req['history'] ?? null) ? $req['history'] : [], -12)) as $h) {
        if (!is_array($h) || !in_array($h['role'] ?? '', ['user', 'assistant'], true) || !is_string($h['text'] ?? null)) {
            json_out(['error' => 'bad_field', 'field' => 'history'], 400);
        }
        $t = mb_substr($h['text'], 0, 6000);
        if (trim($t) === '') {
            continue;
        }
        if (mb_strlen($t) > $budget) {
            break;
        }
        $budget -= mb_strlen($t);
        array_unshift($hist, ['role' => $h['role'], 'text' => $t]);
    }
    $chat['history'] = $hist;
    $pass = [];
    if ($scope !== 'general') {
        $seen = [];
        foreach (array_slice(is_array($req['passages'] ?? null) ? $req['passages'] : [], 0, 12) as $p) {
            $id = (int) ($p['id'] ?? 0);
            if (!is_array($p) || $id < 1 || $id > 99 || isset($seen[$id]) || !is_string($p['text'] ?? null) || !is_string($p['label'] ?? '')) {
                json_out(['error' => 'bad_field', 'field' => 'passages'], 400);
            }
            if (mb_strlen($p['text']) > 3000 || mb_strlen($p['label'] ?? '') > 240) {
                json_out(['error' => 'field_too_long', 'field' => 'passages'], 413);
            }
            $seen[$id] = true;
            $pass[] = ['id' => $id, 'label' => (string) ($p['label'] ?? ''), 'text' => $p['text']];
        }
        $chat['outline'] = $scope === 'document' ? str_field($req, 'outline', 3000) : '';
    } else {
        $clean['docTitle'] = '';                      // a general question never carries the document's name
        $chat['outline'] = '';
    }
    $chat['passages'] = $pass;
    $images = [];
    foreach (read_images($req, 2) as $img) {
        if (!in_array($img['role'], ['handwriting', 'selection'], true) || ($img['role'] === 'selection' && $scope !== 'selection')) {
            json_out(['error' => 'bad_image'], 400);
        }
        $images[] = $img;
    }
    $chat['handwriting'] = count(array_filter($images, static fn ($i) => $i['role'] === 'handwriting')) > 0;
    if (count(array_filter($images, static fn ($i) => $i['role'] === 'handwriting')) > 1) {
        json_out(['error' => 'bad_image'], 400);
    }
    if (trim($chat['question']) === '' && !$chat['handwriting'] && $chat['action'] === '') {
        json_out(['error' => 'empty_selection'], 400);
    }
    $clean['chat'] = $chat;
    $clean['page'] = 1;
    $clean['pageCount'] = 1;
    $clean['selectedText'] = $scope . '|' . $chat['action'] . '|' . $chat['question'] . '|' . count($hist) . '|' . count($pass);
} elseif ($isCompare) {
    // Two passages, one request. Each side: text and/or ONE cropped region image.
    $sides = [];
    $images = [];
    foreach (['a', 'b'] as $k) {
        $in = is_array($req[$k] ?? null) ? $req[$k] : null;
        if ($in === null) {
            json_out(['error' => 'bad_field', 'field' => $k], 400);
        }
        $side = read_passage($in);
        $side['docTitle'] = str_field($in, 'docTitle', 300);
        $side['section'] = str_field($in, 'section', 300);
        $imgs = read_images($in, 1, strtoupper($k));
        $side['hasImage'] = count($imgs) > 0;
        if (trim($side['selectedText']) === '' && !$side['hasImage']) {
            json_out(['error' => 'empty_selection', 'field' => $k], 400);
        }
        $sides[$k] = $side;
        array_push($images, ...$imgs);
    }
    $clean['compare'] = $sides;
    $clean['page'] = $sides['a']['page'];
    $clean['pageCount'] = max($sides['a']['page'], $sides['b']['page'], min(100000, (int) ($req['pageCount'] ?? 1)));
    $clean['selectedText'] = $sides['a']['selectedText'] . "\n|B|\n" . $sides['b']['selectedText'] . '|' . $sides['b']['page'];
} else {
    $clean += read_passage($req);
    $clean['pageCount'] = max($clean['page'], min(100000, (int) ($req['pageCount'] ?? 1)));
    $images = read_images($req, 2);
    if (trim($clean['selectedText']) === '' && count($images) === 0) {
        json_out(['error' => 'empty_selection'], 400);
    }
}

// ------------------------------------------------------- duplicate protection
// The same question on the same passage of the same document within 15 s is a double tap; the same words in a
// DIFFERENT document are a different request (the document's name is part of the fingerprint).
$fp = hash('sha256', ($isChat ? 'chat|' : '') . ($isCompare ? 'compare|' : '') . $clean['mode'] . '|' . ($clean['docTitle'] ?? '') . '|' . $clean['page'] . '|' . $clean['selectedText'] . '|' . implode('|', array_map(static fn ($i) => md5($i['data']), $images)));
$recent = array_filter($_SESSION['recent'] ?? [], static fn ($t) => $t > time() - 15);
if (isset($recent[$fp])) {
    json_out(['error' => 'duplicate'], 409);
}
$recent[$fp] = time();
$_SESSION['recent'] = $recent;

// ------------------------------------------------- rate limit + budget guard
$lim = Limits::checkAndCount();
if (!$lim['ok']) {
    json_out($lim, 429);
}

// Release the session lock so the reader stays responsive during streaming.
session_write_close();

// ----------------------------------------------------------------- stream
@set_time_limit(180);
ignore_user_abort(false);
@ini_set('zlib.output_compression', '0');
@ini_set('output_buffering', '0');
if (function_exists('apache_setenv')) {
    @apache_setenv('no-gzip', '1');
}
while (ob_get_level() > 0) {
    @ob_end_flush();
}
ob_implicit_flush(true);

header('Content-Type: text/event-stream; charset=utf-8');
header('Cache-Control: no-store, no-transform');
header('X-Accel-Buffering: no');

function sse(string $event, array $data): void
{
    echo 'event: ' . $event . "\n" . 'data: ' . json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n";
    @flush();
}

// Padding defeats proxy buffers that wait for a few KB before forwarding.
echo ':' . str_repeat(' ', 2048) . "\n\n";
sse('meta', ['requestId' => $clean['requestId']]);

$t0 = microtime(true);
$state = [
    'model' => (string) $cfg['model'], 'in' => 0, 'out' => 0, 'cache_r' => 0, 'cache_w' => 0,
    'ttft' => null, 'stop' => null, 'status' => 'started', 'err' => null, 'chars' => 0, 'recorded' => false,
];

// Always account for spend, even if the tablet disconnects mid-answer.
$logMode = $isChat ? 'chat_' . $clean['chat']['scope'] . ($clean['chat']['handwriting'] ? '_hw' : '') : ($isCompare ? 'compare_' : '') . $clean['mode'];
register_shutdown_function(static function () use (&$state, $t0, $logMode, $images) {
    if ($state['recorded']) {
        return;
    }
    $state['recorded'] = true;
    if ($state['out'] === 0 && $state['chars'] > 0) {
        $state['out'] = (int) ceil($state['chars'] / 2); // rough estimate for aborted streams
    }
    $usd = Limits::costUsd($state['model'], $state['in'], $state['out'], $state['cache_w'], $state['cache_r']);
    Limits::recordCost($usd);
    Limits::logMeta([
        'mode' => $logMode, 'status' => connection_aborted() ? 'client_aborted' : $state['status'],
        'model' => $state['model'], 'ms' => (int) ((microtime(true) - $t0) * 1000),
        'ttft_ms' => $state['ttft'], 'in' => $state['in'], 'out' => $state['out'],
        'cache_r' => $state['cache_r'], 'cache_w' => $state['cache_w'], 'usd' => round($usd, 5),
        'err' => $state['err'], 'img' => count($images), 'chars' => $state['chars'], 'stop' => $state['stop'],
    ]);
});

try {
    $client = Claude::client();
    $params = Claude::params($clean, $images);
    $stream = $client->beta->messages->createStream(...$params);

    foreach ($stream as $event) {
        switch ($event->type) {
            case 'message_start':
                $state['model'] = (string) $event->message->model;
                $u = $event->message->usage;
                $state['in'] = (int) ($u->inputTokens ?? 0);
                $state['cache_r'] = (int) ($u->cacheReadInputTokens ?? 0);
                $state['cache_w'] = (int) ($u->cacheCreationInputTokens ?? 0);
                break;
            case 'content_block_start':
                if (($event->contentBlock->type ?? '') === 'fallback') {
                    sse('notice', ['kind' => 'fallback']);
                }
                break;
            case 'content_block_delta':
                if (($event->delta->type ?? '') === 'text_delta') {
                    $text = (string) $event->delta->text;
                    if ($state['ttft'] === null) {
                        $state['ttft'] = (int) ((microtime(true) - $t0) * 1000);
                    }
                    $state['chars'] += mb_strlen($text);
                    sse('delta', ['text' => $text]);
                    if (connection_aborted()) {
                        $state['status'] = 'client_aborted';
                        exit;
                    }
                }
                break;
            case 'message_delta':
                $state['stop'] = $event->delta->stopReason ?? null;
                $state['out'] = (int) ($event->usage->outputTokens ?? $state['out']);
                if (isset($event->usage->inputTokens) && $event->usage->inputTokens) {
                    $state['in'] = (int) $event->usage->inputTokens;
                }
                break;
        }
    }

    $ms = (int) ((microtime(true) - $t0) * 1000);
    if ($state['stop'] === 'refusal') {
        $state['status'] = 'refusal';
        sse('error', ['code' => 'refusal']);
    } else {
        $state['status'] = 'ok';
        $usd = Limits::costUsd($state['model'], $state['in'], $state['out'], $state['cache_w'], $state['cache_r']);
        sse('done', [
            'stopReason' => $state['stop'],
            'ms' => $ms,
            'ttftMs' => $state['ttft'],
            'model' => $state['model'],
            'usage' => ['in' => $state['in'], 'out' => $state['out'], 'cacheRead' => $state['cache_r'], 'cacheWrite' => $state['cache_w']],
            'costUsd' => round($usd, 5),
        ]);
    }
} catch (AuthenticationException|PermissionDeniedException $e) {
    $state['status'] = 'error';
    $state['err'] = 'api_auth';
    sse('error', ['code' => 'api_auth']);
} catch (PaymentRequiredException $e) {
    $state['status'] = 'error';
    $state['err'] = 'api_billing';
    sse('error', ['code' => 'api_billing']);
} catch (NotFoundException $e) {
    $state['status'] = 'error';
    $state['err'] = 'api_model';
    sse('error', ['code' => 'api_model']);
} catch (RateLimitException $e) {
    $state['status'] = 'error';
    $state['err'] = 'api_rate';
    sse('error', ['code' => 'api_rate']);
} catch (OverloadedException|InternalServerException $e) {
    $state['status'] = 'error';
    $state['err'] = 'api_overloaded';
    sse('error', ['code' => 'api_overloaded']);
} catch (BadRequestException $e) {
    $state['status'] = 'error';
    $state['err'] = 'api_bad_request';
    // Log only the API's error type, never the request content.
    error_log('meeting-assistant: bad_request ' . ($e->type?->value ?? ''));
    sse('error', ['code' => 'api_bad_request']);
} catch (APIStatusException $e) {
    $state['status'] = 'error';
    $state['err'] = 'api_status';
    error_log('meeting-assistant: api_status ' . ($e->type?->value ?? ''));
    sse('error', ['code' => 'api_error']);
} catch (APITimeoutException $e) {
    $state['status'] = 'error';
    $state['err'] = 'api_timeout';
    sse('error', ['code' => 'api_timeout']);
} catch (APIConnectionException $e) {
    $state['status'] = 'error';
    $state['err'] = 'api_network';
    sse('error', ['code' => 'api_network']);
} catch (\Throwable $e) {
    $state['status'] = 'error';
    $state['err'] = 'internal';
    error_log('meeting-assistant: internal ' . get_class($e));
    sse('error', ['code' => 'internal']);
}
