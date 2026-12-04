import { useEffect, useRef, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import type { Line } from '../engine/TranslatorClient';
import { langLabel, useT } from '../i18n';
import { useTheme } from '../theme';
import { Txt } from './kit';

/** Live translated subtitles: the newest sentence is large and bright, older ones fade upward. */
export function Subtitles({ lines, liveSrc, scale, showSource, emptyText, big, testID }: { lines: Line[]; liveSrc: string; scale: number; showSource: boolean; emptyText: string; big?: boolean; testID?: string }) {
  const th = useTheme();
  const { t, ui } = useT();
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const base = (big ? 34 : 24) * scale;
  const shown = lines.slice(big ? -14 : -8);
  const last = shown.length - 1;

  useEffect(() => { ref.current?.scrollToEnd({ animated: true }); }, [lines, liveSrc]);

  if (!shown.length && !liveSrc) {
    return (
      <View testID={testID} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 }}>
        <Txt size={18 * Math.min(scale, 1.3)} color={th.textFaint} center>{emptyText}</Txt>
      </View>
    );
  }
  return (
    <ScrollView
      ref={ref}
      testID={testID}
      style={{ flex: 1 }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', paddingVertical: 8, gap: 10 }}
      onContentSizeChange={() => ref.current?.scrollToEnd({ animated: false })}
      showsVerticalScrollIndicator={false}
    >
      {shown.map((l, i) => {
        const newest = i === last;
        const conv = l.tgtLang !== 'km'; // conversation mode: the Khmer speaker's words, translated for the other person
        return (
          <View key={l.id} testID={newest ? 'subtitle-latest' : undefined} style={{ opacity: newest ? 1 : Math.max(0.35, 0.75 - (last - i) * 0.1) }}>
            {conv && <Txt size={13} weight="semibold" color={th.accentStrong}>{langLabel(l.tgtLang, ui)}</Txt>}
            {l.failed ? (
              <Txt size={base * 0.7} color={th.warn}>{l.src}  ({t.failedLine})</Txt>
            ) : (
              <Txt size={newest ? base : base * 0.82} weight={newest ? 'semibold' : 'regular'} color={conv ? th.accentStrong : th.text} selectable>
                {l.text}{!l.done ? ' …' : ''}
              </Txt>
            )}
            {showSource && !l.failed && <Txt size={Math.max(13, base * 0.5)} color={th.textFaint} selectable>{l.src}</Txt>}
            {l.skipped && <Txt size={12} color={th.warn}>{t.notSpoken}</Txt>}
          </View>
        );
      })}
      {!!liveSrc && showSource && <Txt size={Math.max(13, base * 0.5)} color={th.textFaint} numberOfLines={2}>{liveSrc}</Txt>}
    </ScrollView>
  );
}
