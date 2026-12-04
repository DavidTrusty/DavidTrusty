import { Ionicons } from '@expo/vector-icons';
import { Component, useState, type ReactNode } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { useT, strings } from '../i18n';
import { unlock } from '../security/lock';
import { RADIUS, hybridTheme, useTheme } from '../theme';
import { Button, Glass, Txt, type IconName } from '../ui/kit';

/** Lock screen: the device's own fingerprint / face / PIN check (see security/lock.ts). */
export function LockScreen({ credential, onUnlocked }: { credential: string; onUnlocked: () => void }) {
  const th = useTheme();
  const { t } = useT();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setFailed(false);
    const ok = await unlock(credential, t.sec_locked);
    setBusy(false);
    if (ok) onUnlocked(); else setFailed(true);
  };
  return (
    <View testID="lock-screen" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 20 }}>
      <View style={{ width: 96, height: 96, borderRadius: 32, backgroundColor: th.hero.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="lock-closed" size={44} color={th.hero.accent} />
      </View>
      <Txt size={22} weight="bold" center>{t.sec_locked}</Txt>
      {failed && <Txt testID="unlock-failed" color={th.danger} center>{t.sec_unlockFailed}</Txt>}
      <Button testID="unlock" icon="finger-print" label={t.sec_unlock} onPress={() => void go()} disabled={busy} />
    </View>
  );
}

/** A short welcome, shown once. Three lines, one button; skippable. */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const th = useTheme();
  const { t } = useT();
  const items: { icon: IconName; text: string }[] = [
    { icon: 'chatbubbles-outline', text: t.ob_1 }, { icon: 'people-outline', text: t.ob_2 },
    { icon: 'play-circle-outline', text: t.ob_3 }, { icon: 'camera-outline', text: t.ob_4 },
  ];
  return (
    <ScrollView testID="onboarding" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 22, gap: 18, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
      <Glass tone="hero" radius={RADIUS.xl} style={{ padding: 22, alignItems: 'center', gap: 10 }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: th.hero.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="language" size={44} color={th.hero.accentText} />
        </View>
        <Txt size={26} weight="bold" color={th.hero.text} center>{t.ob_title}</Txt>
      </Glass>
      {items.map((it) => (
        <View key={it.icon} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: th.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={it.icon} size={24} color={th.accentStrong} />
          </View>
          <Txt size={17} style={{ flex: 1 }}>{it.text}</Txt>
        </View>
      ))}
      <Txt size={14} color={th.textDim}>{t.ob_mic}</Txt>
      <Button testID="onboarding-start" icon="arrow-forward" label={t.ob_start} onPress={onDone} />
    </ScrollView>
  );
}

/** If a screen crashes, show a calm Khmer message instead of a blank page. Documents are untouched. */
export class ErrorBoundary extends Component<{ children: ReactNode; ui: 'km' | 'en' }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  componentDidCatch(e: unknown) { console.error('Khmer Live screen error', e); }
  render() {
    if (!this.state.error) return this.props.children;
    const t = strings[this.props.ui];
    const th = hybridTheme;
    return (
      <View testID="error-screen" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: th.bg }}>
        <Ionicons name="alert-circle-outline" size={56} color={th.accentStrong} />
        <Txt size={22} weight="bold" center color={th.text}>{t.err_title}</Txt>
        <Txt size={16} center color={th.textDim}>{t.err_text}</Txt>
        <Button testID="error-reload" icon="refresh" label={t.err_reload} onPress={() => { if (Platform.OS === 'web') location.reload(); else this.setState({ error: false }); }} />
      </View>
    );
  }
}
