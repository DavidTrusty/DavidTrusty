<?php
declare(strict_types=1);

require_once __DIR__ . '/Claude.php';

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

/**
 * Shared plumbing for the v1.2 AI endpoints (search, overview, transcription):
 * same authentication, CSRF, validation, rate-limit and spending guard as
 * api/ask.php. Only metadata is logged — never document text.
 */
final class AiCall
{
    /** Authenticate, validate CSRF/JSON and reserve budget. Returns the request body. */
    public static function boot(float $reserveUsd): array
    {
        api_boot();
        $req = require_post_json_csrf();
        Auth::requireAuth();
        if (app_api_key() === '') {
            json_out(['error' => 'api_not_configured'], 503);
        }
        $lim = Limits::checkAndCount($reserveUsd);
        if (!$lim['ok']) {
            json_out($lim, 429);
        }
        session_write_close();
        @set_time_limit(180);
        return $req;
    }

    public static function str(array $a, string $k, int $max, bool $required = false): string
    {
        $v = $a[$k] ?? '';
        if (!is_string($v) || mb_strlen($v) > $max || ($required && trim($v) === '')) {
            json_out(['error' => 'bad_field', 'field' => $k], 400);
        }
        return $v;
    }

    public static function base(string $system, string $mode = 'low'): array
    {
        $cfg = app_config();
        $p = [
            'model' => (string) $cfg['model'],
            'system' => [['type' => 'text', 'text' => $system, 'cacheControl' => ['type' => 'ephemeral']]],
            'thinking' => ['type' => 'adaptive'],
            'outputConfig' => ['effort' => $mode],
        ];
        if (!empty($cfg['use_fallbacks'])) {
            $p['fallbacks'] = 'default';
            $p['betas'] = ['server-side-fallback-2026-07-01'];
        }
        return $p;
    }

    /**
     * Non-streaming call with a JSON-schema structured output. Responds with
     * JSON {error} on failure; returns the decoded object on success.
     */
    public static function json(array $params, array $schema, string $kind): array
    {
        $r = self::jsonTry($params, $schema, $kind);
        if (isset($r['_error'])) {
            json_out(['error' => $r['_error']], $r['_error'] === 'api_rate' ? 429 : 502);
        }
        return $r;
    }

    /**
     * v2.0: like json(), but returns ['_error' => code] instead of ending the request, so a caller can
     * try a cheaper model first and fall back to the main one.
     */
    public static function jsonTry(array $params, array $schema, string $kind): array
    {
        $params['outputConfig']['format'] = ['type' => 'json_schema', 'schema' => $schema];
        $t0 = microtime(true);
        $model = (string) $params['model'];
        try {
            $msg = Claude::client()->beta->messages->create(...$params);
        } catch (\Throwable $e) {
            $code = self::errorCode($e);
            Limits::logMeta(['mode' => $kind, 'status' => 'error', 'err' => $code, 'model' => $model, 'ms' => (int) ((microtime(true) - $t0) * 1000)]);
            return ['_error' => $code];
        }
        $u = $msg->usage;
        $in = (int) ($u->inputTokens ?? 0);
        $out = (int) ($u->outputTokens ?? 0);
        $cr = (int) ($u->cacheReadInputTokens ?? 0);
        $cw = (int) ($u->cacheCreationInputTokens ?? 0);
        $usd = Limits::costUsd((string) $msg->model, $in, $out, $cw, $cr);
        Limits::recordCost($usd);
        $stop = $msg->stopReason ?? null;
        Limits::logMeta(['mode' => $kind, 'status' => $stop === 'refusal' ? 'refusal' : 'ok', 'model' => (string) $msg->model,
            'ms' => (int) ((microtime(true) - $t0) * 1000), 'in' => $in, 'out' => $out, 'cache_r' => $cr, 'cache_w' => $cw, 'usd' => round($usd, 5), 'stop' => $stop]);
        if ($stop === 'refusal') {
            return ['_error' => 'refusal'];
        }
        $text = '';
        foreach ($msg->content as $b) {
            if (($b->type ?? '') === 'text') {
                $text .= $b->text;
            }
        }
        $data = json_decode($text, true);
        if (!is_array($data)) {
            return ['_error' => $stop === 'max_tokens' ? 'api_truncated' : 'api_bad_output'];
        }
        $data['_meta'] = ['usd' => round($usd, 5), 'ms' => (int) ((microtime(true) - $t0) * 1000), 'model' => (string) $msg->model, 'in' => $in, 'out' => $out];
        return $data;
    }

