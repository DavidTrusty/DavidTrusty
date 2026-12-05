/**
 * Where the app is running, and why native Live Media is or is not available (3.5.2).
 *
 * Background: the website can be put on an Android home screen from the browser. It then has the same
 * name and icon as the Android app (APK) but is still the website: no native bridge, so no internal-audio
 * capture, and "Live media" can only listen through the microphone. A phone showing that screen looked like
 * a broken app. The app now says which of the two it is, on the Live media screen and in Diagnostics.
 *
 * Pure functions, unit-tested. Nothing here depends on the phone's maker.
 */
export interface DeviceStatus {
  bridge: number; originOk: boolean;
  manufacturer?: string; brand?: string; model?: string; family?: string; release?: string; sdk?: number;
  versionName?: string; versionCode?: number; webView?: string;
  captureSupported?: boolean; consent?: '' | 'asked' | 'granted' | 'denied' | 'ended'; captureActive?: boolean; serviceRunning?: boolean;
  batteryExempt?: boolean; backgroundRestricted?: boolean; notificationsOn?: boolean; overlay?: boolean; risks?: string[];
}

export type RuntimeKind =
  | 'android-app'            // inside the Khmer Live APK, bridge answering
  | 'android-app-blocked'    // inside the APK, but the bridge refuses this page (its address is not the app's address)
  | 'android-site-installed' // the WEBSITE on the home screen (installed from a browser): looks like the app, is not
  | 'android-browser'        // the website in a browser tab on Android
  | 'ios' | 'desktop';

export interface Runtime { kind: RuntimeKind; android: string; model: string; browser: string }

export function detectRuntime(i: { ua: string; bridge: boolean; bridgeAnswers: boolean; standalone: boolean }): Runtime {
  const ua = i.ua || '';
  const android = /Android\s+([\d.]+)/i.exec(ua)?.[1] ?? '';
  // Chrome hides the model ("K") in its reduced user agent; older browsers and WebView still send it
  const group = /\(([^)]*Android[^)]*)\)/i.exec(ua)?.[1] ?? '';
  const parts = group.split(';').map((x) => x.trim());
  const after = parts.slice(parts.findIndex((x) => /^Android/i.test(x)) + 1)
    .map((x) => x.replace(/\s+Build\/.*$/, '').trim())
    .filter((x) => x && x !== 'K' && !/^wv$/i.test(x) && !/^[a-z]{2}[-_][a-z]{2}$/i.test(x));
  const model = after[0] ?? '';
  const browser = /KhmerLiveAndroid\/([\d.]+)/.exec(ua) ? `Khmer Live app ${/KhmerLiveAndroid\/([\d.]+)/.exec(ua)![1]}`
    : /MiuiBrowser\/([\d.]+)/.exec(ua) ? `Mi Browser ${/MiuiBrowser\/([\d.]+)/.exec(ua)![1]}`
    : /SamsungBrowser\/([\d.]+)/.exec(ua) ? `Samsung Internet ${/SamsungBrowser\/([\d.]+)/.exec(ua)![1]}`
    : /EdgA?\/([\d.]+)/.exec(ua) ? `Edge ${/EdgA?\/([\d.]+)/.exec(ua)![1]}`
    : /Firefox\/([\d.]+)/.exec(ua) ? `Firefox ${/Firefox\/([\d.]+)/.exec(ua)![1]}`
    : /Chrome\/([\d.]+)/.exec(ua) ? `Chrome ${/Chrome\/([\d.]+)/.exec(ua)![1]}` : /Safari\//.test(ua) ? 'Safari' : '';
  const isAndroid = /Android/i.test(ua);
  const kind: RuntimeKind = i.bridge ? (i.bridgeAnswers ? 'android-app' : 'android-app-blocked')
    : isAndroid ? (i.standalone ? 'android-site-installed' : 'android-browser')
    : /iPhone|iPad|iPod/i.test(ua) ? 'ios' : 'desktop';
  return { kind, android, model, browser };
}

/** Why the native internal-audio screen is not what the user gets. '' = it is available. */
export type NoNativeReason = '' | 'website_installed' | 'website_browser' | 'bridge_blocked' | 'android_too_old' | 'not_android';

export function noNativeReason(rt: Runtime, dev: DeviceStatus | null): NoNativeReason {
  if (rt.kind === 'android-app') return dev && dev.captureSupported === false ? 'android_too_old' : '';
  if (rt.kind === 'android-app-blocked') return 'bridge_blocked';
  if (rt.kind === 'android-site-installed') return 'website_installed';
  if (rt.kind === 'android-browser') return 'website_browser';
  return 'not_android';
}

/** True when this is the website on an Android phone: Live media there can only use the microphone. */
export const isAndroidWebsite = (rt: Runtime): boolean => rt.kind === 'android-site-installed' || rt.kind === 'android-browser';

const REASON_TEXT: Record<NoNativeReason, string> = {
  '': 'available',
  website_installed: 'NOT available: this is the WEBSITE on the home screen (installed from a browser), not the Android app. Install the APK from the download page',
  website_browser: 'NOT available: this is the website in a browser. Internal sound needs the Android app (APK)',
  bridge_blocked: 'NOT available: the Android app is open, but this page\'s address is not the address the app is set to, so the app refuses to answer it',
  android_too_old: 'NOT available: internal-audio capture needs Android 10 or newer',
  not_android: 'not applicable on this device (Android app only; on a computer use Live media → Computer)',
};
const RUN_TEXT: Record<RuntimeKind, string> = {
  'android-app': 'Android app (APK)', 'android-app-blocked': 'Android app (APK), bridge refused for this page',
  'android-site-installed': 'WEBSITE installed on the home screen (not the Android app)', 'android-browser': 'website in a browser on Android',
  ios: 'website on iPhone / iPad', desktop: 'website on a computer',
};

