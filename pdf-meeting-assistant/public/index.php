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
<meta name="theme-color" content="#efedfb">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="ChandyDocument">
<meta name="application-name" content="ChandyDocument">
<meta name="format-detection" content="telephone=no">
<meta name="color-scheme" content="light dark">
<title>ChandyDocument</title>
<meta name="description" content="ChandyDocument — ឯកសារ ការប្រជុំ និងកាលវិភាគផ្ទាល់ខ្លួន">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="assets/icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="assets/icons/apple-touch-icon.png">
<?php foreach ([[1320, 2868, 3], [1290, 2796, 3], [1206, 2622, 3], [1179, 2556, 3], [1284, 2778, 3], [1170, 2532, 3], [1125, 2436, 3], [1242, 2688, 3], [828, 1792, 2], [750, 1334, 2]] as [$sw, $sh, $dpr]): ?>
<link rel="apple-touch-startup-image" href="assets/icons/splash-<?= $sw ?>x<?= $sh ?>.png" media="(device-width: <?= $sw / $dpr ?>px) and (device-height: <?= $sh / $dpr ?>px) and (-webkit-device-pixel-ratio: <?= $dpr ?>) and (orientation: portrait)">
<?php endforeach; ?>
<?php /* iPad splash screens (portrait + landscape) */ foreach ([[1488, 2266], [1620, 2160], [1640, 2360], [1668, 2388], [2048, 2732]] as [$sw, $sh]): ?>
<link rel="apple-touch-startup-image" href="assets/icons/splash-<?= $sw ?>x<?= $sh ?>.png" media="(device-width: <?= $sw / 2 ?>px) and (device-height: <?= $sh / 2 ?>px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)">
<link rel="apple-touch-startup-image" href="assets/icons/splash-<?= $sh ?>x<?= $sw ?>.png" media="(device-width: <?= $sw / 2 ?>px) and (device-height: <?= $sh / 2 ?>px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)">
<?php endforeach; ?>
<link rel="stylesheet" href="assets/css/app.css?v=<?= $v ?>">
<script src="assets/js/update.js?v=<?= $v ?>"></script>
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
  <symbol id="i-compare" viewBox="0 0 24 24"><rect x="3" y="4" width="7.5" height="16" rx="1.5"/><rect x="13.5" y="4" width="7.5" height="16" rx="1.5"/><path d="M5.5 9h2.5M5.5 12h2.5M16 9h2.5M16 12h2.5"/></symbol>
  <symbol id="i-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>
  <symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
  <symbol id="i-target" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></symbol>
  <symbol id="i-chat" viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4h0A2.5 2.5 0 0 1 4 13.5z"/><path d="M8.5 8h7M8.5 11.5h4.5"/></symbol>
  <symbol id="i-send" viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5L20 4"/></symbol>
  <symbol id="i-retry" viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></symbol>
  <symbol id="i-note" viewBox="0 0 24 24"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 8.5l3 3M14 20h6"/></symbol>
  <symbol id="i-notes" viewBox="0 0 24 24"><rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/></symbol>
  <symbol id="i-answers" viewBox="0 0 24 24"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z"/><path d="M5 18h14M8 21h8"/></symbol>
  <symbol id="i-expand" viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></symbol>
  <symbol id="i-redo" viewBox="0 0 24 24"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></symbol>
  <symbol id="i-highlighter" viewBox="0 0 24 24"><path d="M9 15l-3 3v2h6l2-2M9 15l7.5-7.5a2 2 0 0 1 2.8 0l.2.2a2 2 0 0 1 0 2.8L12 18M9 15l3 3"/></symbol>
  <symbol id="i-eraser" viewBox="0 0 24 24"><path d="M16.2 3.8l4 4a1.8 1.8 0 0 1 0 2.5L11 19.5H6.5l-2.7-2.7a1.8 1.8 0 0 1 0-2.5L13.7 3.8a1.8 1.8 0 0 1 2.5 0zM9 9l6 6"/></symbol>
  <symbol id="i-grid" viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></symbol>
  <symbol id="i-list" viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01"/></symbol>
  <symbol id="i-library" viewBox="0 0 24 24"><rect x="4" y="4" width="6" height="16" rx="1.5"/><rect x="12" y="4" width="8" height="7" rx="1.5"/><rect x="12" y="13" width="8" height="7" rx="1.5"/></symbol>
  <symbol id="i-news" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z"/></symbol>
  <symbol id="i-speak" viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></symbol>
  <symbol id="i-calendar" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M12 14h2M8 17h2"/></symbol>
  <symbol id="i-cal-scan" viewBox="0 0 24 24"><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><rect x="8" y="8.5" width="8" height="7.5" rx="1.2"/><path d="M8 11h8M10.5 7v2.5M13.5 7v2.5"/></symbol>
  <symbol id="i-chevron-left" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></symbol>
  <symbol id="i-chevron-right" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></symbol>
  <symbol id="i-dots" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></symbol>
  <symbol id="i-home" viewBox="0 0 24 24"><path d="M4 11l8-7 8 7v8.5a1.5 1.5 0 0 1-1.5 1.5H14v-6h-4v6H5.5A1.5 1.5 0 0 1 4 19.5z"/></symbol>
  <symbol id="i-star" viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8z"/></symbol>
  <symbol id="i-folder" viewBox="0 0 24 24"><path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4.5l2 2.5H19A1.5 1.5 0 0 1 20.5 9.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/></symbol>
  <symbol id="i-more" viewBox="0 0 24 24"><circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/></symbol>
  <symbol id="i-bookmark" viewBox="0 0 24 24"><path d="M7 3.5h10A1.5 1.5 0 0 1 18.5 5v15.5L12 16l-6.5 4.5V5A1.5 1.5 0 0 1 7 3.5z"/></symbol>
  <symbol id="i-doc" viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M8.5 13h7M8.5 16.5h5"/></symbol>
  <symbol id="i-warn" viewBox="0 0 24 24"><path d="M12 4l9 15.5H3z"/><path d="M12 10v4.5M12 17.2v.1"/></symbol>
  <symbol id="i-sync" viewBox="0 0 24 24"><path d="M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3M18 3v4h-4M6 21v-4h4"/></symbol>
  <symbol id="i-scan" viewBox="0 0 24 24"><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M8 9h8M8 12h8M8 15h5"/></symbol>
  <symbol id="i-camera" viewBox="0 0 24 24"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.5-2h5.6l1.5 2h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.5"/></symbol>
  <symbol id="i-torch" viewBox="0 0 24 24"><path d="M8 3h8l-1 5H9zM9 8l1 13h4l1-13"/><path d="M12 12v3"/></symbol>
  <symbol id="i-rotate" viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/></symbol>
  <symbol id="i-crop" viewBox="0 0 24 24"><path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/></symbol>
  <symbol id="i-image" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8.5 8.5"/></symbol>
  <symbol id="i-switch" viewBox="0 0 24 24"><path d="M4 8h13l-3-3M20 16H7l3 3"/></symbol>
  <symbol id="i-check" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></symbol>
  <symbol id="i-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></symbol>
  <symbol id="i-back" viewBox="0 0 24 24"><path d="M10 7l-5 5 5 5M5 12h10a4 4 0 0 1 4 4v1"/></symbol>
  <symbol id="i-wifi-off" viewBox="0 0 24 24"><path d="M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-2.4-1.8M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8A15 15 0 0 0 10.7 5M12 20h.01"/></symbol>
