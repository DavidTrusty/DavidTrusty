import * as Clipboard from 'expo-clipboard';
import { CameraView, scanFromURLAsync, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Linking, Platform, View, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { decodeKhqr } from '@khgopay/core';
import { useConfig } from '@/features/config';
import { payFlow, resetPayFlow, type DecodedSummary } from '@/features/payFlow';
import { errorMessage } from '@/i18n';
import { ApiError, api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { useApi } from '@/lib/query';
import { networkName } from '@/features/format';
import { palette, radius, space, useTheme } from '@/theme';
import { Button, IconButton, NetworkMark, Notice, Row, Sheet, Text } from '@/ui';

/** Ignore the same payload for this long after it was rejected, so a bad code does not spam errors. */
const SAME_CODE_COOLDOWN_MS = 2500;

export default function Scanner() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { config } = useConfig();
  const theme = useTheme();
  const cardsQ = useApi<{ cards: { id: string; network: 'visa' | 'mastercard'; last4: string; isDefault: boolean }[] }>('/v1/cards');
  const payCard = cardsQ.data?.cards.find((c) => c.isDefault) ?? cardsQ.data?.cards[0];
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  const [focused, setFocused] = useState(true);
  const [cameraFailed, setCameraFailed] = useState(false);
  const [rejectedText, setRejectedText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Duplicate-scan prevention: the camera fires many times per second for the same code.
  const busy = useRef(false);
  const lastRejected = useRef<{ data: string; at: number } | null>(null);
  const lab = useApi<{ demoKhqr: { id: string; label: string; description: string; payload: string }[] }>(config?.environment === 'demo' ? '/v1/lab' : null);
  const line = useRef(new Animated.Value(0)).current;
  const frame = Math.min(width, height) * 0.68;

  useFocusEffect(useCallback(() => {
    setFocused(true);
    busy.current = false;
    return () => { setFocused(false); setTorch(false); };
  }, []));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(line, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(line, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [line]);
  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain && permission.status === 'undetermined') void requestPermission();
  }, [permission, requestPermission]);

  const handle = useCallback(async (raw: string) => {
    const data = raw.trim();
    if (busy.current) return;
    if (lastRejected.current && lastRejected.current.data === data && Date.now() - lastRejected.current.at < SAME_CODE_COOLDOWN_MS) return;
    busy.current = true;
    setError(null);
    const reject = (message: string) => {
      lastRejected.current = { data, at: Date.now() };
      setRejectedText(data);
      setCopied(false);
      haptic.warning();
      setError(message);
      busy.current = false;
    };
    // 1. Validate locally first (checksum + structure): instant feedback, works offline.
    const local = decodeKhqr(data);
    if (!local.ok) return reject(t(`scan.errors.QR_${local.error.code}`, { defaultValue: local.error.message }));
    // 2. The server decodes again (authoritative) and checks the recipient.
    setChecking(true);
    try {
      const summary = await api<DecodedSummary>('POST', '/v1/khqr/decode', { payload: data });
      if (summary.recipientVerification.status === 'not_found') return reject(t('scan.errors.UNSUPPORTED_RECIPIENT'));
      haptic.success();
      resetPayFlow();
      payFlow.set({ payload: data, summary });
      router.replace('/pay');
    } catch (e) {
      reject(e instanceof ApiError && e.code.startsWith('QR_') ? t(`scan.errors.${e.code}`, { defaultValue: e.message }) : errorMessage(e));
    } finally {
      setChecking(false);
    }
  }, [t]);

  const pickImage = async () => {
    setError(null);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (res.canceled || !res.assets[0]) return;
    try {
      const found = await scanFromURLAsync(res.assets[0].uri, ['qr']);
      if (!found.length) {
        haptic.warning();
        return setError(t('scan.noQrInImage'));
      }
      await handle(found[0]!.data);
    } catch {
      setError(t('scan.noQrInImage'));
    }
  };

  const granted = !!permission?.granted;
  const denied = !!permission && !permission.granted && !permission.canAskAgain;

  return (
    <View style={{ flex: 1, backgroundColor: palette.obsidian2 }} testID="scanner-screen">
      {granted && focused && !cameraFailed ? (
        <CameraView
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          facing="back"
          autofocus="on"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={checking ? undefined : (r) => void handle(r.data)}
          onMountError={() => setCameraFailed(true)}
        />
      ) : null}

      {/* Viewfinder */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: frame, height: frame }}>
          {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
            <View key={c} style={{ position: 'absolute', width: 38, height: 38, borderColor: palette.white, borderRadius: 4,
              ...(c[0] === 't' ? { top: 0, borderTopWidth: 3 } : { bottom: 0, borderBottomWidth: 3 }), ...(c[1] === 'l' ? { left: 0, borderLeftWidth: 3 } : { right: 0, borderRightWidth: 3 }),
              ...(c === 'tl' ? { borderTopLeftRadius: 18 } : c === 'tr' ? { borderTopRightRadius: 18 } : c === 'bl' ? { borderBottomLeftRadius: 18 } : { borderBottomRightRadius: 18 }) }} />
          ))}
          {granted && !checking ? <Animated.View style={{ position: 'absolute', left: 14, right: 14, height: 2, borderRadius: 1, backgroundColor: palette.lime, transform: [{ translateY: line.interpolate({ inputRange: [0, 1], outputRange: [14, frame - 16] }) }] }} /> : null}
          {checking ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm }}><ActivityIndicator color={palette.white} size="large" /><Text variant="callout" style={{ color: palette.white }}>{t('scan.checking')}</Text></View> : null}
        </View>
        {granted ? <Text variant="callout" style={{ color: 'rgba(255,255,255,0.92)', marginTop: space.xl }}>{t('scan.hint')}</Text> : null}
      </View>

      {/* Top bar */}
      <View style={{ position: 'absolute', top: insets.top + space.sm, left: space.lg, right: space.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton name="x" tone="onDark" label={t('common.close')} onPress={() => router.back()} testID="scanner-close" />
        <Text variant="h3" style={{ color: palette.white }}>{t('scan.title')}</Text>
        {granted && Platform.OS !== 'web' ? <IconButton name={torch ? 'zap-off' : 'zap'} tone="onDark" label={torch ? t('scan.torchOff') : t('scan.torchOn')} onPress={() => setTorch((v) => !v)} testID="scanner-torch" /> : <View style={{ width: 44 }} />}
      </View>

      {/* Permission states */}
      {permission && !granted ? (
        <View style={{ position: 'absolute', left: space.xl, right: space.xl, top: '24%', backgroundColor: 'rgba(16,19,25,0.94)', borderRadius: radius.xl, padding: space.xl, gap: space.md }} testID="scanner-permission">
          <Text variant="h2" style={{ color: palette.white }}>{t('scan.permissionTitle')}</Text>
          <Text variant="callout" style={{ color: 'rgba(255,255,255,0.86)' }}>{denied ? t('scan.permissionDenied') : t('scan.permissionBody')}</Text>
          {denied ? (Platform.OS !== 'web' ? <Button label={t('scan.openSettings')} variant="lime" onPress={() => void Linking.openSettings()} /> : null) : <Button label={t('scan.allow')} variant="lime" onPress={() => void requestPermission()} testID="scanner-allow" />}
        </View>
      ) : null}
      {cameraFailed ? <View style={{ position: 'absolute', left: space.xl, right: space.xl, top: '30%' }}><Notice tone="warning" body={t('scan.cameraUnavailable')} /></View> : null}

      {/* Bottom sheet: which card will pay, plus photo import and demo codes */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, gap: space.md }}>
        {error ? (
          <View testID="scanner-error" style={{ marginHorizontal: space.lg, backgroundColor: palette.white, borderRadius: radius.lg, padding: space.md, gap: 2 }} accessibilityRole="alert">
            <Text variant="callout" weight="semibold" style={{ color: palette.red600 }}>{t('scan.invalidTitle')}</Text>
            <Text variant="caption" style={{ color: palette.navy800 }}>{error}</Text>
            {config?.environment === 'demo' && rejectedText ? (
              <View style={{ marginTop: space.sm, gap: 4 }}>
                <Button label={copied ? t('common.copied') : t('scan.copyScanned')} icon={copied ? 'check' : 'copy'} size="md" variant="secondary" testID="scanner-copy" onPress={() => void Clipboard.setStringAsync(rejectedText).then(() => setCopied(true))} />
                <Text variant="caption" style={{ color: palette.gray600 }}>{t('scan.copyScannedHint')}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        <View style={{ backgroundColor: theme.color.surface, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: insets.bottom + space.lg, gap: space.lg }}>
          <View style={{ width: 38, height: 5, borderRadius: 3, backgroundColor: theme.color.border, alignSelf: 'center' }} />
          {payCard ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }} testID="scanner-paying-with">
              <View style={{ width: 52, height: 34, borderRadius: 7, backgroundColor: payCard.network === 'visa' ? palette.obsidian : palette.midnight, alignItems: 'center', justifyContent: 'center' }}><NetworkMark network={payCard.network} size={18} /></View>
              <View style={{ flex: 1 }}>
                <Text variant="caption" color="textMuted">{t('home.payingWith')}</Text>
                <Text variant="callout" weight="bold">{networkName(payCard.network)} •••• {payCard.last4}</Text>
              </View>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}><Button label={t('scan.gallery')} icon="image" variant="outline" size="md" onPress={() => void pickImage()} testID="scanner-gallery" /></View>
            {config?.environment === 'demo' ? <View style={{ flex: 1 }}><Button label={t('scan.enterCode')} icon="grid" variant="outline" size="md" onPress={() => setDemoOpen(true)} testID="scanner-demo" /></View> : null}
          </View>
        </View>
      </View>

      <Sheet visible={demoOpen} onClose={() => setDemoOpen(false)} title={t('scan.demoCodes')} testID="demo-codes-sheet">
        <Text variant="caption" color="textMuted" style={{ marginBottom: space.sm }}>{t('scan.demoCodesBody')}</Text>
        {(lab.data?.demoKhqr ?? []).map((d, i, a) => (
          <Row key={d.id} testID={`demo-code-${d.id}`} icon="grid" title={d.label} subtitle={d.description} last={i === a.length - 1} onPress={() => { setDemoOpen(false); void handle(d.payload); }} />
        ))}
      </Sheet>
    </View>
  );
}
