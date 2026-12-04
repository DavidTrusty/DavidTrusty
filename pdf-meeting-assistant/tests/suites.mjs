// Test manifest for tests/run.mjs: every suite, the area(s) it covers, and which source files belong to which area.
// A suite is never dropped from the FULL run; targeted runs choose by area. See docs/TESTING-STRATEGY.md.
const WK = { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH_WEBKIT || '/tmp/claude-0/pwk/browsers' };
const wk = (device, extra = {}) => ({ ENGINE: 'webkit', ...(device ? { DEVICE: device } : {}), ...WK, ...extra });
const S = (name, file, areas, env = {}, opt = {}) => ({ name, cmd: ['node', 'tests/' + file], areas, env, engine: env.ENGINE === 'webkit' || env.BROWSER === 'webkit' || opt.webkit ? 'webkit' : opt.engine || 'chromium', ...opt });

// The pen suite makes more than 12 AI requests a minute: its lane server gets a higher limit instead of two 61 s waits
// (the limit itself is tested by `security`). heavy: timing-sensitive drawing — at most two such suites run at once.
const RATE = { MAS_RATE_RAISED: '1' };
const PEN = { serverEnv: { MAS_EXTRA_CONFIG: '"max_requests_per_minute":120' }, heavy: true };

export const SUITES = [
  // --- node-only: server API and sync engine (need a lane server, no browser)
  S('sync-api', 'sync-api.mjs', ['sync', 'backend', 'guard'], {}, { engine: 'node' }),
  S('sync-engine', 'sync-engine.mjs', ['sync', 'vault', 'guard'], {}, { engine: 'node' }),
  // --- reader core
  S('e2e-tablet', 'e2e.cjs', ['core', 'reader', 'ai']),
  S('e2e-v13-chromium', 'e2e-v13.cjs', ['core', 'pen', 'notes', 'docs']),
  S('e2e-v13-webkit', 'e2e-v13.cjs', ['core', 'pen', 'notes', 'docs'], { BROWSER: 'webkit', ...WK }),
  S('e2e-iphone15', 'e2e-iphone.cjs', ['core', 'reader'], { DEVICE: 'iPhone 15', ...WK }, { webkit: true }),
  S('e2e-iphoneSE', 'e2e-iphone.cjs', ['reader'], { DEVICE: 'iPhone SE', ...WK }, { webkit: true }),
  S('e2e-iphoneProMax', 'e2e-iphone.cjs', ['reader'], { DEVICE: 'iPhone 15 Pro Max', ...WK }, { webkit: true }),
  S('e2e-search-chromium', 'e2e-search.cjs', ['search', 'ai']),
  S('e2e-search-webkit', 'e2e-search.cjs', ['search', 'ai'], wk('iPhone 15')),
  S('e2e-chat-chromium', 'e2e-chat.cjs', ['chat', 'ai']),
  S('e2e-chat-iphone', 'e2e-chat.cjs', ['chat', 'ai'], wk('iPhone 15')),
  S('e2e-chat-ipad', 'e2e-chat.cjs', ['chat', 'ai'], wk('iPad Pro 11 landscape')),
  S('e2e-design-tablet', 'e2e-design-v19.cjs', ['design']),
  S('e2e-design-ipad', 'e2e-design-v19.cjs', ['design'], wk('iPad Pro 11 landscape')),
  S('e2e-design-iphone', 'e2e-design-v19.cjs', ['design'], wk('iPhone 15')),
  S('e2e-design-desktop', 'e2e-design-v19.cjs', ['design'], { DEVICE: 'desktop' }),
  S('e2e-robust-tablet', 'e2e-robustness.cjs', ['core', 'robust']),
  S('e2e-robust-iphone', 'e2e-robustness.cjs', ['robust'], wk('iPhone 15')),
  S('e2e-scan-chromium', 'e2e-scan.cjs', ['scan']),
  S('e2e-scan-webkit', 'e2e-scan.cjs', ['scan'], wk()),
  S('e2e-vault-chromium', 'e2e-vault.cjs', ['vault', 'library', 'guard']),
  S('e2e-vault-webkit', 'e2e-vault.cjs', ['vault', 'library'], wk()),
  S('e2e-meeting', 'e2e-meeting.cjs', ['core', 'library', 'offline']),
  S('e2e-library-ipad', 'e2e-library-ipad.cjs', ['library', 'vault'], { ...WK }, { webkit: true }),
  S('e2e-longrun', 'e2e-longrun.cjs', ['longrun']),
  S('e2e-outline-chromium', 'e2e-outline.cjs', ['outline']),
  S('e2e-outline-webkit', 'e2e-outline.cjs', ['outline'], wk('iPhone 15')),
  S('e2e-bulk', 'e2e-bulk.cjs', ['bulk', 'library']),
  S('e2e-bulk-ipad', 'e2e-bulk.cjs', ['bulk', 'library'], wk('iPad Pro 11')),
  S('e2e-compare-chromium', 'e2e-compare.cjs', ['compare', 'ai']),
  S('e2e-compare-webkit', 'e2e-compare.cjs', ['compare'], wk('iPhone 15')),
  S('e2e-compare-ipad', 'e2e-compare.cjs', ['compare'], wk('iPad Pro 11 landscape')),
  S('e2e-pen-chromium', 'e2e-pen.cjs', ['pen'], RATE, PEN),
  S('e2e-pen-ipad', 'e2e-pen.cjs', ['pen'], wk('iPad Pro 11', RATE), PEN),
  S('e2e-pen-ipad-land', 'e2e-pen.cjs', ['pen'], wk('iPad Pro 11 landscape', RATE), PEN),
  S('e2e-sync', 'e2e-sync.cjs', ['sync', 'guard']),
  S('e2e-sync-webkit', 'e2e-sync.cjs', ['sync'], { ENGINE: 'webkit', ...WK }),
  S('e2e-totp', 'e2e-totp.cjs', ['auth']),
  S('e2e-sechistory', 'e2e-sechistory.cjs', ['auth']),
  S('e2e-bio', 'e2e-bio.cjs', ['auth']),
  S('e2e-docmgmt', 'e2e-docmgmt.cjs', ['docmgmt', 'library', 'aiguard', 'guard']),
  S('e2e-docmgmt-ipad', 'e2e-docmgmt.cjs', ['docmgmt', 'library', 'aiguard'], wk('iPad Pro 11')),
  S('e2e-ai-robust-tablet', 'e2e-ai-robustness.cjs', ['ai', 'backend'], {}, { serverEnv: { PHP_CLI_SERVER_WORKERS: '4' } }),
  S('e2e-ai-robust-ipad', 'e2e-ai-robustness.cjs', ['ai'], wk('iPad Pro 11 landscape'), { serverEnv: { PHP_CLI_SERVER_WORKERS: '4' } }),
  S('e2e-malformed-tablet', 'e2e-malformed.cjs', ['docs', 'robust']),
  S('e2e-malformed-ipad', 'e2e-malformed.cjs', ['docs', 'robust'], wk('iPad Pro 11')),
  S('e2e-ocr', 'e2e-ocr.cjs', ['ocr', 'library']),
  S('e2e-ocr-ipad', 'e2e-ocr.cjs', ['ocr'], wk('iPad Pro 11 landscape')),
  S('e2e-calendar-tablet', 'e2e-calendar.cjs', ['calendar']),
  S('e2e-calendar-iphone', 'e2e-calendar.cjs', ['calendar'], wk('iPhone 15')),
  S('e2e-calendar-backup', 'e2e-calendar-backup.cjs', ['calendar', 'vault', 'guard']),
  S('e2e-schedule-tablet', 'e2e-schedule.cjs', ['schedule', 'ai']),
  S('e2e-schedule-ipad', 'e2e-schedule.cjs', ['schedule'], wk('iPad Pro 11 landscape')),
  S('e2e-schedule-fast', 'e2e-schedule-fast.cjs', ['schedule', 'backend'], {}, { serverEnv: { MAS_EXTRA_CONFIG: '"schedule_model_fast":"claude-haiku-5-5"' } }),
  S('e2e-knowledge', 'e2e-knowledge.cjs', ['knowledge', 'aiguard', 'guard']),
  S('e2e-knowledge-ipad', 'e2e-knowledge.cjs', ['knowledge', 'aiguard'], wk('iPad Pro 11 landscape')),
  S('e2e-multidoc', 'e2e-multidoc.cjs', ['multidoc', 'reader']),
  S('e2e-multidoc-ipad', 'e2e-multidoc.cjs', ['multidoc'], wk('iPad Pro 11 landscape')),
  S('e2e-multidoc-iphone', 'e2e-multidoc.cjs', ['multidoc'], wk('iPhone 15')),
  S('e2e-work', 'e2e-work.cjs', ['work', 'aiguard']),
  S('e2e-work-ipad', 'e2e-work.cjs', ['work'], wk('iPad Pro 11 landscape')),
  S('e2e-secretary', 'e2e-secretary.cjs', ['work', 'secretary', 'aiguard']),
  S('e2e-secretary-ipad', 'e2e-secretary.cjs', ['secretary'], wk('iPad Pro 11 landscape')),
  S('e2e-redact', 'e2e-redact.cjs', ['redact', 'reader']),
  S('e2e-redact-ipad', 'e2e-redact.cjs', ['redact'], wk('iPad Pro 11 landscape')),
  S('e2e-workday', 'e2e-workday.cjs', ['workday', 'sync', 'write', 'secretary', 'work'], {}, { heavy: true }),
  S('e2e-workday-webkit', 'e2e-workday.cjs', ['workday', 'sync'], { ENGINE: 'webkit', ...WK }, { heavy: true }),
  S('e2e-record', 'e2e-record.cjs', ['record', 'write'], {}, { serverEnv: { MAS_EXTRA_CONFIG: '"allow_recording":true' } }),
  S('e2e-write', 'e2e-write.cjs', ['write', 'aiguard']),
  S('e2e-write-ipad', 'e2e-write.cjs', ['write'], wk('iPad Pro 11 landscape')),
  S('e2e-write-iphone', 'e2e-write.cjs', ['write'], wk('iPhone 15')),
];