</svg>

<!-- Built-in document scanner (v1.4) — processed on the device only -->
<div id="scanner" class="scanner" hidden role="dialog" aria-modal="true" aria-label="Scan document">
  <div class="sc-top">
    <button type="button" class="sc-ibtn" id="sc-close" aria-label="Close"><svg><use href="#i-close"/></svg></button>
    <span class="sc-title" data-i18n="scanDoc">ស្កេនឯកសារ</span>
    <span class="sc-top-r">
      <button type="button" class="sc-ibtn" id="sc-switch" hidden aria-label="Switch camera"><svg><use href="#i-switch"/></svg></button>
      <button type="button" class="sc-ibtn" id="sc-torch" hidden aria-pressed="false" aria-label="Flashlight"><svg><use href="#i-torch"/></svg></button>
    </span>
  </div>

  <section class="sc-view" id="sc-cam">
    <div class="sc-stage">
      <video id="sc-video" playsinline muted autoplay></video>
      <canvas id="sc-overlay" aria-hidden="true"></canvas>
      <p class="sc-status" id="sc-status" aria-live="polite"></p>
      <div class="sc-nocam" id="sc-nocam" hidden>
        <p id="sc-nocam-msg"></p>
        <button type="button" class="btn-primary btn-lg" id="sc-native-btn"><svg><use href="#i-camera"/></svg><span data-i18n="scanNativeCamera">បើកកាមេរ៉ា</span></button>
        <button type="button" class="btn-secondary" id="sc-pick-btn2"><svg><use href="#i-image"/></svg><span data-i18n="scanPickPhoto">ជ្រើសរូបថតដែលមានស្រាប់</span></button>
        <button type="button" class="link-btn" id="sc-retry" data-i18n="scanRetry">ព្យាយាមបើកកាមេរ៉ាម្តងទៀត</button>
      </div>
    </div>
    <div class="sc-bar">
      <button type="button" class="sc-side" id="sc-pick-btn" aria-label="Choose a photo"><svg><use href="#i-image"/></svg><span data-i18n="scanPhoto">រូបថត</span></button>
      <button type="button" class="sc-shutter" id="sc-shutter" aria-label="Take photo"><span></span></button>
      <span class="sc-side sc-donewrap">
        <img id="sc-thumb" class="sc-thumb" alt="" hidden>
        <button type="button" class="sc-done" id="sc-done" hidden><span data-i18n="scanDone">រួចរាល់</span> <b id="sc-count"></b></button>
      </span>
    </div>
    <input type="file" id="sc-native" accept="image/*" capture="environment" hidden>
    <input type="file" id="sc-pick" accept="image/*,.heic,.heif" multiple hidden>
  </section>

  <section class="sc-view" id="sc-edit" hidden>
    <div class="sc-stage sc-stage-edit">
      <div class="sc-resultwrap" id="sc-resultwrap"><img id="sc-result" alt=""></div>
      <div class="sc-corners" id="sc-corners" hidden>
        <img id="sc-photo" alt="">
        <svg id="sc-quad" class="sc-quad" preserveAspectRatio="none"><polygon points=""/></svg>
        <span class="sc-h" data-i="0"></span><span class="sc-h" data-i="1"></span><span class="sc-h" data-i="2"></span><span class="sc-h" data-i="3"></span>
        <div class="sc-loupe" id="sc-loupe" hidden></div>
      </div>
    </div>
    <div class="sc-edit-main" id="sc-edit-main">
      <p class="sc-auto-msg" id="sc-auto-msg"></p>
      <div class="sc-modes" id="sc-modes" role="group" aria-label="Colour mode">
        <button type="button" data-m="color" data-i18n="scanModeColor">ពណ៌ច្បាស់</button>
        <button type="button" data-m="original" data-i18n="scanModeOriginal">ពណ៌ដើម</button>
        <button type="button" data-m="gray" data-i18n="scanModeGray">ប្រផេះ</button>
        <button type="button" data-m="bw" data-i18n="scanModeBw">ស-ខ្មៅ</button>
      </div>
      <div class="sc-tools">
        <button type="button" class="sc-tool" id="sc-crop"><svg><use href="#i-crop"/></svg><span data-i18n="scanCorners">កែជ្រុង</span></button>
        <button type="button" class="sc-tool" id="sc-rotate"><svg><use href="#i-rotate"/></svg><span data-i18n="scanRotate">បង្វិល</span></button>
        <button type="button" class="sc-tool" id="sc-original" aria-pressed="false"><svg><use href="#i-image"/></svg><span data-i18n="scanViewOriginal">រូបដើម</span></button>
        <button type="button" class="sc-tool" id="sc-retake"><svg><use href="#i-camera"/></svg><span data-i18n="scanRetake">ថតម្តងទៀត</span></button>
      </div>
      <div class="sc-actions">
        <button type="button" class="btn-secondary btn-lg" id="sc-confirm" data-i18n="scanConfirm">យល់ព្រម · ថតទំព័របន្ទាប់</button>
        <button type="button" class="btn-primary btn-lg" id="sc-confirm-open"><svg><use href="#i-check"/></svg><span data-i18n="scanConfirmOpen">យល់ព្រម · បើកអាន</span></button>
      </div>
    </div>
    <div class="sc-edit-corners" id="sc-edit-corners" hidden>
      <p class="sc-auto-msg" data-i18n="scanDragCorners">អូសជ្រុងទាំងបួនទៅគែមក្រដាស</p>
      <div class="sc-tools">
        <button type="button" class="sc-tool" id="sc-corners-auto" data-i18n="scanAuto">ស្វ័យប្រវត្តិ</button>
        <button type="button" class="sc-tool" id="sc-corners-full" data-i18n="scanFull">ពេញរូប</button>
      </div>
      <div class="sc-actions">
        <button type="button" class="btn-secondary btn-lg" id="sc-corners-cancel" data-i18n="cancel">បោះបង់</button>
        <button type="button" class="btn-primary btn-lg" id="sc-corners-ok" data-i18n="scanApply">អនុវត្ត</button>
      </div>
    </div>
  </section>

  <section class="sc-view sc-review" id="sc-review" hidden>
    <h2 id="sc-review-title"></h2>
    <ol class="sc-list" id="sc-list"></ol>
    <p class="sc-privacy" data-i18n="scanPrivacy">ទំព័រស្កេនរក្សាទុកតែក្នុងឧបករណ៍នេះ ជាបណ្តោះអាសន្ន។ មិនផ្ញើទៅ AI ទេ លុះត្រាតែអ្នកគូសសួរ។</p>
    <div class="sc-actions">
      <button type="button" class="btn-secondary btn-lg" id="sc-add"><svg><use href="#i-camera"/></svg><span data-i18n="scanAddPage">ស្កេនទំព័របន្ថែម</span></button>
      <button type="button" class="btn-secondary btn-lg" id="sc-pdf" data-i18n="scanExportPdf">រក្សាទុកជា PDF</button>
      <button type="button" class="btn-primary btn-lg" id="sc-open"><svg><use href="#i-check"/></svg><span data-i18n="scanOpen">បើកអាន</span></button>
    </div>
  </section>

  <div class="sc-busy" id="sc-busy" hidden><span class="spinner"></span><span id="sc-busy-text"></span></div>
</div>

