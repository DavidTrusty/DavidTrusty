import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Animated, Pressable, ScrollView, TextInput, View } from 'react-native';
import type { SpendMode } from '../core/protocol';
import { GLOSSARY_KEEP_CHARS } from '../core/glossary';
import type { Snapshot } from '../engine/TranslatorClient';
import { PARTNER_LANGS, langLabel, useT } from '../i18n';
import { FIXED_SERVER, clearToken, getToken, login, type AppSettings } from '../store';
import { TOUCH, font, useTheme } from '../theme';
import { VoiceBoostPicker } from './VoiceBoostPicker';
import { VoiceMatchPicker } from './VoiceMatchPicker';
import { Button, Label, Section, Segmented, Stepper, ToggleRow, Txt } from '../ui/kit';
import { useShake } from '../ui/motion';

export function Settings({ settings, update, snap, onClose, onOpenHistory, onOpenUsage, onOpenDeviceTest, setInput, ceiling, onPreviewVoice, onOpenCompare }: { onPreviewVoice?: () => void; onOpenCompare?: () => void; settings: AppSettings; update: (p: Partial<AppSettings>) => void; snap: Snapshot; onClose: () => void; onOpenHistory: () => void; onOpenUsage: () => void; onOpenDeviceTest: () => void; setInput: (id: string) => void; ceiling: SpendMode | null }) {
  const th = useTheme();
  const { t, ui } = useT();
  const [url, setUrl] = useState(settings.serverUrl);
  const [code, setCode] = useState('');
  const [conn, setConn] = useState<'unknown' | 'ok' | 'none' | 'failed' | 'busy'>('unknown');
  const [shakeX, shake] = useShake();

  useEffect(() => { void getToken().then((tok) => setConn(tok ? 'ok' : 'none')); }, []);

  const connect = async () => {
    setConn('busy');
    if (!FIXED_SERVER) update({ serverUrl: url.trim() });
    const ok = await login(url, code);
    setConn(ok ? 'ok' : 'failed');
    if (!ok) shake();
    setCode('');
  };

  const input = { minHeight: TOUCH, borderRadius: 16, borderWidth: 1, borderColor: th.border, backgroundColor: th.prism ? (th.dark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.82)') : th.bg, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const inputs = snap.route?.inputs ?? [];
  const rank = { free: 0, automatic: 1, premium: 2 } as const;
  const allowed = (m: SpendMode) => !ceiling || rank[m] <= rank[ceiling];

  return (
    <View style={{ flex: 1, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 8 }}>
        <Pressable testID="settings-close" accessibilityRole="button" accessibilityLabel={t.back} onPress={onClose} style={{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color={th.text} />
        </Pressable>
        <Txt size={26} weight="bold">{t.settings}</Txt>
      </View>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 22, paddingBottom: 48 }}>
        <Section title={t.s_spend}>
          <Segmented<SpendMode>
            testID="spend"
            value={settings.spend}
            onChange={(spend) => { if (allowed(spend)) update({ spend }); }}
            options={[{ value: 'free', label: t.s_spendFree, icon: 'shield-checkmark-outline' }, { value: 'automatic', label: t.s_spendAuto }, { value: 'premium', label: t.s_spendPremium }]}
          />
          <Txt testID="spend-hint" size={13} color={th.textDim}>{settings.spend === 'free' ? t.s_spendFreeHint : settings.spend === 'automatic' ? t.s_spendAutoHint : t.s_spendPremiumHint}</Txt>
          {ceiling && ceiling !== 'premium' && <Txt testID="spend-locked" size={12} color={th.textFaint}>{t.s_spendLocked}: {ceiling === 'free' ? t.s_spendFree : `${t.s_spendFree}, ${t.s_spendAuto}`}</Txt>}
          <Label>{t.s_pace}</Label>
          <Segmented testID="pace" value={settings.pace} onChange={(pace) => update({ pace })} options={[{ value: 'fast', label: t.s_paceFast }, { value: 'balanced', label: t.s_paceBalanced }, { value: 'saver', label: t.s_paceSaver }]} />
          <Txt size={12} color={th.textFaint}>{t.s_paceHint}</Txt>
          <Button testID="usage-open" kind="ghost" icon="speedometer-outline" label={t.viewUsage} onPress={onOpenUsage} />
        </Section>

        <Section title={t.s_voice}>
          <Segmented testID="voice" value={settings.voice} onChange={(voice) => update({ voice })} options={[{ value: 'female', label: t.s_female, icon: 'woman-outline' }, { value: 'male', label: t.s_male, icon: 'man-outline' }]} />
          {onPreviewVoice && <Button testID="voice-preview" kind="ghost" icon="play" label={t.s_voiceTest} onPress={onPreviewVoice} />}
          {onOpenCompare && <Button testID="voice-compare" kind="ghost" icon="git-compare-outline" label={t.cmp_open} onPress={onOpenCompare} />}
          <Label>{t.s_speed}</Label>
          <Stepper testID="rate" value={settings.rate} min={0.7} max={1.5} step={0.1} format={pct} onChange={(rate) => update({ rate })} />
          <Label>{t.s_volume}</Label>
          <Stepper testID="volume" value={settings.volume} min={0.2} max={1.5} step={0.1} format={pct} onChange={(volume) => update({ volume })} />
          <VoiceBoostPicker value={settings.voiceBoost} onChange={(voiceBoost) => update({ voiceBoost })} />
          <VoiceMatchPicker value={settings.voiceMatch} engine={settings.liveEngine} onChange={(voiceMatch) => update({ voiceMatch })} />
          <ToggleRow testID="speak" label={t.s_speak} hint={t.s_speakHint} value={settings.speak} onChange={(speak) => update({ speak })} />
        </Section>

        <Section title={t.s_translation}>
          <Segmented testID="register" value={settings.register} onChange={(register) => update({ register })} options={[{ value: 'everyday', label: t.s_everyday }, { value: 'formal', label: t.s_formal }, { value: 'casual', label: t.s_casual }, { value: 'literal', label: t.s_literal }]} />
          <Label>{t.s_partner}</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {['auto', ...PARTNER_LANGS].map((c) => {
              const on = settings.partnerLang === c;
              return (
                <Pressable key={c} testID={`partner-${c}`} onPress={() => update({ partnerLang: c })} style={{ minHeight: 48, paddingHorizontal: 16, borderRadius: 24, justifyContent: 'center', backgroundColor: on ? th.accent : th.raised }}>
                  <Txt size={16} weight={on ? 'semibold' : 'medium'} color={on ? th.accentText : th.text}>{c === 'auto' ? t.auto : langLabel(c, ui)}</Txt>
                </Pressable>
              );
            })}
          </View>
          <ToggleRow testID="confidential" label={t.s_confidential} hint={t.s_confidentialHint} value={settings.confidential} onChange={(confidential) => update({ confidential })} />
          <ToggleRow testID="catchup" label={t.s_catchUp} hint={t.s_catchUpHint} value={settings.catchUp} onChange={(catchUp) => update({ catchUp })} />
        </Section>

        <Section title={t.s_subtitles}>
          <Label>{t.s_textSize}</Label>
          <Stepper testID="textsize" value={settings.textSize} min={0.8} max={2} step={0.1} format={pct} onChange={(textSize) => update({ textSize })} />
          <Txt size={24 * settings.textSize} weight="semibold">សួស្តី ពិភពលោក</Txt>
          <ToggleRow testID="showsource" label={t.s_showSource} value={settings.showSource} onChange={(showSource) => update({ showSource })} />
        </Section>

        {inputs.length > 0 && (
          <Section title={t.s_mic}>
            <Txt size={13} color={th.textFaint}>{t.s_micHint}</Txt>
            {[{ id: '', name: t.s_micAuto, kind: '' }, ...inputs].map((d) => {
              const on = (snap.route?.inputId ?? '') === d.id || (!d.id && !inputs.some((x) => x.id === snap.route?.inputId));
              return (
                <Pressable key={d.id || 'auto'} testID={`mic-${d.id || 'auto'}`} onPress={() => setInput(d.id)} style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={24} color={on ? th.accentStrong : th.textFaint} />
                  <Txt size={17} style={{ flex: 1 }} numberOfLines={1}>{d.name}</Txt>
                </Pressable>
              );
            })}
          </Section>
        )}

        <Section title={t.d_title}>
          <Button testID="devtest-open" kind="ghost" icon="hardware-chip-outline" label={t.d_open} onPress={onOpenDeviceTest} />
        </Section>

        <Section title={t.p_general}>
          <Label>{t.s_language}</Label>
          <Txt size={14} color={th.textDim}>{t.s_languageHint}</Txt>
          <Segmented testID="ui" value={settings.ui} onChange={(v) => update({ ui: v })} options={[{ value: 'km', label: 'ខ្មែរ' }, { value: 'en', label: 'English' }]} />
          <ToggleRow testID="pause-unplug" label={t.s_pauseUnplug} hint={t.s_pauseUnplugHint} value={settings.pauseOnUnplug} onChange={(pauseOnUnplug) => update({ pauseOnUnplug })} />
          <ToggleRow testID="keepawake" label={t.s_keepAwake} value={settings.keepAwake} onChange={(keepAwake) => update({ keepAwake })} />
          <ToggleRow testID="datasaver" label={t.s_data} hint={t.s_dataHint} value={settings.audioOut === 'mp3'} onChange={(v) => update({ audioOut: v ? 'mp3' : 'pcm' })} />
        </Section>

        <Section title={t.g_title}>
          <Txt size={13} color={th.textFaint}>{t.g_hint}</Txt>
          <TextInput testID="glossary" defaultValue={settings.glossary} onEndEditing={(e) => update({ glossary: e.nativeEvent.text.slice(0, GLOSSARY_KEEP_CHARS) })} multiline placeholder="Élysée = វិមានអេលីហ្សេ" placeholderTextColor={th.textFaint} style={{ ...input, minHeight: 110, paddingVertical: 10 }} />
        </Section>

        <Section title={t.s_history}>
          <ToggleRow testID="history" label={t.s_historySave} hint={t.s_historyHint} value={settings.historyEnabled} onChange={(historyEnabled) => update({ historyEnabled })} />
          <Label>{t.d_header}</Label>
          <TextInput testID="doc-header" defaultValue={settings.docHeader} onEndEditing={(e) => update({ docHeader: e.nativeEvent.text.slice(0, 200) })} style={input} />
          <Button testID="history-open" kind="ghost" icon="folder-open-outline" label={t.hubDocs} onPress={onOpenHistory} />
        </Section>

        <Section title={t.s_server}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name={conn === 'ok' ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={conn === 'ok' ? th.accentStrong : th.textFaint} />
            <Txt testID="conn-status" size={16} weight="medium" color={conn === 'failed' ? th.danger : th.text} style={{ flex: 1 }}>
              {conn === 'ok' ? t.s_connected : conn === 'failed' ? t.s_connectFailed : conn === 'busy' ? t.connecting : t.s_notConnected}
            </Txt>
          </View>
          {!FIXED_SERVER && <Label>{t.s_serverUrl}</Label>}
          {!FIXED_SERVER && <TextInput testID="server-url" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://…" placeholderTextColor={th.textFaint} style={input} />}
          <Label>{t.s_code}</Label>
          <Animated.View style={{ transform: [{ translateX: shakeX }] }}>
            <TextInput testID="access-code" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} secureTextEntry placeholder="••••••" placeholderTextColor={th.textFaint} style={[input, conn === 'failed' ? { borderColor: th.danger } : null]} />
          </Animated.View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Button testID="connect" icon="link" label={t.s_connect} onPress={() => void connect()} disabled={!url.trim() || code.trim().length < 6 || conn === 'busy'} /></View>
            {conn === 'ok' && <Button testID="disconnect" kind="ghost" label={t.s_disconnect} onPress={() => { void clearToken(); setConn('none'); }} />}
          </View>
          {snap.sessionUsd > 0 && <Txt size={13} color={th.textFaint}>{t.s_cost}: ${snap.sessionUsd.toFixed(2)}</Txt>}
        </Section>

        <Txt size={13} color={th.textFaint} center>{t.s_about}</Txt>
      </ScrollView>
    </View>
  );
}
