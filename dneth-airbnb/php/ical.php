<?php
// Minimal RFC 5545 reader for Airbnb calendar feeds: VEVENT UID, DTSTART, DTEND, SUMMARY.
// Airbnb all-day events use DATE values; DTEND is the checkout day (exclusive).
declare(strict_types=1);

function ical_parse(string $text): array {
    $text = str_replace(["\r\n", "\r"], "\n", $text);
    $text = preg_replace("/\n[ \t]/", '', $text);           // unfold continuation lines
    $events = [];
    $cur = null;
    foreach (explode("\n", $text) as $line) {
        if ($line === 'BEGIN:VEVENT') { $cur = []; continue; }
        if ($line === 'END:VEVENT') { if ($cur) $events[] = $cur; $cur = null; continue; }
        if ($cur === null || !str_contains($line, ':')) continue;
        [$left, $value] = explode(':', $line, 2);
        $name = strtoupper(explode(';', $left)[0]);
        if (in_array($name, ['UID', 'DTSTART', 'DTEND', 'SUMMARY', 'STATUS'], true)) $cur[$name] = trim($value);
    }
    $out = [];
    foreach ($events as $e) {
        $start = ical_date($e['DTSTART'] ?? '');
        $end   = ical_date($e['DTEND'] ?? '');
        if (!$start || !$end || $end <= $start || empty($e['UID'])) continue;
        if (strtoupper($e['STATUS'] ?? '') === 'CANCELLED') continue;
        $summary = $e['SUMMARY'] ?? '';
        $out[] = [
            'uid'     => substr($e['UID'], 0, 255),
            'start'   => $start,
            'end'     => $end,
            // Airbnb labels guest bookings "Reserved" and host blocks "Airbnb (Not available)".
            'blocked' => stripos($summary, 'not available') !== false,
        ];
    }
    return $out;
}

function ical_date(string $v): ?string {
    if (!preg_match('/^(\d{4})(\d{2})(\d{2})/', $v, $m)) return null;
    return checkdate((int)$m[2], (int)$m[3], (int)$m[1]) ? "$m[1]-$m[2]-$m[3]" : null;
}

function ical_escape(string $s): string {
    return str_replace(["\\", ";", ",", "\n"], ["\\\\", "\;", "\\,", "\\n"], $s);
}
