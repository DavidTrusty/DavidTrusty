import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/** Whether the browser (or the WebView of the native apps) says it is online right now. */
export function isOnlineNow(): boolean {
  return !(Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false);
}

/** Online/offline from the browser (the WebView in the native apps), updated by its online/offline events. */
export function useOnline(): boolean {
  const [on, setOn] = useState(isOnlineNow);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return on;
}
