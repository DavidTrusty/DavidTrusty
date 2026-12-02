<?php
/** GET -> which engines this server offers. Called when the user presses Start. No secrets. */
require __DIR__ . '/_lib.php';
[$cfg] = kl_begin('GET');
$u = kl_guard_limit($cfg);
kl_json([
    'v' => KL_VERSION,
    'simulated' => kl_simulated($cfg),
    'stt' => $cfg['stt'],
    'tts' => $cfg['tts'],
    'translate' => count($cfg['llm']) ? 'server' : 'demo',
    'azure' => ['region' => $cfg['azure']['region'], 'voiceFemale' => $cfg['azure']['voice_female'], 'voiceMale' => $cfg['azure']['voice_male']],
    'spellNumbers' => (bool) $cfg['spell_numbers'],
    'usage' => $u,
]);
