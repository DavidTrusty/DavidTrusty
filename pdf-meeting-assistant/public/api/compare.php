<?php
declare(strict_types=1);

/**
 * POST /api/compare.php — streams ONE Khmer comparison of two marked passages
 * (A and B). Both passages travel in a single request and produce a single
 * Claude request. Only the two passages, their short surrounding context and
 * (for scanned pages) the two cropped regions are sent — never the document.
 * Validation, limits, accounting and streaming are shared with ask.php.
 */
define('MAS_COMPARE', true);
require __DIR__ . '/ask.php';