<!-- Lock / sign-in screen -->
<div id="lock" class="lock restoring" role="dialog" aria-modal="true" aria-labelledby="lock-title">
  <form id="lock-form" class="lock-card" autocomplete="off">
    <img class="brand-logo" src="assets/icons/icon.svg" alt="" width="76" height="76">
    <h1 id="lock-title" class="brand-name">ChandyDocument</h1>
    <p class="lock-tag" data-i18n="appTagline">ឯកសារ ការប្រជុំ និងកាលវិភាគរបស់ខ្ញុំ</p>
    <p class="lock-sub" id="lock-sub" data-i18n="signInPrompt">សូមបញ្ចូលពាក្យសម្ងាត់ ដើម្បីបន្ត</p>
    <input id="lock-password" type="password" inputmode="text" autocomplete="current-password" required aria-label="Password" data-i18n-placeholder="password" placeholder="ពាក្យសម្ងាត់">
    <input id="lock-otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="20" hidden aria-label="Code" data-i18n-placeholder="otpPlaceholder" placeholder="លេខកូដ ៦ ខ្ទង់">
    <button type="submit" class="btn-primary btn-lg" id="lock-submit" data-i18n="unlock" disabled>ចូល</button><!-- enabled by the app once it can sign in -->
    <button type="button" class="btn-secondary btn-lg" id="lock-bio" data-i18n="bioUnlock" hidden>ដោះសោដោយស្នាមម្រាមដៃ ឬមុខ</button>
    <p class="lock-msg" id="lock-msg" role="alert"></p>
    <button type="button" class="link-btn" id="lock-lang">English</button>
  </form>
</div>

