import { native } from '../native/bridge';

/**
 * A readable default name for this device, sent once when signing in (`auth.php` {device}) and
 * when a pre-3.0 token is upgraded. The user can rename it in Sync settings. It is a hint for the
 * person, not an identifier: the server keeps its own random device id.
 */
export function deviceLabel(ua: string = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? ''): string {
  const app = native.available ? 'Khmer Live app' : '';
  // Android browsers still send the model in most cases: "Android 14; SM-S921B)"
  const model = /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?\)/.exec(ua)?.[1]?.trim();
  let os = '';
  if (/Android/.test(ua)) os = model && model !== 'K' ? model : 'Android';
  else if (/iPhone/.test(ua)) os = 'iPhone';
  else if (/iPad/.test(ua)) os = 'iPad';
  else if (/Windows/.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/.test(ua)) os = 'Mac';
  else if (/Linux/.test(ua)) os = 'Linux';
  const browser = app || (/SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Edg\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '');
  return [os, browser].filter(Boolean).join(' · ').slice(0, 60);
}