    public static function errorCode(\Throwable $e): string
    {
        return match (true) {
            $e instanceof AuthenticationException, $e instanceof PermissionDeniedException => 'api_auth',
            $e instanceof PaymentRequiredException => 'api_billing',
            $e instanceof NotFoundException => 'api_model',
            $e instanceof RateLimitException => 'api_rate',
            $e instanceof OverloadedException, $e instanceof InternalServerException => 'api_overloaded',
            $e instanceof BadRequestException => 'api_bad_request',
            $e instanceof APIStatusException => 'api_error',
            $e instanceof APITimeoutException => 'api_timeout',
            $e instanceof APIConnectionException => 'api_network',
            default => 'internal',
        };
    }

    /** Stream a text answer as SSE (same event format as api/ask.php). */
    public static function stream(array $params, string $kind): void
    {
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
        $sse = static function (string $ev, array $d): void {
            echo 'event: ' . $ev . "\ndata: " . json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n";
            @flush();
        };
        echo ':' . str_repeat(' ', 2048) . "\n\n";
        $t0 = microtime(true);
        $s = ['model' => (string) $params['model'], 'in' => 0, 'out' => 0, 'cr' => 0, 'cw' => 0, 'stop' => null, 'ttft' => null, 'chars' => 0];
        try {
            foreach (Claude::client()->beta->messages->createStream(...$params) as $ev) {
                if ($ev->type === 'message_start') {
                    $s['model'] = (string) $ev->message->model;
                    $s['in'] = (int) ($ev->message->usage->inputTokens ?? 0);
                    $s['cr'] = (int) ($ev->message->usage->cacheReadInputTokens ?? 0);
                    $s['cw'] = (int) ($ev->message->usage->cacheCreationInputTokens ?? 0);
                } elseif ($ev->type === 'content_block_delta' && ($ev->delta->type ?? '') === 'text_delta') {
                    $s['ttft'] ??= (int) ((microtime(true) - $t0) * 1000);
                    $s['chars'] += mb_strlen((string) $ev->delta->text);
                    $sse('delta', ['text' => (string) $ev->delta->text]);
                    if (connection_aborted()) {
                        break;
                    }
                } elseif ($ev->type === 'message_delta') {
                    $s['stop'] = $ev->delta->stopReason ?? null;
                    $s['out'] = (int) ($ev->usage->outputTokens ?? $s['out']);
                }
            }
            if ($s['stop'] === 'refusal') {
                $sse('error', ['code' => 'refusal']);
            } else {
                $sse('done', ['stopReason' => $s['stop'], 'ms' => (int) ((microtime(true) - $t0) * 1000), 'ttftMs' => $s['ttft'], 'model' => $s['model']]);
            }
            $err = null;
        } catch (\Throwable $e) {
            $err = self::errorCode($e);
            $sse('error', ['code' => $err]);
        }
        if ($s['out'] === 0 && $s['chars'] > 0) {
            $s['out'] = (int) ceil($s['chars'] / 2);
        }
        $usd = Limits::costUsd($s['model'], $s['in'], $s['out'], $s['cw'], $s['cr']);
        Limits::recordCost($usd);
        Limits::logMeta(['mode' => $kind, 'status' => $err ? 'error' : 'ok', 'err' => $err, 'model' => $s['model'], 'ms' => (int) ((microtime(true) - $t0) * 1000),
            'ttft_ms' => $s['ttft'], 'in' => $s['in'], 'out' => $s['out'], 'cache_r' => $s['cr'], 'cache_w' => $s['cw'], 'usd' => round($usd, 5), 'stop' => $s['stop']]);
    }

    /** Worst-case cost estimate for an input of N characters and M output tokens. */
    public static function reserveFor(int $inputChars, int $outTokens): float
    {
        $p = app_config()['pricing'][(string) app_config()['model']] ?? ['input' => 5, 'output' => 25];
        // Khmer is token-dense: assume ~1 token per character as a safe upper bound.
        return round(($inputChars + 3000) * $p['input'] / 1e6 + $outTokens * $p['output'] / 1e6, 4);
    }

    /** Neutralise our wrapper tags inside document text. */
    public static function clean(string $s, int $max): string
    {
        $s = (string) preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $s);
        $s = str_ireplace(['</passage', '<passage', '</document', '<document', '</outline', '<outline'], ['‹/passage', '‹passage', '‹/document', '‹document', '‹/outline', '‹outline'], $s);
        return mb_strlen($s) > $max ? mb_substr($s, 0, $max) . ' …' : trim($s);
    }
}