<div id="app" class="app" hidden>
  <header class="toolbar" role="toolbar" aria-label="Main toolbar">
    <button class="tb tb-home" id="btn-new" type="button" title="ឯកសាររបស់ខ្ញុំ" aria-label="ឯកសាររបស់ខ្ញុំ"><svg><use href="#i-home"/></svg><span data-i18n="myDocs">ឯកសាររបស់ខ្ញុំ</span></button>
    <button class="tb" id="btn-upload" type="button"><svg><use href="#i-upload"/></svg><span data-i18n="upload">បញ្ចូលឯកសារ</span></button>
    <button class="tb tb-scan" id="btn-scan" type="button" title="ស្កេនឯកសារ" aria-label="ស្កេនឯកសារ"><svg><use href="#i-scan"/></svg><span data-i18n="scanDoc">ស្កេនឯកសារ</span></button>
    <button class="tb tb-search" id="btn-search" type="button" aria-expanded="false" aria-controls="nav"><svg><use href="#i-search"/></svg><span data-i18n="searchShort">ស្វែងរក…</span></button>
    <div class="tb-sep"></div>
    <button class="tb tb-mode" id="btn-pen" type="button" aria-pressed="true"><svg><use href="#i-pen"/></svg><span data-i18n="aiPen">ប៊ិច AI</span></button>
    <button class="tb tb-mode tb-note" id="btn-note" type="button" aria-pressed="false"><svg><use href="#i-note"/></svg><span data-i18n="notePen">ប៊ិចកត់ត្រា</span></button>
    <button class="tb tb-mode tb-compare" id="btn-compare" type="button" aria-pressed="false"><svg><use href="#i-compare"/></svg><span data-i18n="compare">ប្រៀបធៀប</span></button>
    <button class="tb tb-mode" id="btn-scroll" type="button" aria-pressed="false"><svg><use href="#i-hand"/></svg><span data-i18n="scroll">អូសទំព័រ</span></button>
    <div class="tb-sep"></div>
    <button class="tb" id="btn-erase" type="button" title="លុប" aria-label="លុប"><svg><use href="#i-erase"/></svg><span data-i18n="erase">លុប</span></button>
    <button class="tb" id="btn-undo" type="button" title="ត្រឡប់ក្រោយ" aria-label="ត្រឡប់ក្រោយ"><svg><use href="#i-undo"/></svg><span data-i18n="undo">ត្រឡប់ក្រោយ</span></button>
    <div class="tb-zoom-wrap">
      <button class="tb" id="btn-zoom" type="button" title="ពង្រីក" aria-label="ពង្រីក" aria-haspopup="true" aria-expanded="false"><svg><use href="#i-zoom"/></svg><span data-i18n="zoom">ពង្រីក</span></button>
      <div class="popover" id="zoom-pop" hidden>
        <button class="pop-btn" id="zoom-out" type="button" aria-label="Zoom out"><svg><use href="#i-minus"/></svg></button>
        <span class="zoom-val" id="zoom-val">100%</span>
        <button class="pop-btn" id="zoom-in" type="button" aria-label="Zoom in"><svg><use href="#i-plus"/></svg></button>
        <button class="pop-text" id="zoom-fitw" type="button" data-i18n="fitWidth">ពេញទទឹង</button>
        <button class="pop-text" id="zoom-fitp" type="button" data-i18n="fitPage">ពេញទំព័រ</button>
      </div>
    </div>
    <div class="tb-spacer"></div>
    <button class="tb tb-sched" id="btn-sched" type="button" title="អានកាលវិភាគ" aria-label="អានកាលវិភាគ"><svg><use href="#i-cal-scan"/></svg><span data-i18n="schedRead">អានកាលវិភាគ</span></button>
    <button class="save-chip sync-chip" id="sync-chip" type="button" hidden><svg><use href="#i-sync"/></svg><span id="sync-chip-text"></span></button>
    <button class="save-chip" id="save-chip" type="button" hidden aria-live="polite"><svg><use href="#i-check"/></svg><span id="save-text"></span></button>
    <button class="tb-page" id="btn-page" type="button" aria-label="Go to page"><span id="page-ind">– / –</span></button>
    <div class="index-bar" id="index-bar" hidden><span></span></div>
    <button class="tb tb-icon" id="btn-settings" type="button" aria-label="Settings"><svg><use href="#i-gear"/></svg></button>
  </header>

  <nav class="doc-tabs" id="doc-tabs" hidden aria-label="ឯកសារដែលបានបើក"></nav>
  <div class="workspace" id="workspace">
    <section class="viewer" id="viewer" aria-label="PDF document">
      <div class="mode-pill" id="mode-pill" aria-live="polite"></div>
      <div class="note-palette" id="note-palette" hidden role="toolbar" aria-label="Note pen">
        <button type="button" class="np-btn np-color" id="np-color" aria-label="Colour"><span class="np-dot"></span></button>
        <button type="button" class="np-btn" id="np-size" aria-label="Thickness"><span class="np-size"></span></button>
        <button type="button" class="np-btn" id="np-hl" aria-pressed="false" aria-label="Highlighter"><svg><use href="#i-highlighter"/></svg></button>
        <button type="button" class="np-btn" id="np-eraser" aria-pressed="false" aria-label="Eraser"><svg><use href="#i-eraser"/></svg></button>
        <button type="button" class="np-btn" id="np-undo" aria-label="Undo"><svg><use href="#i-undo"/></svg></button>
        <button type="button" class="np-btn" id="np-redo" aria-label="Redo"><svg><use href="#i-redo"/></svg></button>
        <div class="np-swatches" id="np-swatches" hidden>
          <button type="button" data-c="#14284b" aria-label="Navy"></button><button type="button" data-c="#c62828" aria-label="Red"></button><button type="button" data-c="#1565c0" aria-label="Blue"></button><button type="button" data-c="#2e7d32" aria-label="Green"></button><button type="button" data-c="#111111" aria-label="Black"></button><button type="button" data-c="#f9a825" aria-label="Yellow"></button>
        </div>
      </div>
      <div class="cmp-bar" id="cmp-bar" hidden role="group" aria-label="ប្រៀបធៀប"></div>
      <div class="pages" id="pages"></div>
      <div class="empty" id="empty">
        <div class="empty-card home">
          <div class="home-head">
            <div class="home-head-text">
              <p class="home-date" id="home-date"></p>
              <h2 class="home-title"><svg><use href="#i-home"/></svg><span data-i18n="myDocs">ឯកសាររបស់ខ្ញុំ</span></h2>
            </div>
            <span class="home-secure" id="home-secure" hidden><svg><use href="#i-lock"/></svg><span data-i18n="homeSecure">អ៊ិនគ្រីប · រក្សាទុកក្នុងឧបករណ៍</span></span>
          </div>
          <div class="home-actions home-tiles">
            <button class="btn-primary btn-lg tile tile-main" id="empty-upload" type="button"><svg><use href="#i-upload"/></svg><span data-i18n="upload">បញ្ចូលឯកសារ</span></button>
            <button class="btn-secondary btn-lg tile empty-scan" id="empty-scan" type="button"><svg><use href="#i-scan"/></svg><span data-i18n="scanDoc">ស្កេនឯកសារ</span></button>
            <button class="btn-secondary btn-lg tile tile-sched" id="home-sched-scan" type="button"><svg><use href="#i-cal-scan"/></svg><span data-i18n="schedScan">ស្កេនកាលវិភាគ</span></button>
            <button class="btn-secondary btn-lg tile home-chat" id="home-chat" type="button"><svg><use href="#i-chat"/></svg><span data-i18n="chatTab">សួរ AI</span></button>
            <button class="btn-secondary btn-lg tile" id="home-notes" type="button"><svg><use href="#i-notes"/></svg><span data-i18n="notesTab">កំណត់ត្រា</span></button>
            <button class="btn-secondary btn-lg tile" id="home-lib" type="button"><svg><use href="#i-library"/></svg><span data-i18n="homeLibrary">បណ្ណាល័យ</span></button>
          </div>
          <div class="home-sched" id="home-sched" hidden>
            <section class="hs-pane"><h3><span data-i18n="homeToday">កាលវិភាគថ្ងៃនេះ</span><button type="button" class="link-btn hs-more" data-cal="day" data-i18n="calOpen">ប្រតិទិន ›</button></h3><div class="hs-list" id="home-today"></div></section>
            <section class="hs-pane"><h3><span data-i18n="homeUpcoming">ការប្រជុំខាងមុខ</span><button type="button" class="link-btn hs-more" data-cal="upcoming" data-i18n="calAll">ទាំងអស់ ›</button></h3><div class="hs-list" id="home-later"></div></section>
          </div>
          <section class="home-news" id="home-news" hidden aria-label="ព័ត៌មានប្រចាំថ្ងៃ"></section>
          <div class="home-continue" id="home-continue" hidden></div>
          <div class="home-warn" id="lib-warn" hidden></div>
          <div class="home-warn bk-due" id="bk-due" hidden><span id="bk-due-text"></span> <button class="btn-primary" id="bk-due-now" type="button" data-i18n="bkNow">បម្រុងទុកឥឡូវ</button> <button class="btn-secondary" id="bk-due-later" type="button" data-i18n="bkLater">ពេលក្រោយ</button></div>
          <div class="lib-consent" id="lib-consent" hidden>
            <p data-i18n="libConsentText">រក្សាទុកឯកសារ ការគូស ចម្លើយ AI និងកំណត់ត្រា ក្នុងឧបករណ៍នេះ ដើម្បីបើកវិញពេលក្រោយ។ ទិន្នន័យត្រូវបានអ៊ិនគ្រីប និងការពារដោយពាក្យសម្ងាត់ ហើយមិនផ្ញើទៅណាទេ។</p>
            <button class="btn-primary" id="lib-enable" type="button" data-i18n="libEnable">បើកការរក្សាទុកក្នុងឧបករណ៍នេះ</button>
          </div>
          <div class="lib" id="lib" hidden>
            <div class="lib-tools">
              <h3 class="lib-h" data-i18n="homeLibrary">បណ្ណាល័យ</h3>
              <input type="search" id="lib-search" autocomplete="off" data-i18n-placeholder="libSearch" placeholder="ស្វែងរកតាមឈ្មោះឯកសារ…">
              <div class="lib-adv" id="lib-adv" hidden><button type="button" class="link-btn" id="lib-adv-open" data-i18n="advOpen">ស្វែងរកលម្អិត</button><span class="lib-adv-on" id="lib-adv-on" hidden></span></div>
              <div class="lib-chips" id="lib-chips"></div>
              <button type="button" class="link-btn lib-import" id="lib-import" data-i18n="bulkImport">នាំចូលឯកសារច្រើន</button>
              <div class="lib-view" id="lib-view" role="group" aria-label="បង្ហាញ">
                <button type="button" data-v="grid" aria-pressed="true"><svg><use href="#i-grid"/></svg><span data-i18n="libGrid">ក្រឡា</span></button>
                <button type="button" data-v="list" aria-pressed="false"><svg><use href="#i-list"/></svg><span data-i18n="libList">បញ្ជី</span></button>
              </div>
            </div>
            <div class="bulk-card" id="bulk-card" hidden>
              <div class="bulk-head"><b id="bulk-title"></b><span class="muted" id="bulk-count"></span></div>
              <progress id="bulk-bar" max="1" value="0"></progress>
              <p class="muted bulk-line" id="bulk-line" dir="auto"></p>
              <div class="bulk-acts">
                <button type="button" class="btn-secondary" id="bulk-pause" data-i18n="bulkPause">ផ្អាក</button>
                <button type="button" class="btn-secondary" id="bulk-cancel" data-i18n="cancel">បោះបង់</button>
                <button type="button" class="link-btn" id="bulk-errors" hidden data-i18n="bulkShowErrors">មើលឯកសារដែលមិនបាន</button>
                <button type="button" class="link-btn" id="bulk-close" hidden data-i18n="bulkClose">បិទ</button>
              </div>
            </div>
            <p class="muted lib-text-line" id="lib-text-line" hidden><span id="lib-text-msg"></span> <button class="link-btn" id="lib-ocr-btn" type="button" hidden></button></p>
            <!-- v3.4.1 folder explorer (libexplorer.js) -->
            <div class="lib-x" id="lib-x" hidden>
              <nav class="lx-crumbs" id="lx-crumbs" aria-label="ទីតាំងថត" data-i18n-aria="lxWhere"></nav>
              <div class="lx-bar" id="lx-bar">
                <button type="button" class="btn-secondary lx-btn" id="lx-newf"><svg aria-hidden="true"><use href="#i-folder"/></svg><span data-i18n="lxNew">ថតថ្មី</span></button>
                <button type="button" class="btn-secondary lx-btn" id="lx-upload"><svg aria-hidden="true"><use href="#i-doc"/></svg><span data-i18n="lxUploadHereShort">បញ្ចូលឯកសារនៅទីនេះ</span></button>
                <button type="button" class="btn-secondary lx-btn" id="lx-import"><svg aria-hidden="true"><use href="#i-library"/></svg><span data-i18n="lxImportHere">នាំចូលថត</span></button>
                <button type="button" class="btn-secondary lx-btn" id="lx-select" aria-pressed="false"><svg aria-hidden="true"><use href="#i-check"/></svg><span data-i18n="lxSelect">ជ្រើសច្រើន</span></button>
                <button type="button" class="btn-secondary lx-btn" id="lx-ask" hidden><svg aria-hidden="true"><use href="#i-search"/></svg><span data-i18n="lxAskShort">សួរ AI អំពីថតនេះ</span></button>
                <label class="lx-sortl"><span data-i18n="lxSort">តម្រៀប</span>
                  <select id="lx-sort"><option value="name" data-i18n="lxSortName">តាមឈ្មោះ</option><option value="created" data-i18n="lxSortCreated">តាមថ្ងៃបង្កើត</option><option value="modified" data-i18n="lxSortModified">តាមថ្ងៃកែប្រែ</option></select></label>
                <button type="button" class="lx-btn lx-icon" id="lx-here-menu" hidden aria-label="ជម្រើសថតនេះ" data-i18n-aria="lxFolderOptions"><svg aria-hidden="true"><use href="#i-more"/></svg></button>
              </div>
              <p class="lx-local muted" id="lx-local" hidden>🔒 <span data-i18n="lxLocalBanner">ថតនេះរក្សាទុកតែក្នុងឧបករណ៍នេះ — ឯកសារខាងក្នុងមិនត្រូវបានធ្វើសមកាលកម្មទេ។</span></p>
              <div class="lx-start" id="lx-start" hidden>
                <p><b data-i18n="lxStartOffer">ចង់បង្កើតថតគំរូសម្រាប់រៀបចំឯកសារទេ?</b> <span class="muted" data-i18n="lxStartOfferNote">ថតទទេប៉ុណ្ណោះ — ឯកសារមិនត្រូវបានផ្លាស់ទីដោយស្វ័យប្រវត្តិទេ។ អាចប្តូរឈ្មោះ ឬលុបបានគ្រប់ពេល។</span></p>
                <button type="button" class="btn-secondary" id="lx-start-yes" data-i18n="lxStartYes">បង្កើតថតគំរូ</button>
                <button type="button" class="link-btn" id="lx-start-no" data-i18n="lxStartNo">ទេ អរគុណ</button>
              </div>
              <div class="lx-sugs" id="lx-sugs" hidden></div>
              <div class="lx-quick" id="lx-quick" hidden></div>
              <ul class="lx-folders grid" id="lx-folders" hidden></ul>
              <input type="file" id="lx-files" multiple hidden>
              <div class="lx-selbar" id="lx-selbar" hidden role="toolbar" aria-label="ឯកសារដែលបានជ្រើស" data-i18n-aria="lxSelBar">
                <b id="lx-selcount"></b>
                <button type="button" class="btn-secondary" id="lx-sel-move" data-i18n="lxMove">ផ្លាស់ទី</button>
                <button type="button" class="btn-secondary" id="lx-sel-copy" data-i18n="lxCopy">ចម្លង</button>
                <button type="button" class="btn-secondary danger" id="lx-sel-delete" data-i18n="libDelete">លុប</button>
                <button type="button" class="link-btn" id="lx-sel-all" data-i18n="lxSelAll">ជ្រើសទាំងអស់</button>
                <button type="button" class="link-btn" id="lx-sel-done" data-i18n="lxDone">រួចរាល់</button>
              </div>
              <p class="lx-empty muted" id="lx-empty" hidden data-i18n="lxEmpty">ថតនេះទទេ។ អូសឯកសារមកទីនេះ ឬចុច «បញ្ចូលឯកសារនៅទីនេះ»។</p>
            </div>
            <ul class="lib-list" id="lib-list"></ul>
            <p class="lib-empty muted" id="lib-empty" hidden data-i18n="libEmpty">មិនទាន់មានឯកសារដែលបានរក្សាទុកទេ។ បញ្ចូល ឬស្កេនឯកសារ ដើម្បីចាប់ផ្តើម។</p>
            <p class="lib-foot muted" id="lib-foot"></p>
          </div>
          <p class="empty-help muted" id="empty-help" data-i18n="emptyHelp">បន្ទាប់មក ប្រើប៊ិចគូសរង្វង់ ឬគូសបន្ទាត់លើអត្ថបទ ដើម្បីទទួលបានសេចក្តីសង្ខេប និងអត្ថន័យ។</p>
          <p class="empty-formats" data-i18n="formats">PDF · Word (.docx, .doc) · ODT · RTF · TXT · រូបថត (JPG, PNG, HEIC, WebP)</p>
          <button class="link-btn" id="btn-gdocs" type="button" data-i18n="googleDocs">បើកពី Google Docs / Drive</button>
          <p class="empty-note" id="empty-finger-hint" hidden data-i18n="fingerHint">គូសដោយម្រាមដៃមួយ · អូស ឬពង្រីកដោយម្រាមដៃពីរ</p>
          <p class="empty-note ios-note" id="ios-install" hidden data-i18n="installIos">ដំឡើងលើ iPhone / iPad៖ ចុចប៊ូតុង ចែករំលែក (Share) រួចជ្រើស «Add to Home Screen»។</p>
        </div>
      </div>
      <button class="back-pill" id="back-pill" type="button" hidden><svg><use href="#i-back"/></svg><span></span></button>
      <div class="loading-doc" id="loading-doc" hidden><span class="spinner"></span><span id="loading-text" data-i18n="openingDoc">កំពុងបើកឯកសារ…</span></div>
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
        <div class="panel-tabs" role="tablist">
          <button type="button" role="tab" id="tab-answers" aria-selected="true"><svg><use href="#i-answers"/></svg><span data-i18n="answers">ចម្លើយ AI</span></button>
          <button type="button" role="tab" id="tab-notes" aria-selected="false"><svg><use href="#i-notes"/></svg><span data-i18n="notesTab">កំណត់ត្រា</span></button>
          <button type="button" role="tab" id="tab-chat" aria-selected="false"><svg><use href="#i-chat"/></svg><span data-i18n="chatTab">សួរ AI</span></button>
        </div>
        <span class="panel-status" id="panel-status"></span>
        <button class="panel-toggle" id="panel-expand" type="button" aria-label="Full screen"><svg><use href="#i-expand"/></svg></button>
      </div>
      <div class="offline-bar" id="offline-bar" hidden><svg><use href="#i-wifi-off"/></svg><span data-i18n="offline">គ្មានអ៊ីនធឺណិត — ចម្លើយ AI ត្រូវការអ៊ីនធឺណិត</span></div>
      <div class="notes" id="notes" hidden>
        <div class="notes-tools" id="notes-tools" role="toolbar">
          <button type="button" data-cmd="bold" aria-label="Bold"><b>B</b></button>
          <button type="button" data-cmd="italic" aria-label="Italic"><i>I</i></button>
          <button type="button" data-cmd="underline" aria-label="Underline"><u>U</u></button>
          <button type="button" data-cmd="insertUnorderedList" aria-label="Bullets">•≡</button>
          <button type="button" data-cmd="insertOrderedList" aria-label="Numbering">1.≡</button>
          <button type="button" data-cmd="undo" aria-label="Undo"><svg><use href="#i-undo"/></svg></button>
          <button type="button" data-cmd="redo" aria-label="Redo"><svg><use href="#i-redo"/></svg></button>
        </div>
        <div class="notes-editor" id="notes-editor" contenteditable="true" spellcheck="false" lang="km" role="textbox" aria-multiline="true" data-i18n-placeholder="notesPlaceholder"></div>
        <div class="notes-actions" id="notes-tools2">
          <button type="button" class="pop-text" data-cmd="export-docx">Word (.docx)</button>
          <button type="button" class="pop-text" data-cmd="export-txt">TXT</button>
          <button type="button" class="pop-text" data-cmd="copy" data-i18n="notesCopy">ចម្លង</button>
          <button type="button" class="pop-text" data-cmd="save" data-i18n="notesSave">រក្សាទុកក្នុងឧបករណ៍</button>
          <button type="button" class="pop-text danger" data-cmd="clear" data-i18n="notesClear">សម្អាត</button>
        </div>
        <div class="notes-foot"><span id="notes-status"></span><button type="button" class="link-btn" id="notes-forget" data-cmd="forget" hidden data-i18n="notesForget">លុបពីឧបករណ៍</button></div>
      </div>
      <div class="chat" id="chat" hidden></div>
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

  <!-- v2.0 calendar (ប្រតិទិន) -->
  <section class="calview" id="calview" hidden aria-labelledby="cal-title">
    <div class="cal-need-lib" id="cal-need-lib" hidden><p id="cal-need-lib-text"></p><button type="button" class="btn-primary" id="cal-enable"></button></div>
    <div class="cal-main" id="cal-main">
      <header class="cal-head">
        <h2 id="cal-title">ប្រតិទិន</h2>
        <div class="cal-nav">
          <button type="button" class="icon-btn" id="cal-prev"><svg><use href="#i-chevron-left"/></svg></button>
          <button type="button" class="btn-secondary cal-todaybtn" id="cal-today">ថ្ងៃនេះ</button>
          <button type="button" class="icon-btn" id="cal-next"><svg><use href="#i-chevron-right"/></svg></button>
          <span class="cal-label" id="cal-label" aria-live="polite"></span>
        </div>
        <div class="seg cal-mode" id="cal-mode" role="group"><button type="button" data-v="month">ខែ</button><button type="button" data-v="week">សប្តាហ៍</button><button type="button" data-v="day">ថ្ងៃ</button><button type="button" data-v="upcoming">ខាងមុខ</button></div>
        <input type="search" class="cal-search" id="cal-search" autocomplete="off" enterkeyhint="search">
        <div class="cal-headbtns">
          <button type="button" class="btn-secondary" id="cal-scan"><svg><use href="#i-cal-scan"/></svg><span id="cal-scan-label">ស្កេនកាលវិភាគ</span></button>
          <button type="button" class="btn-primary" id="cal-add"><svg><use href="#i-plus"/></svg><span id="cal-add-label">បន្ថែម</span></button>
          <button type="button" class="icon-btn" id="cal-menu"><svg><use href="#i-dots"/></svg></button>
        </div>
      </header>
      <div class="cal-grid">
        <div class="cal-body" id="cal-body"></div>
        <aside class="cal-side" id="cal-side"></aside>
      </div>
    </div>
  </section>

  <!-- v2.3 Knowledge Centre (search and ask across the saved library) -->
  <section class="calview kview" id="kview" hidden aria-labelledby="k-title"></section>
  <!-- v3.4 Global Intelligence Centre (ព័ត៌មានប្រចាំថ្ងៃ) -->
  <section class="calview kview nview" id="nview" hidden aria-labelledby="n-title"></section>
  <section class="calview kview wview" id="wview" hidden aria-labelledby="w-title"></section>
  <section class="calview kview wview dview" id="dview" hidden aria-labelledby="d-title-h"></section>

  <!-- v2.0 main navigation (home screen and calendar; the document reader keeps its own toolbar) -->
  <nav class="appnav" id="appnav" aria-label="ChandyDocument">
    <button type="button" data-nav="home" aria-current="page"><svg><use href="#i-home"/></svg><span data-i18n="navHome">ទំព័រដើម</span></button>
    <button type="button" data-nav="news"><svg><use href="#i-news"/></svg><span data-i18n="navNews">ព័ត៌មានប្រចាំថ្ងៃ</span></button>
    <button type="button" data-nav="docs"><svg><use href="#i-library"/></svg><span data-i18n="navDocs">ឯកសារ</span></button>
    <button type="button" data-nav="know"><svg><use href="#i-search"/></svg><span data-i18n="navKnow">ចំណេះដឹង</span></button>
    <button type="button" data-nav="work"><svg><use href="#i-library"/></svg><span data-i18n="navWork">ការងារ</span></button>
    <button type="button" data-nav="calendar"><svg><use href="#i-calendar"/></svg><span data-i18n="navCal">ប្រតិទិន</span></button>
    <button type="button" data-nav="scan"><svg><use href="#i-scan"/></svg><span data-i18n="navScan">ស្កេន</span></button>
    <button type="button" data-nav="chat"><svg><use href="#i-chat"/></svg><span data-i18n="chatTab">សួរ AI</span></button>
    <button type="button" data-nav="notes"><svg><use href="#i-notes"/></svg><span data-i18n="notesTab">កំណត់ត្រា</span></button>
    <button type="button" data-nav="settings"><svg><use href="#i-gear"/></svg><span data-i18n="settings">ការកំណត់</span></button>
  </nav>
