<?php
/** GET -> {ok}. The app measures the connection with this. */
require __DIR__ . '/_lib.php';
kl_json(['ok' => true, 't' => (int) (microtime(true) * 1000)]);
