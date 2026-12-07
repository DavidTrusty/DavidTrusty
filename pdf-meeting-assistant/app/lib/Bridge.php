<?php
declare(strict_types=1);

/**
 * v3.5 Claude connector — device bridge (the "authorised browser-based" route to encrypted data).
 *
 * The server cannot read the library, calendar, tasks or drafts: they are end-to-end encrypted and only signed-in
 * devices hold the key. So a Claude request for them is put in a short queue here. A ChandyDocument device that is
 * open, signed in and has "Allow Claude on this device" switched on collects it, does the work locally (asking the
 * owner first when the change is big), and sends back only the answer. Requests and answers are deleted as soon as
 * Claude has read them, and after 10 minutes at the latest. Confidential and restricted documents are never put in
 * an answer (the device enforces this; see public/assets/js/claudebridge.js).
 */
final class Bridge
{
    private const FILE = 'claude_bridge.json';
    public const TTL = 600;           // a request (or its answer) is kept at most 10 minutes
    public const ONLINE = 45;         // a device counts as open if it asked within this many seconds
    public const MAX_RESULT = 300000; // bytes of JSON per answer

    public static function enqueue(string $op, array $args, string $grant): string
    {
        $id = 'r' . bin2hex(random_bytes(8));
        $now = time();
        Store::update(self::FILE, static function (array $d) use ($id, $op, $args, $grant, $now) {
            $d = self::prune($d, $now);
            $d['reqs'][$id] = ['op' => $op, 'args' => $args, 'g' => $grant, 'at' => $now, 'state' => 'queued'];
            $d['active_at'] = $now;
            return $d;
        });
        return $id;
    }

    /** Wait (up to $seconds) for the device's answer. Returns the request record, or null if it is gone. */
    public static function wait(string $id, int $seconds): ?array
    {
        $end = microtime(true) + $seconds;
        do {
            $r = Store::readShared(self::FILE)['reqs'][$id] ?? null;
            if (!is_array($r) || $r['state'] === 'done') {
                return is_array($r) ? $r : null;
            }
            usleep(400000);
            clearstatcache();
        } while (microtime(true) < $end);
        return Store::readShared(self::FILE)['reqs'][$id] ?? null;
    }

    /** Claude has read the answer: delete it. */
    public static function take(string $id): void
    {
        Store::update(self::FILE, static function (array $d) use ($id) {
            unset($d['reqs'][$id]);
            return $d;
        });
    }

    public static function get(string $id, string $grant): ?array
    {
        $r = Store::readShared(self::FILE)['reqs'][$id] ?? null;
        return is_array($r) && ($r['g'] ?? '') === $grant && $r['at'] > time() - self::TTL ? $r : null;
    }

    public static function devicesOnline(): array
    {
        $now = time();
        $out = [];
        foreach ((array) (Store::readShared(self::FILE)['devices'] ?? []) as $id => $dv) {
            if (($dv['seen'] ?? 0) >= $now - self::ONLINE) {
                $out[] = ['name' => (string) ($dv['name'] ?? ''), 'seen' => (int) $dv['seen']];
            }
        }
        return $out;
    }

    /** A device asks for work. It gets at most one request, which is then reserved for it. */
    public static function poll(string $dev, string $name, bool $busy = false): array
    {
        $now = time();
        $job = null;
        $d = Store::update(self::FILE, static function (array $d) use ($dev, $name, $now, $busy, &$job) {
            $d = self::prune($d, $now);
            $d['devices'][$dev] = ['name' => $name, 'seen' => $now];
            // a busy device (showing the owner a question) only says it is still there
            foreach ($busy ? [] : (array) ($d['reqs'] ?? []) as $id => $r) {
                if ($r['state'] === 'queued') {
                    $d['reqs'][$id]['state'] = 'claimed';
                    $d['reqs'][$id]['dev'] = $dev;
                    $d['reqs'][$id]['claimed_at'] = $now;
                    $job = ['id' => $id, 'op' => $r['op'], 'args' => $r['args']];
                    break;
                }
            }
            return $d;
        });
        $active = ($d['active_at'] ?? 0) > $now - 600;
        return ['job' => $job, 'ask_all' => ClaudeOAuth::askAll(), 'next_ms' => $job ? 300 : ($active ? 2500 : 20000)];
    }

    public static function answer(string $dev, string $id, array $result): bool
    {
        $ok = false;
        $json = json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json === false || strlen($json) > self::MAX_RESULT) {
            $result = ['error' => 'too_large'];
        }
        Store::update(self::FILE, static function (array $d) use ($dev, $id, $result, &$ok) {
            $r = $d['reqs'][$id] ?? null;
            if (is_array($r) && ($r['dev'] ?? '') === $dev && $r['state'] === 'claimed') {
                $d['reqs'][$id]['state'] = 'done';
                $d['reqs'][$id]['result'] = $result;
                unset($d['reqs'][$id]['args']);          // Claude's input is no longer needed
                $ok = true;
            }
            return $d;
        });
        return $ok;
    }

    /** Stop collecting on a device (switched off in Settings or signed out). */
    public static function leave(string $dev): void
    {
        Store::update(self::FILE, static function (array $d) use ($dev) {
            unset($d['devices'][$dev]);
            return $d;
        });
    }

    public static function clearAll(): void
    {
        Store::write(self::FILE, []);
    }

    private static function prune(array $d, int $now): array
    {
        $d['reqs'] = array_filter((array) ($d['reqs'] ?? []), static fn ($r) => ($r['at'] ?? 0) > $now - self::TTL);
        $d['devices'] = array_filter((array) ($d['devices'] ?? []), static fn ($v) => ($v['seen'] ?? 0) > $now - 86400);
        // a device that reserved a request but vanished (closed) gives it back after 2 minutes; a device waiting for
        // the owner's answer keeps polling (busy) and so keeps its claim
        foreach ($d['reqs'] as $id => $r) {
            if ($r['state'] === 'claimed' && ($d['devices'][$r['dev']]['seen'] ?? 0) < $now - 120) {
                $d['reqs'][$id]['state'] = 'queued';
                unset($d['reqs'][$id]['dev']);
            }
        }
        return $d;
    }
}
