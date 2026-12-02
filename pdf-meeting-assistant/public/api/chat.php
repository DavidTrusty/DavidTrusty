<?php
declare(strict_types=1);

/**
 * POST /api/chat.php — "សួរ AI": one turn of a conversation, streamed.
 * The question is typed text and/or ONE image of a handwritten question. Depending on the scope
 * the request also carries the marked passage(s) or a few passages retrieved on the device from the
 * open document — never the document itself, and nothing from it for general questions.
 * Authentication, CSRF, rate limit, spending guard, accounting and streaming are shared with ask.php.
 */
define('MAS_CHAT', true);
require __DIR__ . '/ask.php';
