import { useRef, useState, type ComponentRef } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '@/i18n';
import { useApi } from '@/lib/query';
import { useSettings } from '@/lib/settings';
import { MAX_CONTENT_WIDTH, radius, space, useTheme } from '@/theme';
import { Button, Notice, Sheet, Skeleton, Text } from '@/ui';
import { ReceiptImage, type ReceiptModel } from './ReceiptImage';
import { shareReceipt, shareReceiptImage, type ReceiptLayout } from './receipt';

/**
 * "Share receipt": choose a phone-size image (JPG) or a document (PDF). The image preview shown here
 * is exactly what is captured and shared. Content comes from the server's receipt model.
 */
export function ShareReceiptSheet({ paymentId, visible, onClose, pdfLayout = 'a4' }: { paymentId: string; visible: boolean; onClose: () => void; pdfLayout?: ReceiptLayout }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const lang = useSettings((s) => s.language);
  const { width: screen } = useWindowDimensions();
  const { data, error: loadError } = useApi<{ model: ReceiptModel }>(visible ? `/v1/payments/${paymentId}/receipt?format=model&lang=${lang}` : null);
  const shot = useRef<ComponentRef<typeof View>>(null);
  const size = useRef({ width: 0, height: 0 });
  const [busy, setBusy] = useState<'jpg' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const width = Math.min(390, Math.min(screen, MAX_CONTENT_WIDTH) - space.xl * 2);
  const model = data?.model;

  const run = async (kind: 'jpg' | 'pdf') => {
    if (!model) return;
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'jpg') await shareReceiptImage(shot, size.current, model.imageFilename);
      else await shareReceipt(paymentId, lang, pdfLayout);
    } catch (e) {
      setError(e instanceof Error && !(e as any).code ? e.message : errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('share.title')} testID="share-sheet">
      <View style={{ gap: space.sm }}>
        <Button label={t('share.image')} icon="image" disabled={!model} loading={busy === 'jpg'} onPress={() => void run('jpg')} testID="share-jpg" />
        <Text variant="caption" color="textMuted" align="center">{t('share.imageHint')}</Text>
        <Button label={t('share.pdf')} icon="file-text" variant="outline" disabled={!model} loading={busy === 'pdf'} onPress={() => void run('pdf')} testID="share-pdf" />
        <Text variant="caption" color="textMuted" align="center">{t('share.pdfHint')}</Text>
        {error || loadError ? <Notice tone="danger" body={error ?? errorMessage(loadError)} /> : null}
      </View>
      <Text variant="overline" color="textMuted" style={{ marginTop: space.xl, marginBottom: space.sm }}>{t('share.preview')}</Text>
      <View style={{ alignSelf: 'center', borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: theme.color.border, marginBottom: space.md }}>
        {model ? (
          <View ref={shot} collapsable={false} onLayout={(e) => { size.current = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height }; }} testID="share-preview">
            <ReceiptImage model={model} width={width} />
          </View>
        ) : <Skeleton width={width} height={Math.round(width * 1.9)} radius={0} />}
      </View>
    </Sheet>
  );
}
