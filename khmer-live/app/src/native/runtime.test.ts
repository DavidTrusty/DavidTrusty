import { describe, expect, it } from 'vitest';
import { adviceKey, detectRuntime, deviceRows, isAndroidWebsite, noNativeReason, type DeviceStatus } from './runtime';

const XIAOMI_CHROME = 'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const XIAOMI_MI = 'Mozilla/5.0 (Linux; U; Android 13; en-us; 23073RPBFG Build/TKQ1.221114.001) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/112.0.5615.136 Mobile Safari/537.36 XiaoMi/MiuiBrowser/14.4.0-gn';
const APP = 'Mozilla/5.0 (Linux; Android 14; 23073RPBFG Build/UKQ1; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Safari/537.36 KhmerLiveAndroid/3.5.2';
const dev = (o: Partial<DeviceStatus> = {}): DeviceStatus => ({ bridge: 5, originOk: true, manufacturer: 'Xiaomi', brand: 'Redmi', model: '23073RPBFG', family: 'xiaomi', release: '14', sdk: 34, versionName: '3.5.2', versionCode: 30502, webView: 'com.google.android.webview 131', captureSupported: true, consent: '', captureActive: false, serviceRunning: false, batteryExempt: true, backgroundRestricted: false, notificationsOn: true, overlay: false, risks: [], ...o });
const row = (rows: ReturnType<typeof deviceRows>, id: string) => rows.find((r) => r.id === id)!;

describe('where the app runs (3.5.2)', () => {
  it('the website on an Android home screen is NOT the Android app, whatever the phone', () => {
    const pwa = detectRuntime({ ua: XIAOMI_CHROME, bridge: false, bridgeAnswers: false, standalone: true });
    expect(pwa).toMatchObject({ kind: 'android-site-installed', android: '14', model: '' });
    expect(isAndroidWebsite(pwa)).toBe(true); expect(noNativeReason(pwa, null)).toBe('website_installed');
    const tab = detectRuntime({ ua: XIAOMI_MI, bridge: false, bridgeAnswers: false, standalone: false });
    expect(tab).toMatchObject({ kind: 'android-browser', android: '13', model: '23073RPBFG', browser: 'Mi Browser 14.4.0' });
    expect(noNativeReason(tab, null)).toBe('website_browser');
    for (const ua of [XIAOMI_CHROME.replace('K)', 'SM-F946B)'), XIAOMI_CHROME.replace('K)', 'Pixel 8)'), XIAOMI_CHROME.replace('K)', 'CPH2581)')])
      expect(detectRuntime({ ua, bridge: false, bridgeAnswers: false, standalone: true }).kind).toBe('android-site-installed');
  });

  it('inside the APK the native screen is available on every maker; only the Android version can rule it out', () => {
    const rt = detectRuntime({ ua: APP, bridge: true, bridgeAnswers: true, standalone: false });
    expect(rt).toMatchObject({ kind: 'android-app', browser: 'Khmer Live app 3.5.2' });
    for (const family of ['xiaomi', 'samsung', 'oppo', 'vivo', 'google', 'other']) expect(noNativeReason(rt, dev({ family }))).toBe('');
    expect(noNativeReason(rt, null)).toBe(''); // an app older than 3.5.2 has no device status: still available
    expect(noNativeReason(rt, dev({ captureSupported: false, sdk: 28 }))).toBe('android_too_old');
    expect(noNativeReason(detectRuntime({ ua: APP, bridge: true, bridgeAnswers: false, standalone: false }), null)).toBe('bridge_blocked');
    expect(detectRuntime({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36', bridge: false, bridgeAnswers: false, standalone: false }).kind).toBe('desktop');
    expect(detectRuntime({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1', bridge: false, bridgeAnswers: false, standalone: true }).kind).toBe('ios');
  });

  it('Diagnostics rows say what this is and why native Live media is missing', () => {
    const pwa = deviceRows(detectRuntime({ ua: XIAOMI_CHROME, bridge: false, bridgeAnswers: false, standalone: true }), null, { webVersion: '3.5.2', bridge: null });
    expect(row(pwa, 'run')).toMatchObject({ warn: true }); expect(row(pwa, 'run').value).toMatch(/WEBSITE installed on the home screen/);
    expect(row(pwa, 'apk').value).toBe('not running in the Android app'); expect(row(pwa, 'bridge').value).toMatch(/not present/);
    expect(row(pwa, 'reason').value).toMatch(/Install the APK/); expect(row(pwa, 'reason').warn).toBe(true);
    expect(row(pwa, 'android').value).toBe('Android 14 (reported by the browser)'); expect(row(pwa, 'device').value).toBe('not revealed by the browser');

    const rt = detectRuntime({ ua: APP, bridge: true, bridgeAnswers: true, standalone: false });
    const app = deviceRows(rt, dev({ consent: 'denied', batteryExempt: false, risks: ['battery_optimised'] }), { webVersion: '3.4.0', bridge: 5 });
    expect(row(app, 'run').value).toBe('Android app (APK)'); expect(row(app, 'device').value).toBe('Xiaomi 23073RPBFG (Redmi)');
    expect(row(app, 'android').value).toBe('Android 14 (API 34)'); expect(row(app, 'apk').value).toBe('3.5.2 (30502)');
    expect(row(app, 'web').value).toMatch(/3\.4\.0 — OLDER than the app \(3\.5\.2\)/); expect(row(app, 'web').warn).toBe(true);
    expect(row(app, 'bridge').value).toBe('available, version 5'); expect(row(app, 'capture').value).toMatch(/supported \(Android 14, any maker\)/);
    expect(row(app, 'consent')).toMatchObject({ warn: true }); expect(row(app, 'consent').value).toMatch(/NOT allowed/);
    expect(row(app, 'battery').value).toMatch(/battery optimisation ON.*xiaomi/); expect(row(app, 'battery').warn).toBe(true);
    expect(row(app, 'reason').value).toBe('available');
    // no secrets, ever
    expect(JSON.stringify([...pwa, ...app])).not.toMatch(/token|api[_-]?key|Bearer/i);
  });

  it('battery instructions follow the system family and appear only when something was found', () => {
    expect(adviceKey(dev())).toBe(''); expect(adviceKey(null)).toBe('');
    expect(adviceKey(dev({ risks: ['battery_optimised'] }))).toBe('rt_adv_xiaomi');
    expect(adviceKey(dev({ family: 'oppo', risks: ['battery_optimised'] }))).toBe('rt_adv_oppo');
    expect(adviceKey(dev({ family: 'vivo', risks: ['x'] }))).toBe('rt_adv_vivo');
    expect(adviceKey(dev({ family: 'samsung', risks: ['background_restricted'] }))).toBe('rt_adv_generic');
  });
});
