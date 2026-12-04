import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import type { SpendMode } from '../core/protocol';
import type { Library } from '../docs/library';
import type { Api } from '../engine/phpProviders';
import { PARTNER_LANGS, langLabel, useT } from '../i18n';
import { textTranslate } from '../tools/client';
import { PHRASES, phraseKey, type TravelCat } from '../travel/phrases';
import { RADIUS, TOUCH, font, useTheme } from '../theme';
import { Glass, ScreenHeader, Txt } from '../ui/kit';
import type { Speaker } from '../voice/speaker';

interface Cached { text: string; at: number; provider: string; simulated?: boolean }

/**
 * Travel interpreter: tap a Khmer phrase → it is translated into the chosen language, shown large
 * (to show the other person) and spoken. Every translation is kept on the device (encrypted), so
 * phrases used once keep working without internet. A free-text line translates anything else.
 */
export function Travel({ api, library, spend, glossary, speaker, simulated, partnerLang, setPartnerLang, onBack }: {
  api: Api; library: Library | null; spend: SpendMode; glossary: string; speaker: Speaker; simulated: boolean;
  partnerLang: string; setPartnerLang: (l: string) => void; onBack: () => void;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const lang = partnerLang === 'auto' ? 'en' : partnerLang;
  const [cat, setCat] = useState<TravelCat>('daily');
  const [cache, setCache] = useState<Record<string, Cached>>({});
  const [shown, setShown] = useState<{ km: string; text: string; offline: boolean; simulated: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [free, setFree] = useState('');

  useEffect(() => {
    if (!library) return;
    void library.listRecords<Cached>(`travel:${lang}:`).then((rs) => setCache(Object.fromEntries(rs.map((r) => [r.key, r.value]))));
  }, [library, lang]);

  const show = async (km: string) => {
    setError('');
    const key = phraseKey(km, lang);
    const hit = cache[key];
    if (hit) { setShown({ km, text: hit.text, offline: true, simulated: !!hit.simulated }); void speaker.speak(hit.text, lang).catch(() => undefined); return; }
    setBusy(km);
    try {
      const r: Cached = simulated
        ? { text: `[${lang}] ${km}`, at: Date.now(), provider: 'demo', simulated: true }
        : await textTranslate(api, { text: km, srcLang: 'km', tgtLang: lang, register: 'everyday', explain: false, glossary, spend, confidential: false }).then((x) => ({ text: x.translation, at: Date.now(), provider: x.provider }));
      if (!r.text) throw new Error('empty');
      setCache((c) => ({ ...c, [key]: r }));
      if (!r.simulated) void library?.putRecord(key, r);
      setShown({ km, text: r.text, offline: false, simulated: !!r.simulated });
      void speaker.speak(r.text, lang).catch(() => undefined);
    } catch { setError(t.tr_failed); } finally { setBusy(null); }
  };

  const cats: TravelCat[] = ['daily', 'hotel', 'airport', 'restaurant', 'shopping', 'transport', 'directions'];
  const input = { flex: 1, minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.surface, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;
  return (
    <View testID="travel" style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={t.tr_title} onBack={onBack} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 40, gap: 12 }}>
        <Txt size={14} color={th.textDim}>{t.tr_hint}</Txt>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {PARTNER_LANGS.map((l) => (
            <Pressable key={l} testID={`tr-lang-${l}`} onPress={() => setPartnerLang(l)} style={{ paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: RADIUS.pill, backgroundColor: lang === l ? th.accent : th.surface, borderWidth: 1, borderColor: lang === l ? th.accent : th.border }}>
              <Txt size={14} weight="semibold" color={lang === l ? th.accentText : th.text}>{langLabel(l, ui)}</Txt>
            </Pressable>
          ))}
        </ScrollView>
        {shown && (
          <Glass tone="hero" testID="tr-result" style={{ padding: 18, gap: 8 }}>
            <Txt size={14} color={th.hero.textDim}>{shown.km}</Txt>
            <Txt testID="tr-result-text" size={30} weight="bold" color={th.hero.text} selectable>{shown.text}</Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <Pressable testID="tr-speak" accessibilityRole="button" accessibilityLabel={t.rp_play} onPress={() => void speaker.speak(shown.text, lang).catch(() => undefined)} style={{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: th.hero.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="volume-high" size={26} color={th.hero.accentText} />
              </Pressable>
              {shown.offline && <Txt size={12} color={th.hero.textDim}>✓ {t.tr_offline}</Txt>}
              {shown.simulated && <Txt size={12} weight="semibold" color="#F2C46D">{t.simulated}</Txt>}
            </View>
          </Glass>
        )}
        {error ? <Txt testID="tr-error" color={th.danger}>{error}</Txt> : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput testID="tr-free" value={free} onChangeText={setFree} placeholder={t.tr_type} placeholderTextColor={th.textFaint} style={input} onSubmitEditing={() => free.trim() && void show(free.trim())} />
          <Pressable testID="tr-free-go" accessibilityRole="button" accessibilityLabel={t.tr_title} disabled={!free.trim() || !!busy} onPress={() => void show(free.trim())} style={{ width: TOUCH, height: TOUCH, borderRadius: 16, backgroundColor: th.accent, alignItems: 'center', justifyContent: 'center', opacity: free.trim() ? 1 : 0.5 }}>
            <Ionicons name="arrow-forward" size={24} color={th.accentText} />
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {cats.map((c) => (
            <Pressable key={c} testID={`tr-cat-${c}`} onPress={() => setCat(c)} style={{ paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: RADIUS.pill, borderWidth: 1, borderColor: cat === c ? th.accentStrong : th.border, backgroundColor: cat === c ? th.accentSoft : 'transparent' }}>
              <Txt size={14} weight={cat === c ? 'semibold' : 'regular'}>{t[`tr_${c}` as const]}</Txt>
            </Pressable>
          ))}
        </ScrollView>
        {PHRASES[cat].map((p) => {
          const cached = !!cache[phraseKey(p.km, lang)];
          return (
            <Pressable key={p.km} testID="tr-phrase" onPress={() => void show(p.km)} disabled={!!busy}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, padding: 14, borderRadius: 18, backgroundColor: th.surface, borderWidth: 1, borderColor: th.border, opacity: pressed || busy === p.km ? 0.6 : 1 })}>
              <View style={{ flex: 1 }}>
                <Txt size={18} weight="semibold">{p.km}</Txt>
                {ui === 'en' && <Txt size={13} color={th.textDim}>{p.en}</Txt>}
              </View>
              {cached && <Ionicons name="cloud-done-outline" size={18} color={th.success} />}
              <Ionicons name="volume-medium-outline" size={22} color={th.accentStrong} />
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
