<?php
declare(strict_types=1);
require __DIR__ . '/_boot.php';
send_security_headers(true);
https_allowed_or_exit(false);
header('Content-Type: text/html; charset=utf-8');
$v = rawurlencode(APP_VERSION);
?><!doctype html>
<html lang="km" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#14284b">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="ឯកសារ AI">
<meta name="format-detection" content="telephone=no">
<meta name="color-scheme" content="light dark">
<title>ជំនួយការឯកសារ AI</title>
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="assets/icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="assets/icons/apple-touch-icon.png">
<?php foreach ([[1320, 2868, 3], [1290, 2796, 3], [1206, 2622, 3], [1179, 2556, 3], [1284, 2778, 3], [1170, 2532, 3], [1125, 2436, 3], [1242, 2688, 3], [828, 1792, 2], [750, 1334, 2]] as [$sw, $sh, $dpr]): ?>
<link rel="apple-touch-startup-image" href="assets/icons/splash-<?= $sw ?>x<?= $sh ?>.png" media="(device-width: <?= $sw / $dpr ?>px) and (device-height: <?= $sh / $dpr ?>px) and (-webkit-device-pixel-ratio: <?= $dpr ?>) and (orientation: portrait)">
<?php endforeach; ?>
<link rel="stylesheet" href="assets/css/app.css?v=<?= $v ?>">
<script type="module" src="assets/js/app.js?v=<?= $v ?>"></script>
</head>
<body>
<svg class="sprite" aria-hidden="true" focusable="false">
  <symbol id="i-upload" viewBox="0 0 24 24"><path d="M12 3v12M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></symbol>
  <symbol id="i-pen" viewBox="0 0 24 24"><path d="M15.2 4.8l4 4L8.5 19.5 3.6 20.4l.9-4.9L15.2 4.8zM13.5 6.5l4 4"/><path d="M19 15.5l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" class="spark"/></symbol>
  <symbol id="i-hand" viewBox="0 0 24 24"><path d="M8 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-.5V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-.6a6 6 0 0 1-4.9-2.5L2.8 15a1.6 1.6 0 0 1 2.5-2L8 15.5V8.5a1.5 1.5 0 0 0-3 0"/></symbol>
  <symbol id="i-erase" viewBox="0 0 24 24"><path d="M16.2 3.8l4 4a1.8 1.8 0 0 1 0 2.5L11 19.5H6.5l-2.7-2.7a1.8 1.8 0 0 1 0-2.5L13.7 3.8a1.8 1.8 0 0 1 2.5 0zM9 9l6 6M11 19.5h9"/></symbol>
  <symbol id="i-undo" viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></symbol>
  <symbol id="i-zoom" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M10.5 7.5v6M7.5 10.5h6"/></symbol>
  <symbol id="i-new" viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/></symbol>
  <symbol id="i-gear" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></symbol>
  <symbol id="i-lock" viewBox="0 0 24 24"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/></symbol>
  <symbol id="i-chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></symbol>
  <symbol id="i-close" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></symbol>
  <symbol id="i-panel" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></symbol>
  <symbol id="i-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>
  <symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
  <symbol id="i-target" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></symbol>
  <symbol id="i-retry" viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></symbol>
  <symbol id="i-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></symbol>
  <symbol id="i-back" viewBox="0 0 24 24"><path d="M10 7l-5 5 5 5M5 12h10a4 4 0 0 1 4 4v1"/></symbol>
  <symbol id="i-wifi-off" viewBox="0 0 24 24"><path d="M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-2.4-1.8M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8A15 15 0 0 0 10.7 5M12 20h.01"/></symbol>
</svg>