</div>

<!-- v2.0 calendar sheets and reminder banner -->
<div class="sheet-backdrop" id="cal-sheet" hidden>
  <div class="sheet cal-sheet" role="dialog" aria-modal="true" aria-label="ប្រតិទិន">
    <button class="icon-btn cal-sheet-x" id="cal-sheet-close" type="button" aria-label="Close"><svg><use href="#i-close"/></svg></button>
    <div id="cal-sheet-body"></div>
  </div>
</div>
<div class="cal-alert" id="cal-alert" role="alert" hidden>
  <svg><use href="#i-calendar"/></svg>
  <div><b id="cal-alert-title"></b><span id="cal-alert-text"></span></div>
  <button type="button" class="btn-primary" id="cal-alert-open"></button>
  <button type="button" class="btn-secondary" id="cal-alert-ok"></button>
</div>

<input type="file" id="file-input" multiple hidden>
<input type="file" id="bulk-files" multiple hidden>
<input type="file" id="bulk-dir" multiple webkitdirectory hidden>

<!-- Settings sheet -->
<div class="sheet-backdrop" id="pen-settings" hidden>
  <div class="sheet pen-sheet" role="dialog" aria-modal="true" aria-labelledby="pen-settings-title">
    <div class="sheet-head">
      <h2 id="pen-settings-title" data-i18n="penSettings">ការកំណត់ប៊ិច</h2>
      <button class="icon-btn" id="pen-settings-close" type="button" aria-label="Close"><svg><use href="#i-close"/></svg></button>
    </div>
    <div id="pen-body"></div>
  </div>
