<?php
/**
 * ChandyDocument — configuration
 *
 * 1. Copy this file to  app/config.php
 * 2. Fill in ANTHROPIC API key and a SETUP KEY (any long random phrase).
 * 3. Make sure app/config.php is NOT inside the public web folder, and
 *    set its permissions to 600 (cPanel → File Manager → Permissions).
 *
 * This file is never sent to the browser.
 */
return [
    // ---------------------------------------------------------------
    // Anthropic Claude API
    // ---------------------------------------------------------------
    // Your secret key from https://platform.claude.com (Settings → API keys).
    // Alternatively leave '' and set the ANTHROPIC_API_KEY environment variable.
    'anthropic_api_key' => '',

    // Model used for answers. Default: Claude Opus 5.5 (best Khmer quality).
    // Cheaper/faster alternatives you may switch to:
    //   'claude-sonnet-5-5'  (about half the cost of Opus 5.5)
    //   'claude-haiku-5-5'   (lowest cost, lower Khmer quality)
    'model' => 'claude-opus-5-5',

    // Effort controls thinking depth / speed. 'low' = fastest answers.
    'effort_brief'  => 'low',
    'effort_detail' => 'medium',

    // v2.0 schedule reading (meeting letters, agendas, schedules → calendar events).
    // 'schedule_model' reads every document ('' = use 'model' above). Optionally set
    // 'schedule_model_fast' (e.g. 'claude-haiku-5-5' or 'claude-sonnet-5-5'): it is tried first and the
    // main model is used automatically when the fast result is incomplete, uncertain or fails.
    // Leave it '' until its Khmer accuracy has been measured on your own documents (tests/schedule-eval.mjs).
    'schedule_model'      => '',
    'schedule_model_fast' => '',

    // v3.5 central library (docs/V3.5-CENTRAL-LIBRARY.md): one library on this server for every signed-in device.
    // Documents are encrypted in the browser with a key that only the account password opens; the server stores
    // ciphertext only in storage/sync/. Owner decision of 7 December 2026 (model A). false = the pre-v3.5 behaviour,
    // where 'sync_enabled' below decides.
    'central_library' => true,
    // pre-v3.5 switch, only read when 'central_library' => false
    'sync_enabled' => false,
    // space limit for ChandyDocument's sync data, so other sites on the hosting account are never starved
    'sync_quota_mb' => 15360,
    'schedule_effort'     => 'medium',
    // Only on a TEST copy while comparing models with tests/schedule-eval.mjs; keep false on the live site.
    'schedule_eval_allowed' => false,

    // Server-side refusal fallback (beta). If the main model declines a
    // request, Anthropic retries on a recommended fallback model.
    'use_fallbacks' => true,

    // Per-request timeout for the Anthropic call (seconds) and SDK retries
    // (retries only happen before any answer text is streamed).
    'api_timeout_seconds' => 60,
    'api_max_retries'     => 2,

    // Price table (USD per 1M tokens) used for the spending guard.
    // Check current prices at https://platform.claude.com/docs/en/about-claude/pricing
    'pricing' => [
        'claude-opus-5-5'   => ['input' => 4.00, 'output' => 20.00, 'cache_write' => 5.00, 'cache_read' => 0.20],
        'claude-sonnet-5-5' => ['input' => 2.00, 'output' => 10.00, 'cache_write' => 2.50, 'cache_read' => 0.10],
        'claude-haiku-5-5'  => ['input' => 0.10, 'output' => 0.50,  'cache_write' => 0.125, 'cache_read' => 0.01],
        'claude-opus-4-8'   => ['input' => 5.00, 'output' => 25.00, 'cache_write' => 6.25, 'cache_read' => 0.50],
        'claude-opus-5'     => ['input' => 5.00, 'output' => 25.00, 'cache_write' => 6.25, 'cache_read' => 0.50],
    ],

    // ---------------------------------------------------------------
    // Spending protection & rate limiting
    // ---------------------------------------------------------------
    'daily_budget_usd'      => 3.00,   // stop AI answers for the day after this
    'monthly_budget_usd'    => 40.00,  // stop AI answers for the month after this
    'max_requests_per_minute' => 12,
    'max_requests_per_day'    => 400,
    // v3.2 retention: monthly AI usage logs (time, model, tokens, cost — never document text) kept on the server
    'usage_log_months'        => 24,

    // ---------------------------------------------------------------
    // Security
    // ---------------------------------------------------------------
    // One-time key needed by setup.php to create the access password.
    // After the password is created, setup.php disables itself.
    'setup_key' => '',

    // Require HTTPS (strongly recommended; keep true in production).
    'force_https' => true,

    // Trust X-Forwarded-Proto / X-Forwarded-For headers (only if your host
    // puts a reverse proxy / CDN in front of PHP, e.g. Cloudflare).
    'trust_proxy_headers' => false,

    // Screen locks after this many minutes without interaction (tablet side).
    'lock_after_minutes' => 10,
    // Server session ends after this many idle minutes (requires password).
    'session_idle_minutes' => 30,
    // Session ends after this many hours regardless of activity.
    'session_max_hours' => 12,
    // v3.4.2 (owner decision): sign in once on each device and it stays signed in — no screen lock, no password
    // after the first sign-in; a new session starts by itself. Signing out, changing the password or "sign out
    // everywhere" still end it. Set to false to go back to the lock and session limits above.
    'stay_signed_in' => true,
    // v3.5.1: a remembered device that is not used for this many days must sign in again (renewed on every use).
    'remember_days' => 90,

    // v3.5 Claude connector (docs/V3.5-CLAUDE-CONNECTOR.md). The owner still has to switch it on in Settings → Claude,
    // and approve each Claude account with the password. Off by default until the feature is finished and tested.
    'claude_connector' => false, // unfinished (v3.5 in development): keep false until its tests pass
    // Only these addresses may receive sign-in codes (Claude's own). Do not add other addresses.
    'claude_redirect_uris' => ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'],
    // The website's public address, e.g. 'https://doc.example.com' (no trailing slash). Empty = taken from the request.
    'public_url' => '',
    // A locked document is wiped from the tablet after this many minutes.
    'wipe_locked_document_after_minutes' => 60,

    // Login brute-force protection.
    'login_max_attempts' => 5,
    'login_lockout_minutes' => 15,

    // Maximum PDF size accepted by the reader (MB). PDFs never leave the tablet.
    'max_pdf_mb' => 150,

    // Optional: Google Docs / Drive import (v1.3). Leave empty to hide the in-app
    // Drive picker (users can still download a Google Doc as .docx/PDF and open it).
    // Create an OAuth client (Web) + API key in Google Cloud Console, enable the
    // Google Picker API and Google Drive API, and add this site's https origin.
    'google_client_id' => '',
    'google_api_key'   => '',
    'google_app_id'    => '',   // Google Cloud project number

    // v2.7 meeting audio recording. OFF by default: the site then forbids microphone use altogether
    // (Permissions-Policy: microphone=()). Set to true only if the owner wants to record meetings; the sound is
    // kept encrypted on the device, never uploaded. On Apache also change the same header in public/.htaccess
    // to microphone=(self) — that line otherwise keeps the microphone blocked.
    'allow_recording' => false,

    // v3.4 Global Intelligence Centre (ព័ត៌មានប្រចាំថ្ងៃ). See docs/V3.4-NEWS-CENTRE.md.
    // news_enabled: the cron job reads the public news feeds (free) and stores the daily edition. Needs the cPanel cron
    //   line from the docs. With news_ai_enabled false the edition lists the original headlines and links only.
    // news_ai_enabled: PAID processing (Khmer summaries, executive overview, breaking-news checks, Ask AI). Leave
    //   false until the owner has approved the cost estimate (php app/bin/news-cron.php --estimate).
    'news_enabled'            => false,
    'news_ai_enabled'         => false,
    'news_timezone'           => 'Asia/Phnom_Penh',
    'news_collect_time'       => '05:00',   // collection starts (the owner can change it in the app, 03:00–09:59)
    'news_ready_by'           => '06:00',   // shown to the reader as the briefing time
    'news_retry_hours'        => 5,         // failed runs are retried (10, 20, 40, 60 min…) for this many hours
    'news_story_count'        => 15,        // main stories
    'news_extra_count'        => 12,        // further stories browsable by category (15 + 12 ≈ USD 30/month, see docs/V3.4-NEWS-COSTS.md)
    'news_window_hours'       => 30,        // only items published in the last N hours
    'news_daily_budget_usd'   => 1.50,      // news AI spending caps (also counted in the global budget above)
    'news_monthly_budget_usd' => 30.00,
    'news_model_select'       => 'claude-haiku-5-5',   // cheap: choose and categorise from headlines
    'news_model_summary'      => 'claude-sonnet-5-5',  // Khmer summaries ('claude-opus-5-5' = better, about 2× cost)
    'news_model_overview'     => '',                   // '' = same as the summary model
    'news_model_ask'          => 'claude-sonnet-5-5',  // Ask AI about a story
    'news_effort'             => 'low',
    'news_breaking_enabled'   => false,     // daytime breaking-news checks (feeds every 30 min; AI only for major news)
    'news_breaking_minutes'   => 30,
    'news_breaking_max_per_day' => 6,
    'news_breaking_from'      => 6,         // local hours during which breaking checks run
    'news_breaking_to'        => 22,
    'news_retention_days'     => 365,       // archive kept on the server
    'news_article_fetch'      => true,      // Ask AI may read the original free article (never paywalled outlets)
    // v3.4.1 photographs (free): 'feed' = only the picture a publisher attaches to the item in its own RSS feed;
    // 'feed+page' = also the preview picture (og:image) declared on the free article page — an owner decision, see
    // docs/V3.4.1-NEWS-IMAGES.md (image rights stay with the publishers; credits and links are always shown);
    // 'off' = labelled category illustrations / text cards only. Pictures are checked, re-encoded (GD) and cached
    // in storage/news/img for as long as the archive keeps the edition (capped at 200 MB).
    'news_images'             => 'feed',
    // 'news_sources' => [ [...], ... ],    // replace the default source list (see app/lib/NewsFeeds.php)
    // 'news_sources_off' => ['ft'],        // switch default sources off

    // Where runtime data (password hash, counters) is stored. Must be
    // writable by PHP and NOT inside the public web folder.
    'storage_dir' => dirname(__DIR__) . '/storage',
];
