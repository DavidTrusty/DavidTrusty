import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import type { SpendMode } from '../core/protocol';
import type { Api } from '../engine/phpProviders';
import { useT } from '../i18n';
import { transcribeWav } from '../tools/client';
import { RADIUS, useTheme } from '../theme';
import { Button, Glass, Txt } from '../ui/kit';
import { needsConfirm, parseCommand, type Command } from './commands';
import { listenOnce } from './listenOnce';

/**
 * Voice command sheet. Opens only when the user taps the command button; listens for one phrase,
 * shows what was heard, then runs the command (or asks first when it would end something).
 * In the simulated preview nothing is recorded: the phrase buttons stand in for speech.
 */
export function VoiceCommand({ visible, onClose, onCommand, api, spend, confidential, simulated }: {
  visible: boolean; onClose: () => void; onCommand: (c: Command) => void; api: Api; spend: SpendMode; confidential: boolean; simulated: boolean;
}) {
  const th = useTheme();
  const { t } = useT();
  const [state, setState] = useState<'listening' | 'thinking' | 'heard' | 'unknown' | 'confirm' | 'error'>('listening');
  const [heard, setHeard] = useState('');
  const [pending, setPending] = useState<Command | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  const handle = (text: string) => {
    setHeard(text);
    const c = parseCommand(text);
    if (!c) { setState('unknown'); return; }
    if (needsConfirm(c)) { setPending(c); setState('confirm'); return; }
    onCommand(c); onClose();
  };

  const run = async () => {
    setState('listening'); setHeard(''); setPending(null);
    if (simulated) return;
    const c = new AbortController(); ctrl.current = c;
    try {
      const wav = await listenOnce({ signal: c.signal });
      if (c.signal.aborted) return;
      if (!wav) { setState('unknown'); return; }
      setState('thinking');
      const r = await transcribeWav(api, { spend, confidential }, wav, 'start, stop, pause, ចាប់ផ្តើម, បញ្ឈប់, ផ្អាក, បន្ត', 'auto', c.signal);
      handle(r.text);
    } catch { if (!c.signal.aborted) setState('error'); }
  };

  useEffect(() => {
    if (visible) void run();
    return () => { ctrl.current?.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const close = () => { ctrl.current?.abort(); onClose(); };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <Pressable onPress={close} style={{ flex: 1, backgroundColor: 'rgba(17,19,23,0.45)', justifyContent: 'flex-end', padding: 16 }}>
        <Pressable onPress={() => undefined}>
          <Glass tone="hero" radius={RADIUS.xl} testID="voice-sheet" style={{ padding: 20, gap: 14, alignItems: 'center' }}>
            <Ionicons name={state === 'listening' ? 'mic' : state === 'confirm' ? 'help-circle-outline' : 'chatbubble-ellipses-outline'} size={40} color={th.hero.accent} />
            <Txt testID="voice-state" size={19} weight="semibold" color={th.hero.text} center>
              {state === 'listening' ? t.vc_listening : state === 'thinking' ? t.translating : state === 'confirm' ? t.vc_confirm : state === 'unknown' ? t.vc_unknown : state === 'error' ? t.vc_unknown : ''}
            </Txt>
            {heard ? <Txt testID="voice-heard" size={16} color={th.hero.textDim} center>“{heard}”</Txt> : null}
            {state === 'confirm' && pending ? (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button testID="voice-yes" tone="hero" kind="danger" label={t.vc_yes} onPress={() => { onCommand(pending); onClose(); }} />
                <Button testID="voice-no" tone="hero" kind="ghost" label={t.vc_no} onPress={close} />
              </View>
            ) : (
              <>
                <Txt size={13} color={th.hero.textDim} center>{t.vc_help}</Txt>
                {simulated && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                    {['ចាប់ផ្តើមបកប្រែ', 'បញ្ឈប់ការបកប្រែ', 'បើកការប្រជុំ'].map((p) => (
                      <Button key={p} testID={`voice-sim-${p}`} tone="hero" kind="ghost" label={p} onPress={() => handle(p)} />
                    ))}
                  </View>
                )}
                {(state === 'unknown' || state === 'error') && <Button testID="voice-retry" tone="hero" icon="mic" label={t.vc_button} onPress={() => void run()} />}
              </>
            )}
          </Glass>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
