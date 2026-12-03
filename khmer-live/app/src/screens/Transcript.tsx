import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { Line } from '../engine/TranslatorClient';
import { copyText, exportPdf, exportTxt, shareText, stamp, toText } from '../exporter';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import { Button, ScreenHeader, Txt } from '../ui/kit';

/** The text of the session that is running (or just ended). Saved documents live in the library. */
export function Transcript({ lines, showSource, onClose }: { lines: Line[]; showSource: boolean; onClose: () => void }) {
  const th = useTheme();
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  const items = lines.filter((l) => l.done && l.text).map((l) => ({ at: l.at, src: l.src, text: l.text, srcLang: l.srcLang, tgtLang: l.tgtLang }));
  const text = toText(items, showSource);
  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={t.transcript} onBack={onClose} testID="transcript-close" />
      <View style={{ paddingHorizontal: 18, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button testID="t-copy" kind="ghost" icon="copy-outline" label={copied ? t.copied : t.copy} disabled={!items.length} onPress={() => { void copyText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }} />
        <Button testID="t-share" kind="ghost" icon="share-outline" label={t.share} disabled={!items.length} onPress={() => void shareText(text)} />
        <Button testID="t-txt" kind="ghost" icon="document-outline" label={t.exportTxt} disabled={!items.length} onPress={() => void exportTxt(items, showSource)} />
        <Button testID="t-pdf" kind="ghost" icon="print-outline" label={t.exportPdf} disabled={!items.length} onPress={() => void exportPdf(items, showSource, 'Khmer Live')} />
      </View>
      <ScrollView testID="transcript-list" contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 48 }}>
        {!items.length && <Txt color={th.textFaint} center style={{ marginTop: 40 }}>{t.historyEmpty}</Txt>}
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