// Suites that start their own servers on fixed ports (8098 / 8099 / 8787): run one after another as one chain,
// alongside the lanes. `security` and `api-smoke` are part of every run (guard).
export const FIXED = [
  { name: 'e2e-upgrade-matrix', cmd: ['node', 'tests/e2e-upgrade-matrix.cjs'], areas: ['update'], server: true },
  { name: 'e2e-update-scenarios', cmd: ['node', 'tests/e2e-update-scenarios.cjs'], areas: ['update'] },
  { name: 'e2e-compat-v16', cmd: ['node', 'tests/e2e-compat-v16.cjs'], areas: ['update', 'vault'] },
  { name: 'e2e-compat-v17', cmd: ['node', 'tests/e2e-compat-v17.cjs'], areas: ['update', 'vault'] },
  { name: 'security', cmd: ['bash', 'tests/security.sh'], areas: ['backend', 'auth', 'guard'] },
  { name: 'api-smoke', cmd: ['bash', 'tests/api-smoke.sh'], areas: ['backend', 'guard'], server: true },
];

// Source file → areas. First matching rules all apply. A changed file that matches nothing selects the `core` area
// and is reported, so an unmapped file can never silently run nothing.
export const FILE_AREAS = [
  [/^public\/assets\/js\/(sync|synccrypto|syncmerge|syncui)\.js$|^app\/lib\/Sync\.php$|^public\/api\/sync\.php$/, ['sync']],
  [/^public\/assets\/js\/vault\.js$/, ['vault', 'sync', 'library', 'update']],
  [/^public\/assets\/js\/library\.js$/, ['library', 'docmgmt', 'bulk', 'vault']],
  [/^public\/assets\/js\/(docmeta|docintel)\.js$/, ['docmgmt', 'knowledge']],
  [/^public\/assets\/js\/bulkimport\.js$/, ['bulk', 'ocr']],
  [/^public\/assets\/js\/ocr\.js$|^public\/assets\/vendor\/tesseract\//, ['ocr']],
  [/^public\/assets\/js\/(klib|knowledge)\.js$|^public\/api\/knowledge\.php$/, ['knowledge']],
  [/^public\/assets\/js\/(work|workcore)\.js$/, ['work', 'knowledge']],
  [/^public\/assets\/js\/briefcore\.js$/, ['secretary']],
  [/^public\/assets\/js\/(write|writecore)\.js$/, ['write']],
  [/^public\/api\/write\.php$/, ['write', 'aiguard']],
  [/^public\/assets\/js\/redact\.js$/, ['redact']],
  [/^public\/assets\/js\/recorder\.js$/, ['record']],
  [/^public\/api\/tasks\.php$/, ['secretary', 'aiguard']],
  [/^public\/assets\/js\/refpane\.js$/, ['multidoc']],
  [/^public\/assets\/js\/(ink|input|penui|gestures|annotations)\.js$/, ['pen', 'compare']],
  [/^public\/assets\/js\/compare\.js$|^public\/api\/compare\.php$/, ['compare']],
  [/^public\/assets\/js\/(chat|hwpad)\.js$|^public\/api\/(chat|handwriting)\.php$/, ['chat']],
  [/^public\/assets\/js\/(docindex|indexer|nav)\.js$|^public\/api\/search-/, ['search', 'outline']],
  [/^public\/assets\/js\/outline\.js$|^public\/api\/overview\.php$/, ['outline']],
  [/^public\/assets\/js\/(scanner|scanproc)\.js$|^public\/api\/transcribe\.php$/, ['scan']],
  [/^public\/assets\/js\/(calendar|calcore)\.js$/, ['calendar']],
  [/^public\/assets\/js\/schedule\.js$|^public\/api\/schedule\.php$/, ['schedule', 'calendar']],
  [/^public\/assets\/js\/(docsource|doclibs|textmodel)\.js$/, ['docs', 'reader']],
  [/^public\/assets\/js\/viewer\.js$/, ['reader', 'pen', 'core', 'ocr']],
  [/^public\/assets\/js\/notes\.js$/, ['notes']],
  [/^app\/config\.sample\.php$/, ['backend']],
  [/^public\/assets\/js\/(biometric|totpui|secui)\.js$|^app\/lib\/(Auth|Totp|SecLog)\.php$|^public\/api\/(login|logout|session|totp|verify-password|change-password|security)\.php$/, ['auth', 'backend']],
  [/^public\/assets\/js\/ai\.js$/, ['ai', 'aiguard']],
  [/^public\/assets\/js\/update\.js$|^public\/sw\.js$/, ['update', 'core', 'offline']],
  [/^public\/assets\/js\/(app|panel|i18n)\.js$|^public\/index\.php$/, ['core']],
  [/^public\/assets\/css\//, ['design', 'core']],
  [/^app\/lib\/(AiCall|Claude|Prompt|Limits|Store)\.php$|^app\/bootstrap\.php$|^public\/api\/(ask|ping|selftest|hosting-check)\.php$|^public\/_boot\.php$/, ['backend', 'ai']],
  [/^preview\//, []],                                                              // standalone preview: its own tests (preview/test-preview*.cjs)
  [/^docs\/|^CHANGELOG\.md$|^README\.md$|^tools\/.*\.md$/, []],                 // documentation: no tests
];
// A test file that changed selects itself (every suite that runs it).
