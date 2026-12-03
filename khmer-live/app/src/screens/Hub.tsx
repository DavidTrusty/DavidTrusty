import { Ionicons } from '@expo/vector-icons';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useT } from '../i18n';
import { TOUCH, useTheme } from '../theme';
import { Button, Txt, type IconName } from '../ui/kit';

export type Section = 'conversation' | 'meeting' | 'media' | 'library';

/** The home screen: four large doors, nothing else. */
export function Hub({ open, onSettings, unfinished, onContinue, onFinish }: { open: (s: Section) => void; onSettings: () => void; unfinished: string | null; onContinue: () => void; onFinish: () => void }) {
  const th = useTheme();
  const { t } = useT();
  const { width } = useWindowDimensions();
  const two = width >= 700; // tablets: two columns
  const cards: { id: Section; icon: IconName; title: string; hint: string; color: string }[] = [
    { id: 'conversation', icon: 'chatbubbles', title: t.hubConversation, hint: t.hubConversationHint, color: th.accent },
    { id: 'meeting', icon: 'people', title: t.hubMeeting, hint: t.hubMeetingHint, color: th.turquoise },
    { id: 'media', icon: 'tv', title: t.hubMedia, hint: t.hubMediaHint, color: th.accent },
    { id: 'library', icon: 'folder-open', title: t.hubDocs, hint: t.hubDocsHint, color: th.turquoise },
  ];
  return (
    <View style={{ flex: 1, maxWidth: 900, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
          <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: th.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="language" size={24} color={th.accentText} />
          </View>
          <Txt size={24} weight="bold" testID="app-name" numberOfLines={1}>Khmer Live</Txt>
        </View>
        <Pressable testID="open-settings" accessibilityRole="button" accessibilityLabel={t.settings} onPress={onSettings} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: TOUCH, paddingHorizontal: 14, borderRadius: 16, backgroundColor: th.surface, borderWidth: 1, borderColor: th.border, opacity: pressed ? 0.7 : 1 })}>
          <Ionicons name="settings-outline" size={22} color={th.text} />
          <Txt size={16} weight="medium">{t.settings}</Txt>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 14, flexDirection: two ? 'row' : 'column', flexWrap: two ? 'wrap' : 'nowrap' }}>
        {unfinished && (
          <View testID="unfinished" style={{ width: '100%', backgroundColor: th.warnSoft, borderRadius: 18, padding: 14, gap: 10 }}>
            <Txt size={16} weight="semibold" color={th.warn}>{t.unfinished}: {unfinished}</Txt>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button testID="unfinished-continue" label={t.continueMeeting} icon="play" onPress={onContinue} />
              <Button testID="unfinished-finish" kind="ghost" label={t.finishMeeting} icon="checkmark" onPress={onFinish} />
            </View>
          </View>
        )}
        {cards.map((c) => (
          <Pressable
            key={c.id}
            testID={`hub-${c.id}`}
            accessibilityRole="button"
            accessibilityLabel={c.title}
            onPress={() => open(c.id)}
            style={({ pressed }) => ({
              width: two ? '48.5%' : '100%', minHeight: two ? 190 : 118, flexDirection: two ? 'column' : 'row', alignItems: two ? 'flex-start' : 'center', gap: 16,
              backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, borderRadius: 24, padding: 18, opacity: pressed ? 0.75 : 1,
            })}
          >
            <View style={{ width: 68, height: 68, borderRadius: 20, backgroundColor: c.color, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={c.icon} size={36} color={th.accentText} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt size={24} weight="bold">{c.title}</Txt>
              <Txt size={15} color={th.textDim}>{c.hint}</Txt>
            </View>
            {!two && <Ionicons name="chevron-forward" size={26} color={th.textFaint} />}
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