<!-- Lock / sign-in screen -->
<div id="lock" class="lock" role="dialog" aria-modal="true" aria-labelledby="lock-title">
  <form id="lock-form" class="lock-card" autocomplete="off">
    <div class="brand-mark" aria-hidden="true"><svg><use href="#i-pen"/></svg></div>
    <h1 id="lock-title" data-i18n="appName">ជំនួយការឯកសារ AI</h1>
    <p class="lock-sub" id="lock-sub" data-i18n="signInPrompt">សូមបញ្ចូលពាក្យសម្ងាត់ ដើម្បីបន្ត</p>
    <input id="lock-password" type="password" inputmode="text" autocomplete="current-password" required aria-label="Password" data-i18n-placeholder="password" placeholder="ពាក្យសម្ងាត់">
    <button type="submit" class="btn-primary btn-lg" id="lock-submit" data-i18n="unlock">ចូល</button>
    <p class="lock-msg" id="lock-msg" role="alert"></p>
    <button type="button" class="link-btn" id="lock-lang">English</button>
  </form>
</div>

<div id="app" class="app" hidden>
  <header class="toolbar" role="toolbar" aria-label="Main toolbar">
    <button class="tb" id="btn-upload" type="button"><svg><use href="#i-upload"/></svg><span data-i18n="upload">បញ្ចូលឯកសារ</span></button>
    <button class="tb tb-search" id="btn-search" type="button" aria-expanded="false" aria-controls="nav"><svg><use href="#i-search"/></svg><span data-i18n="searchShort">ស្វែងរក…</span></button>
    <div class="tb-sep"></div>
    <button class="tb tb-mode" id="btn-pen" type="button" aria-pressed="true"><svg><use href="#i-pen"/></svg><span data-i18n="aiPen">ប៊ិច AI</span></button>
    <button class="tb tb-mode" id="btn-scroll" type="button" aria-pressed="false"><svg><use href="#i-hand"/></svg><span data-i18n="scroll">អូសទំព័រ</span></button>
    <div class="tb-sep"></div>
    <button class="tb" id="btn-erase" type="button"><svg><use href="#i-erase"/></svg><span data-i18n="erase">លុប</span></button>
    <button class="tb" id="btn-undo" type="button"><svg><use href="#i-undo"/></svg><span data-i18n="undo">ត្រឡប់ក្រោយ</span></button>
    <div class="tb-zoom-wrap">
      <button class="tb" id="btn-zoom" type="button" aria-haspopup="true" aria-expanded="false"><svg><use href="#i-zoom"/></svg><span data-i18n="zoom">ពង្រីក</span></button>
      <div class="popover" id="zoom-pop" hidden>
        <button class="pop-btn" id="zoom-out" type="button" aria-label="Zoom out"><svg><use href="#i-minus"/></svg></button>
        <span class="zoom-val" id="zoom-val">100%</span>
        <button class="pop-btn" id="zoom-in" type="button" aria-label="Zoom in"><svg><use href="#i-plus"/></svg></button>
        <button class="pop-text" id="zoom-fitw" type="button" data-i18n="fitWidth">ពេញទទឹង</button>
        <button class="pop-text" id="zoom-fitp" type="button" data-i18n="fitPage">ពេញទំព័រ</button>
      </div>
    </div>
    <button class="tb" id="btn-new" type="button"><svg><use href="#i-new"/></svg><span data-i18n="newDoc">ឯកសារថ្មី</span></button>
    <div class="tb-spacer"></div>
    <button class="tb-page" id="btn-page" type="button" aria-label="Go to page"><span id="page-ind">– / –</span></button>
    <div class="index-bar" id="index-bar" hidden><span></span></div>
    <button class="tb tb-icon" id="btn-settings" type="button" aria-label="Settings"><svg><use href="#i-gear"/></svg></button>
  </header>

  <div class="workspace" id="workspace">
    <section class="viewer" id="viewer" aria-label="PDF document">
      <div class="mode-pill" id="mode-pill" aria-live="polite"></div>
      <div class="pages" id="pages"></div>
      <div class="empty" id="empty">
        <div class="empty-card">
          <svg class="empty-ico"><use href="#i-new"/></svg>
          <h2 data-i18n="emptyTitle">បញ្ចូលឯកសារ PDF ដើម្បីចាប់ផ្តើម</h2>
          <p data-i18n="emptyHelp">បន្ទាប់មក ប្រើប៊ិចគូសរង្វង់ ឬគូសបន្ទាត់លើអត្ថបទ ដើម្បីទទួលបានសេចក្តីសង្ខេប និងអត្ថន័យ។</p>
          <button class="btn-primary btn-lg" id="empty-upload" type="button"><svg><use href="#i-upload"/></svg><span data-i18n="upload">បញ្ចូលឯកសារ</span></button>
          <p class="empty-note" id="empty-finger-hint" hidden data-i18n="fingerHint">គូសដោយម្រាមដៃមួយ · អូស ឬពង្រីកដោយម្រាមដៃពីរ</p>
          <p class="empty-note ios-note" id="ios-install" hidden data-i18n="installIos">ដំឡើងលើ iPhone៖ ចុចប៊ូតុង ចែករំលែក (Share) រួចជ្រើស «Add to Home Screen»។</p>
        </div>
      </div>
      <button class="back-pill" id="back-pill" type="button" hidden><svg><use href="#i-back"/></svg><span></span></button>
      <div class="loading-doc" id="loading-doc" hidden><span class="spinner"></span><span data-i18n="openingDoc">កំពុងបើកឯកសារ…</span></div>
    </section>

    <aside class="nav-drawer" id="nav" hidden aria-label="Search and navigation">
      <div class="nav-head">
        <div class="nav-tabs" id="nav-tabs" role="tablist">
          <button type="button" role="tab" data-tab="results" aria-selected="true" data-i18n="tabSearch">ស្វែងរក</button>
          <button type="button" role="tab" data-tab="toc" aria-selected="false" data-i18n="tabToc">មាតិកា</button>
          <button type="button" role="tab" data-tab="history" aria-selected="false" data-i18n="tabHistory">ប្រវត្តិ</button>
        </div>
        <button class="icon-btn" id="nav-close" type="button" aria-label="Close"><svg><use href="#i-close"/></svg></button>
      </div>
      <form class="search-box" id="search-form" role="search" autocomplete="off">
        <svg><use href="#i-search"/></svg>
        <input id="search-input" type="search" enterkeyhint="search" autocapitalize="off" spellcheck="false" aria-label="Search">
        <button type="submit" class="btn-primary" data-i18n="searchGo">ស្វែងរក</button>
      </form>
      <div id="search-mode-wrap">
        <div class="seg seg-full" id="search-mode"><button type="button" data-v="local" data-i18n="modeLocal">ពាក្យគន្លឹះ · ក្នុងឧបករណ៍</button><button type="button" data-v="ai" data-i18n="modeAi">ស្វែងរកដោយ AI · Claude</button></div>
        <p class="nav-mode-note" id="search-mode-note"></p>
      </div>
      <div class="index-status" id="index-status" aria-live="polite"></div>
      <div class="nav-body">
        <div id="nav-results"></div>
        <div id="nav-toc" hidden></div>
        <div id="nav-history" hidden></div>
      </div>
      <div class="nav-foot"><button class="more-btn" id="btn-overview" type="button" disabled data-i18n="docOverview">សេចក្តីសង្ខេបឯកសារ</button></div>
    </aside>

    <div class="splitter" id="splitter" role="separator" aria-orientation="vertical" tabindex="0"><span></span></div>

    <aside class="panel" id="panel" aria-label="AI answers">
      <div class="panel-head">
        <button class="panel-toggle" id="panel-toggle" type="button" aria-label="Collapse panel"><svg><use href="#i-chev"/></svg></button>
        <h2 data-i18n="answers">ចម្លើយ AI</h2>
        <span class="panel-status" id="panel-status"></span>
      </div>
      <div class="offline-bar" id="offline-bar" hidden><svg><use href="#i-wifi-off"/></svg><span data-i18n="offline">គ្មានអ៊ីនធឺណិត — ចម្លើយ AI ត្រូវការអ៊ីនធឺណិត</span></div>
      <div class="cards" id="cards">
        <div class="panel-hint" id="panel-hint">
          <p data-i18n="hint1">គូសរង្វង់ជុំវិញអត្ថបទ</p>
          <p data-i18n="hint2">គូសបន្ទាត់ពីក្រោមប្រយោគ</p>
          <p data-i18n="hint3">គូសបន្ទាត់បញ្ឈរក្បែរកថាខណ្ឌ</p>
          <p class="muted" data-i18n="hint4">ចម្លើយនឹងបង្ហាញនៅទីនេះដោយស្វ័យប្រវត្តិ។</p>
        </div>
      </div>
    </aside>
  </div>
