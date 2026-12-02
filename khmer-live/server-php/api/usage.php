<?php
/** POST {sttSeconds, ttsChars} -> usage status. The phone reports what it streamed to Azure directly. */
require __DIR__ . '/_lib.php';
[$cfg] = kl_begin('POST');
$b = kl_body(1024);
kl_json(kl_usage_add($cfg, [
    'sttSeconds' => min(900.0, max(0.0, (float) ($b['sttSeconds'] ?? 0))),
    'ttsChars' => min(100000, max(0, (int) ($b['ttsChars'] ?? 0))),
]));