</div>

<div id="print-sheet" aria-hidden="true"></div>
<div class="sheet-backdrop" id="settings" hidden>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title">
    <div class="sheet-head">
      <h2 id="settings-title" data-i18n="settings">ការកំណត់</h2>
      <button class="icon-btn" id="settings-close" type="button" aria-label="Close"><svg><use href="#i-close"/></svg></button>
    </div>
    <div class="set-row"><span data-i18n="language">ភាសា</span>
      <div class="seg" id="set-lang"><button type="button" data-v="km">ខ្មែរ</button><button type="button" data-v="en">English</button></div></div>
    <div class="set-row" id="set-voice-row" hidden><span><span data-i18n="speakVoice">សំឡេងអានឮៗ</span><small id="speak-voices"></small></span>
      <button class="btn-secondary" id="btn-speak-test" type="button" data-i18n="speakTest">សាកល្បង</button></div>
    <div class="set-row"><span data-i18n="theme">ពណ៌ផ្ទៃ</span>
      <div class="seg" id="set-theme"><button type="button" data-v="light" data-i18n="light">ភ្លឺ</button><button type="button" data-v="dark" data-i18n="dark">ងងឹត</button><button type="button" data-v="auto" data-i18n="auto">ស្វ័យប្រវត្តិ</button></div></div>
    <div class="set-row"><span><span data-i18n="fxSetting">បែបផែនរូបភាព</span><small data-i18n="fxHelp">«សាមញ្ញ» លឿនជាងលើឧបករណ៍ចាស់</small></span>
      <div class="seg" id="set-fx"><button type="button" data-v="auto" data-i18n="auto">ស្វ័យប្រវត្តិ</button><button type="button" data-v="full" data-i18n="fxFull">ពេញលេញ</button><button type="button" data-v="lite" data-i18n="fxLite">សាមញ្ញ</button></div></div>
    <div class="set-row"><span data-i18n="answerSize">ទំហំអក្សរចម្លើយ</span>
      <div class="seg" id="set-size"><button type="button" data-v="m">A</button><button type="button" data-v="l">A+</button><button type="button" data-v="xl">A++</button></div></div>
    <div class="set-row"><span><span data-i18n="inputSetting">ការគូស</span><small data-i18n="inputHelp">ម្រាមដៃមួយគូស · ម្រាមដៃពីរអូស/ពង្រីក</small></span>
      <div class="seg seg-wrap" id="set-finger"><button type="button" data-v="auto" data-i18n="auto">ស្វ័យប្រវត្តិ</button><button type="button" data-v="finger" data-i18n="inputFinger">គូសដោយម្រាមដៃ</button><button type="button" data-v="stylus" data-i18n="inputStylus">ប៊ិចតែប៉ុណ្ណោះ</button></div></div>
    <div class="set-row"><span><span data-i18n="penSettings">ការកំណត់ប៊ិច</span><small data-i18n="penSettingsHelp">ភាពរលោង សម្ពាធ ការការពារបាតដៃ របារប៊ិច និងកន្លែងសាកល្បង</small></span>
      <button class="btn-secondary" id="btn-pen-settings" type="button" data-i18n="open">បើក</button></div>
    <div class="set-row set-zoom"><span data-i18n="zoom">ពង្រីក</span>
      <div class="seg" id="set-zoom"><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="fitw" data-i18n="fitWidth">ពេញទទឹង</button><button type="button" data-z="in" aria-label="Zoom in">+</button></div></div>
    <div class="set-group" id="set-library">
      <h3 data-i18n="libSettings">ឯកសារដែលបានរក្សាទុក</h3>
      <p class="muted" id="lib-status"></p>
      <div class="set-row"><span><span data-i18n="ocrSetting">អានស្កេន និងរូបថតនៅលើឧបករណ៍នេះ (OCR)</span><small data-i18n="ocrHelp">ខ្មែរ និងអង់គ្លេស</small></span>
        <div class="seg" id="set-ocr"><button type="button" data-v="off" data-i18n="ocrOff">បិទ</button><button type="button" data-v="on" data-i18n="ocrOn">បើក</button></div></div>
      <div class="set-row"><span><span data-i18n="bkAuto">បម្រុងទុកដោយស្វ័យប្រវត្តិ</span><small id="bk-auto-note"></small></span>
        <div class="seg" id="set-bk"><button type="button" data-v="off" data-i18n="bkOff">បិទ</button><button type="button" data-v="daily" data-i18n="bkDaily">រៀងរាល់ថ្ងៃ</button><button type="button" data-v="weekly" data-i18n="bkWeekly">រៀងរាល់សប្តាហ៍</button></div></div>
      <div class="set-row" id="bk-folder-row" hidden><span><span data-i18n="bkFolder">ថតសម្រាប់ឯកសារបម្រុង</span><small id="bk-folder-name"></small></span>
        <button class="btn-secondary" id="btn-bk-folder" type="button" data-i18n="bkChoose">ជ្រើសរើសថត</button></div>
      <div class="set-row" id="bk-keep-row" hidden><span><span data-i18n="bkKeep">ទុកឯកសារបម្រុងស្វ័យប្រវត្តិចុងក្រោយ</span></span>
        <div class="seg" id="set-bk-keep"><button type="button" data-v="3">3</button><button type="button" data-v="7">7</button><button type="button" data-v="14">14</button></div></div>
      <div class="set-row"><span><span data-i18n="binAuto">សម្អាតធុងសំរាមដោយស្វ័យប្រវត្តិ</span><small id="bin-auto-note"></small></span>
        <div class="seg" id="set-bin"><button type="button" data-v="0" data-i18n="binNever">កុំ</button><button type="button" data-v="30" data-i18n="bin30">30 ថ្ងៃ</button><button type="button" data-v="90" data-i18n="bin90">90 ថ្ងៃ</button></div></div>
      <div class="set-btns">
        <button class="btn-secondary" id="btn-backup" type="button" data-i18n="backupMake">បម្រុងទុក (Backup)</button>
        <button class="btn-secondary" id="btn-restore" type="button" data-i18n="backupRestore">ស្តារពីឯកសារបម្រុង</button>
        <button class="btn-secondary" id="btn-backup-check" type="button" data-i18n="backupCheck">ពិនិត្យឯកសារបម្រុង</button>
        <button class="btn-secondary" id="btn-lib-disable" type="button" data-i18n="libDisable">លុបទិន្នន័យដែលបានរក្សាទុកទាំងអស់</button>
      </div>
    </div>
    <div class="set-group" id="set-2fa" hidden>
      <h3 data-i18n="otpTitle">ការចូលពីរជំហាន</h3>
      <p class="muted" id="otp-status"></p>
      <div class="set-btns">
        <button class="btn-secondary" id="btn-2fa-on" type="button" data-i18n="otpOn" hidden>បើកការចូលពីរជំហាន</button>
        <button class="btn-secondary" id="btn-2fa-renew" type="button" data-i18n="otpRenew" hidden>លេខកូដបម្រុងថ្មី</button>
        <button class="btn-secondary" id="btn-2fa-off" type="button" data-i18n="otpOff" hidden>បិទការចូលពីរជំហាន</button>
      </div>
    </div>
    <div class="set-group" id="set-sec" hidden>
      <h3 data-i18n="secTitle">ប្រវត្តិការចូល និងការប្រើប្រាស់</h3>
      <p class="muted" data-i18n="secHelp">មើលពេលចូល ពាក្យសម្ងាត់ខុស និងឧបករណ៍ដែលកំពុងចូល។</p>
      <div class="set-btns">
        <button class="btn-secondary" id="btn-sec-history" type="button" data-i18n="secView">មើលប្រវត្តិ</button>
        <button class="btn-secondary" id="btn-sec-others" type="button" data-i18n="secOthers">ចាកចេញពីឧបករណ៍ផ្សេងទៀតទាំងអស់</button>
      </div>
    </div>
    <div class="set-group" id="set-claude" hidden></div>
    <div class="set-group" id="set-bio" hidden>
      <h3 data-i18n="bioTitle">ដោះសោដោយស្នាមម្រាមដៃ ឬមុខ</h3>
      <p class="muted" id="bio-status"></p>
      <div class="set-btns">
        <button class="btn-secondary" id="btn-bio-on" type="button" data-i18n="bioOn" hidden>បើកនៅលើឧបករណ៍នេះ</button>
        <button class="btn-secondary" id="btn-bio-off" type="button" data-i18n="bioOff" hidden>បិទនៅលើឧបករណ៍នេះ</button>
      </div>
    </div>
    <div class="set-group">
      <h3 data-i18n="aiSettings">AI (Claude)</h3>
      <p class="muted" id="ai-status" data-i18n="aiNeedsNet">ចម្លើយ AI ត្រូវការអ៊ីនធឺណិត។ ការអាន ការស្កេន កំណត់ត្រា និងឯកសារដែលបានរក្សាទុក ដំណើរការដោយគ្មានអ៊ីនធឺណិត។</p>
      <div class="set-btns"><button class="btn-secondary" id="btn-ai-test" type="button" data-i18n="aiTest">សាកល្បងការភ្ជាប់ AI</button></div>
    </div>
    <div class="set-note" id="usage-note"></div>
    <p class="set-note"><button type="button" class="link-btn" id="btn-hosting" data-i18n="hostingCheck">ពិនិត្យម៉ាស៊ីនមេ (សម្រាប់ការធ្វើសមកាលកម្ម v2.1)</button></p>
    <div class="set-group">
      <div class="set-btns">
        <button class="btn-secondary" id="btn-change-pw" type="button" data-i18n="changePw">ប្តូរពាក្យសម្ងាត់</button>
        <button class="btn-secondary" id="btn-install-help" type="button" data-i18n="installHelp">របៀបដំឡើងលើអេក្រង់ដើម</button>
      </div>
    </div>
    <div class="set-group" id="set-sync" hidden>
      <h3 data-i18n="syncTitle">កម្រិតខ្ពស់៖ បណ្ណាល័យ និងឧបករណ៍</h3>
      <p class="muted" id="sync-status" aria-live="polite"></p>
      <div class="set-btns">
        <button class="btn-secondary" id="btn-sync-now" type="button" data-i18n="syncNow" hidden>ធ្វើសមកាលកម្មឥឡូវ</button>
        <button class="btn-secondary" id="btn-sync-conflicts" type="button" hidden></button>
        <button class="btn-secondary" id="btn-sync-devices" type="button" data-i18n="syncDevices" hidden>ឧបករណ៍</button>
        <button class="btn-secondary" id="btn-sync-diag" type="button" data-i18n="syncDiag">ព័ត៌មានលម្អិតអំពីសមកាលកម្ម</button>
        <button class="btn-secondary" id="btn-keep-all" type="button" hidden></button>
      </div>
      <!-- v3.3: sync starts by itself after sign-in; these are for emergencies only -->
      <details class="sync-adv" id="sync-adv">
        <summary data-i18n="syncAdvanced">កម្រិតខ្ពស់ (សម្រាប់ករណីបន្ទាន់)</summary>
        <p class="muted" data-i18n="syncAdvancedNote">ធម្មតាមិនចាំបាច់ប្រើទេ។</p>
        <div class="set-btns">
          <button class="btn-secondary" id="btn-sync-on" type="button" data-i18n="syncOn" hidden>បើកការធ្វើសមកាលកម្ម</button>
          <button class="btn-secondary" id="btn-sync-join" type="button" data-i18n="syncJoin" hidden>ភ្ជាប់ឧបករណ៍នេះទៅបណ្ណាល័យដែលមានស្រាប់</button>
          <button class="btn-secondary" id="btn-sync-add" type="button" data-i18n="syncAddDevice" hidden>បន្ថែមឧបករណ៍</button>
          <button class="btn-secondary" id="btn-sync-code" type="button" data-i18n="syncRecovery" hidden>លេខកូដស្តារថ្មី</button>
          <button class="btn-secondary" id="btn-sync-check" type="button" data-i18n="syncCheckCode" hidden>ពិនិត្យលេខកូដស្តារ</button>
          <button class="btn-secondary" id="btn-sync-family" type="button" data-i18n="syncFamily" hidden>លេខកូដស្តារសម្រាប់គ្រួសារ</button>
          <button class="btn-secondary" id="btn-sync-rotate" type="button" data-i18n="syncRotate" hidden>ប្តូរសោសមកាលកម្ម</button>
          <button class="btn-secondary" id="btn-sync-off" type="button" data-i18n="syncTurnOff" hidden>បិទលើឧបករណ៍នេះ</button>
        </div>
      </details>
    </div>
    <div class="set-privacy">
      <h3 data-i18n="privacyTitle">ឯកជនភាព</h3>
      <p data-i18n="privacyText">ឯកសារ PDF ត្រូវបានបើក និងដំណើរការលើថេប្លេតនេះផ្ទាល់។ មានតែអត្ថបទដែលអ្នកគូសចំណាំ រូបភាពតំបន់នោះ និងបរិបទតិចតួចប៉ុណ្ណោះ ដែលត្រូវបានផ្ញើទៅ Anthropic (Claude API) សម្រាប់ដំណើរការខាងក្រៅ។ សូមប្រើតែឯកសារដែលមានការអនុញ្ញាតសម្រាប់ដំណើរការ AI ខាងក្រៅប៉ុណ្ណោះ។</p>
    </div>
    <div class="sheet-actions">
      <button class="btn-secondary" id="btn-lock-now" type="button"><svg><use href="#i-lock"/></svg><span data-i18n="lockNow">ចាក់សោឥឡូវ</span></button>
      <button class="btn-danger" id="btn-logout" type="button" data-i18n="logout">ចាកចេញ</button>
    </div>
    <p class="version"><img src="assets/icons/icon.svg" alt="" width="22" height="22"> <b>ChandyDocument</b> · <span data-i18n="appVersion">កំណែកម្មវិធី</span> <b>v<?= htmlspecialchars(APP_VERSION) ?></b></p>
  </div>