</div>

<input type="file" id="file-input" accept="application/pdf,.pdf" hidden>

<!-- Settings sheet -->
<div class="sheet-backdrop" id="settings" hidden>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title">
    <div class="sheet-head">
      <h2 id="settings-title" data-i18n="settings">ការកំណត់</h2>
      <button class="icon-btn" id="settings-close" type="button" aria-label="Close"><svg><use href="#i-close"/></svg></button>
    </div>
    <div class="set-row"><span data-i18n="language">ភាសា</span>
      <div class="seg" id="set-lang"><button type="button" data-v="km">ខ្មែរ</button><button type="button" data-v="en">English</button></div></div>
    <div class="set-row"><span data-i18n="theme">ពណ៌ផ្ទៃ</span>
      <div class="seg" id="set-theme"><button type="button" data-v="light" data-i18n="light">ភ្លឺ</button><button type="button" data-v="dark" data-i18n="dark">ងងឹត</button><button type="button" data-v="auto" data-i18n="auto">ស្វ័យប្រវត្តិ</button></div></div>
    <div class="set-row"><span data-i18n="answerSize">ទំហំអក្សរចម្លើយ</span>
      <div class="seg" id="set-size"><button type="button" data-v="m">A</button><button type="button" data-v="l">A+</button><button type="button" data-v="xl">A++</button></div></div>
    <div class="set-row"><span><span data-i18n="fingerDraw">គូសដោយម្រាមដៃ</span><small data-i18n="fingerDrawHelp">ប្រើពេលគ្មានប៊ិច (អូសទំព័រដោយម្រាមដៃពីរ)</small></span>
      <div class="seg" id="set-finger"><button type="button" data-v="auto" data-i18n="auto">ស្វ័យប្រវត្តិ</button><button type="button" data-v="on" data-i18n="on">បើក</button><button type="button" data-v="off" data-i18n="off">បិទ</button></div></div>
    <div class="set-row set-zoom"><span data-i18n="zoom">ពង្រីក</span>
      <div class="seg" id="set-zoom"><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="fitw" data-i18n="fitWidth">ពេញទទឹង</button><button type="button" data-z="in" aria-label="Zoom in">+</button></div></div>
    <div class="set-note" id="usage-note"></div>
    <div class="set-privacy">
      <h3 data-i18n="privacyTitle">ឯកជនភាព</h3>
      <p data-i18n="privacyText">ឯកសារ PDF ត្រូវបានបើក និងដំណើរការលើថេប្លេតនេះផ្ទាល់។ មានតែអត្ថបទដែលអ្នកគូសចំណាំ រូបភាពតំបន់នោះ និងបរិបទតិចតួចប៉ុណ្ណោះ ដែលត្រូវបានផ្ញើទៅ Anthropic (Claude API) សម្រាប់ដំណើរការខាងក្រៅ។ សូមប្រើតែឯកសារដែលមានការអនុញ្ញាតសម្រាប់ដំណើរការ AI ខាងក្រៅប៉ុណ្ណោះ។</p>
    </div>
    <div class="sheet-actions">
      <button class="btn-secondary" id="btn-lock-now" type="button"><svg><use href="#i-lock"/></svg><span data-i18n="lockNow">ចាក់សោឥឡូវ</span></button>
      <button class="btn-danger" id="btn-logout" type="button" data-i18n="logout">ចាកចេញ និងលុបទិន្នន័យ</button>
    </div>
    <p class="version muted">v<?= htmlspecialchars(APP_VERSION) ?></p>
  </div>
</div>

<!-- Generic dialog -->
<div class="sheet-backdrop" id="dialog" hidden>
  <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title">
    <h2 id="dialog-title"></h2>
    <div id="dialog-body"></div>
    <input id="dialog-input" hidden>
    <div class="dialog-actions">
      <button class="btn-secondary" id="dialog-cancel" type="button"></button>
      <button class="btn-primary" id="dialog-ok" type="button"></button>
    </div>
  </div>
</div>
<noscript><p class="noscript">This application requires JavaScript.</p></noscript>
</body>
</html>
