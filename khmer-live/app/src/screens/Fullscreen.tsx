import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import type { Snapshot } from '../engine/TranslatorClient';
import { useT } from '../i18n';
import type { AppSettings } from '../store';
import { TOUCH, useTheme } from '../theme';
import { Txt } from '../ui/kit';
import { Subtitles } from '../ui/Subtitles';

/** Subtitles only, as large as the screen allows: for tablets on a table or a stand. */
export function Fullscreen({ snap, settings, onClose, onToggle }: { snap: Snapshot; settings: AppSettings; onClose: () => void; onToggle: () => void }) {
  const th = useTheme();
  const { t } = useT();
  const on = snap.phase !== 'off';
  return (
    <View style={{ flex: 1, padding: 24, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Pressable testID="fullscreen-close" accessibilityRole="button" accessibilityLabel={t.close} onPress={onClose} style={{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="contract" size={24} color={th.text} />
        </Pressable>
        <Txt size={16} weight="semibold" color={on ? th.accentStrong : th.textDim} style={{ flex: 1 }}>
          {snap.phase === 'translating' ? t.translating : snap.phase === 'listening' ? t.listening : snap.phase === 'paused' ? t.paused : snap.phase === 'off' ? t.ready : t.reconnecting}
        </Txt>
        <Pressable testID="fullscreen-toggle" accessibilityRole="button" accessibilityLabel={on ? t.stop : t.start} onPress={onToggle} style={{ minHeight: TOUCH, paddingHorizontal: 20, borderRadius: TOUCH / 2, backgroundColor: on ? th.danger : th.accent, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name={on ? 'stop' : 'mic'} size={22} color={on ? '#FFFFFF' : th.accentText} />
          <Txt size={16} weight="semibold" color={on ? '#FFFFFF' : th.accentText}>{on ? t.stop : t.start}</Txt>
        </Pressable>
      </View>
      <Subtitles testID="fullscreen-subtitles" lines={snap.lines} liveSrc={snap.liveSrc} scale={settings.textSize} showSource={settings.showSource} emptyText={on ? t.subtitlesListening : t.subtitlesEmpty} big />
    </View>
  );
}