export interface DeviceRow { id: string; label: 'dg_dRun' | 'dg_dDevice' | 'dg_dAndroid' | 'dg_dApk' | 'dg_dWeb' | 'dg_dBridge' | 'dg_dWebView' | 'dg_dCapture' | 'dg_dConsent' | 'dg_dService' | 'dg_dBattery' | 'dg_dReason'; value: string; warn?: boolean }

const olderThan = (a: string, b: string): boolean => {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0); }
  return false;
};

/** Rows for Diagnostics → "Device and app". English values (as in the rest of the report), translated labels. */
export function deviceRows(rt: Runtime, dev: DeviceStatus | null, o: { webVersion: string; bridge: number | null; apk?: { name: string; code: number } | null }): DeviceRow[] {
  const reason = noNativeReason(rt, dev);
  const inApp = rt.kind === 'android-app' || rt.kind === 'android-app-blocked';
  const apkName = dev?.versionName ?? o.apk?.name ?? '';
  const apk = inApp ? (apkName ? `${apkName} (${dev?.versionCode ?? o.apk?.code ?? '?'})` : 'installed, version not reported (app older than 3.5.2)') : 'not running in the Android app';
  const mismatch = inApp && apkName && apkName !== o.webVersion;
  const consent = { '': 'not asked since the app was opened', asked: 'the Android dialog is open or was left unanswered', granted: 'allowed', denied: 'NOT allowed (cancelled or refused in the Android dialog)', ended: 'ended by Android or from the notification' }[dev?.consent ?? ''];
  const risks = dev?.risks ?? [];
  const battery = !dev || dev.batteryExempt === undefined ? '–'
    : `${dev.batteryExempt ? 'not restricted (exempt from battery optimisation)' : 'battery optimisation ON'}${dev.backgroundRestricted ? '; BACKGROUND USE RESTRICTED' : ''}${dev.notificationsOn === false ? '; notifications off' : ''}${risks.length ? ` — may stop translation in the background on this ${dev.family ?? ''} system` : ''}`;
  return [
    { id: 'run', label: 'dg_dRun', value: RUN_TEXT[rt.kind], warn: rt.kind === 'android-site-installed' || rt.kind === 'android-app-blocked' },
    { id: 'device', label: 'dg_dDevice', value: dev?.model ? `${dev.manufacturer ?? ''} ${dev.model}${dev.brand && dev.brand.toLowerCase() !== (dev.manufacturer ?? '').toLowerCase() ? ` (${dev.brand})` : ''}`.trim() : rt.model || 'not revealed by the browser' },
    { id: 'android', label: 'dg_dAndroid', value: dev?.release ? `Android ${dev.release} (API ${dev.sdk})` : rt.android ? `Android ${rt.android} (reported by the browser)` : '–' },
    { id: 'apk', label: 'dg_dApk', value: apk, warn: isAndroidWebsite(rt) },
    { id: 'web', label: 'dg_dWeb', value: `${o.webVersion}${mismatch ? (olderThan(o.webVersion, apkName) ? ` — OLDER than the app (${apkName}): upload the matching website ZIP` : ` — newer than the app (${apkName}): update the app`) : ''}`, warn: !!mismatch },
    { id: 'bridge', label: 'dg_dBridge', value: rt.kind === 'android-app' ? `available, version ${o.bridge ?? dev?.bridge ?? '?'}` : rt.kind === 'android-app-blocked' ? 'present but refusing this page (address mismatch)' : 'not present (this is not the Android app)', warn: rt.kind === 'android-app-blocked' },
    { id: 'webview', label: 'dg_dWebView', value: dev?.webView || rt.browser || '–' },
    { id: 'capture', label: 'dg_dCapture', value: reason === '' ? `supported (Android ${dev?.release ?? rt.android}, any maker)` : REASON_TEXT[reason], warn: reason !== '' && reason !== 'not_android' },
    { id: 'consent', label: 'dg_dConsent', value: inApp && dev?.consent !== undefined ? consent : '–', warn: dev?.consent === 'denied' },
    { id: 'service', label: 'dg_dService', value: inApp && dev?.serviceRunning !== undefined ? (dev.serviceRunning ? (dev.captureActive ? 'running, capturing internal sound' : 'running') : 'not running') : '–' },
    { id: 'battery', label: 'dg_dBattery', value: inApp ? battery : '–', warn: risks.length > 0 },
    { id: 'reason', label: 'dg_dReason', value: REASON_TEXT[reason], warn: reason !== '' && reason !== 'not_android' },
  ];
}

/** Which instruction text fits this phone's system ('' = none needed). */
export function adviceKey(dev: DeviceStatus | null): '' | 'rt_adv_xiaomi' | 'rt_adv_oppo' | 'rt_adv_vivo' | 'rt_adv_huawei' | 'rt_adv_transsion' | 'rt_adv_generic' {
  if (!dev?.risks?.length) return '';
  const f = dev.family ?? '';
  return f === 'xiaomi' ? 'rt_adv_xiaomi' : f === 'oppo' ? 'rt_adv_oppo' : f === 'vivo' ? 'rt_adv_vivo' : f === 'huawei' ? 'rt_adv_huawei' : f === 'transsion' ? 'rt_adv_transsion' : 'rt_adv_generic';
}

/** The runtime of this page right now. */
export function currentRuntime(bridge: boolean, bridgeAnswers: boolean): Runtime {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  let standalone = false;
  try { standalone = (typeof matchMedia === 'function' && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: minimal-ui)').matches)) || (nav as { standalone?: boolean } | undefined)?.standalone === true; } catch { /* not a browser */ }
  return detectRuntime({ ua: nav?.userAgent ?? '', bridge, bridgeAnswers, standalone });
}