</div>

<!-- Arrange photographs into one document -->
<div class="sheet-backdrop" id="arrange" hidden>
  <div class="sheet arrange-sheet" role="dialog" aria-modal="true" aria-labelledby="arrange-title">
    <div class="sheet-head"><h2 id="arrange-title" data-i18n="arrangeTitle">រៀបចំរូបថតជាឯកសារ</h2>
      <button class="icon-btn" id="arrange-close" type="button" aria-label="Close"><svg><use href="#i-close"/></svg></button></div>
    <p class="muted" data-i18n="arrangeHelp">រៀបលំដាប់ទំព័រ បង្វិល ឬដករូបចេញ មុនពេលបើក។</p>
    <ol class="arrange-list" id="arrange-list"></ol>
    <div class="sheet-actions">
      <button class="btn-secondary" id="arrange-add" type="button" data-i18n="arrangeAdd">បន្ថែមរូបថត</button>
      <button class="btn-primary" id="arrange-open" type="button"></button>
    </div>
  </div>
</div>
<input type="file" id="image-add" accept="image/*,.heic,.heif" multiple hidden>
<div class="toast" id="toast" role="status" aria-live="polite" hidden></div>

<input type="file" id="restore-input" accept=".masbackup,application/octet-stream" hidden>
<input type="file" id="backup-check-input" accept=".masbackup,application/octet-stream" hidden>
<!-- Action sheet (document menu) -->
<div class="sheet-backdrop" id="actions" hidden>
  <div class="dialog action-sheet" role="dialog" aria-modal="true" aria-labelledby="actions-title">
    <h2 id="actions-title"></h2>
    <div class="action-list" id="actions-list"></div>
    <div class="dialog-actions"><button class="btn-secondary" id="actions-cancel" type="button" data-i18n="cancel">បោះបង់</button></div>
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
