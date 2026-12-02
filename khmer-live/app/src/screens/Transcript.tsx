import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import type { Line } from '../engine/TranslatorClient';
import { copyText, exportPdf, exportTxt, shareText, stamp, toText } from '../exporter';
import { useT } from '../i18n';
import { clearHistory, loadHistory, type HistoryItem } from '../store';
import { TOUCH, useTheme } from '../theme';
import { Button, Segmented, Txt } from '../ui/kit';

/** The text of the current session, and (if the user switched it on) the saved history. */
export function Transcript({ lines, historyEnabled, showSource, initial, onClose }: { lines: Line[]; historyEnabled: boolean; showSource: boolean; initial: 'session' | 'saved'; onClose: () => void }) {
  const th = useTheme();
  const { t } = useT();
  const [tab, setTab] = useState<'session' | 'saved'>(initial);
  const [saved, setSaved] = useState<HistoryItem[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => { void loadHistory().then(setSaved); }, []);

  const session: HistoryItem[] = lines.filter((l) => l.done && l.text).map((l) => ({ at: l.at, src: l.src, text: l.text, srcLang: l.srcLang, tgtLang: l.tgtLang }));
  const items = tab === 'session' ? session : saved;
  const text = toText(items, showSource);

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 8 }}>
        <Pressable testID="transcript-close" accessibilityRole="button" accessibilityLabel={t.back} onPress={onClose} style={{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color={th.text} />
        </Pressable>
        <Txt size={26} weight="bold">{t.transcript}</Txt>
      </View>
      <View style={{ paddingHorizontal: 18, gap: 12 }}>
        <Segmented testID="transcript-tab" value={tab} onChange={setTab} options={[{ value: 'session', label: t.thisSession }, { value: 'saved', label: t.saved }]} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button testID="t-copy" kind="ghost" icon="copy-outline" label={copied ? t.copied : t.copy} disabled={!items.length} onPress={() => { void copyText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }} />
          <Button testID="t-share" kind="ghost" icon="share-outline" label={t.share} disabled={!items.length} onPress={() => void shareText(text)} />
          <Button testID="t-txt" kind="ghost" icon="document-outline" label={t.exportTxt} disabled={!items.length} onPress={() => void exportTxt(items, showSource)} />
          <Button testID="t-pdf" kind="ghost" icon="print-outline" label={t.exportPdf} disabled={!items.length} onPress={() => void exportPdf(items, showSource, 'Khmer Live')} />
          {tab === 'saved' && <Button testID="t-clear" kind="danger" icon="trash-outline" label={t.clear} disabled={!saved.length} onPress={() => { void clearHistory().then(() => setSaved([])); }} />}
        </View>
      </View>
      <ScrollView testID="transcript-list" contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 48 }}>
        {!items.length && <Txt color={th.textFaint} center style={{ marginTop: 40 }}>{tab === 'saved' && !historyEnabled ? t.s_historyHint : t.historyEmpty}</Txt>}
        {items.map((i, n) => (
          <View key={`${i.at}-${n}`} style={{ gap: 2 }}>
            <Txt size={12} color={th.textFaint}>{stamp(i.at)}</Txt>
            <Txt size={19} selectable>{i.text}</Txt>
            {showSource && <Txt size={14} color={th.textDim} selectable>{i.src}</Txt>}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
