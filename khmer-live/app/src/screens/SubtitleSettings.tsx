import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useT } from '../i18n';
import { native, type LiveOutput, type SubtitleOptions } from '../native/bridge';
import { useTheme } from '../theme';
import { Button, Segmented, ToggleRow, Txt } from '../ui/kit';

/**
 * 3.9: Live media output (voice / subtitles / both) and the optional floating subtitle window of the Android app.
 * Everything is stored by the Android app (bridge 8, setMediaOptions) and applies at once to a running session.
 * Honest about limits: subtitles only saves the voice allowance with the Standard engine; Gemini Live produces its
 * voice anyway (the app only mutes it). The floating window needs Android's "display over other apps".
 */
export function SubtitleSettings({ engine, running }: { engine: 'standard' | 'gemini'; running: boolean }) {
  const { t } = useT();
  const th = useTheme();
  const [o, setO] = useState<SubtitleOptions>(() => native.subtitleOptions());
  const [overlayOk, setOverlayOk] = useState(() => native.permissions()?.overlay ?? false);
  useEffect(() => native.on((e) => { if (e.event === 'resume' || e.event === 'permissions') setOverlayOk(native.permissions()?.overlay ?? false); }), []);
  const set = (p: Partial<SubtitleOptions>) => { setO((x) => ({ ...x, ...p })); native.setSubtitleOptions(p); };
  const shows = o.output !== 'voice';

  return (
    <View testID="nm-subs" style={{ gap: 10 }}>
      <Txt size={13} weight="semibold" color={th.textDim}>{t.sb_output}</Txt>
      <Segmented<LiveOutput> testID="nm-output" value={o.output} onChange={(v) => set({ output: v })}
        options={[{ value: 'both', label: t.sb_both }, { value: 'voice', label: t.sb_voice }, { value: 'subtitles', label: t.sb_subs }]} />
      {o.output === 'subtitles' && (
        <Txt testID="nm-output-note" size={12} color={engine === 'gemini' ? th.warn : th.textFaint} weight={engine === 'gemini' ? 'semibold' : 'regular'}>
          {engine === 'gemini' ? t.sb_geminiMuted : t.sb_noVoiceQuota}
        </Txt>
      )}
      {shows && (
        <>
          <ToggleRow testID="nm-sub-window" label={t.sb_window} hint={t.sb_windowHint} value={o.window} onChange={(v) => set({ window: v })} />
          {o.window && !overlayOk && (
            <View style={{ gap: 6 }}>
              <Txt testID="nm-sub-perm" size={12} weight="semibold" color={th.warn}>{t.sb_needOverlay}</Txt>
              <Button testID="nm-sub-perm-open" kind="ghost" icon="settings-outline" label={t.sb_openOverlay} onPress={() => native.openAppSettings('overlay')} />
            </View>
          )}
          {o.window && (
            <View testID="nm-sub-style" style={{ gap: 10 }}>
              <ToggleRow testID="nm-sub-dual" label={t.sb_dual} value={o.dual} onChange={(v) => set({ dual: v })} />
              <Txt size={13} weight="semibold" color={th.textDim}>{t.sb_size}</Txt>
              <Segmented testID="nm-sub-size" value={o.size} onChange={(v) => set({ size: v })}
                options={[{ value: 's', label: t.sb_sizeS }, { value: 'm', label: t.sb_sizeM }, { value: 'l', label: t.sb_sizeL }, { value: 'xl', label: t.sb_sizeXL }]} />
              <Txt size={13} weight="semibold" color={th.textDim}>{t.sb_bg}</Txt>
              <Segmented testID="nm-sub-bg" value={o.bg} onChange={(v) => set({ bg: v })}
                options={[{ value: 'dark', label: t.sb_bgDark }, { value: 'light', label: t.sb_bgLight }, { value: 'none', label: t.sb_bgNone }]} />
              {o.bg !== 'none' && (
                <>
                  <Txt size={13} weight="semibold" color={th.textDim}>{t.sb_opacity}</Txt>
                  <Segmented testID="nm-sub-opacity" value={String(o.opacity)} onChange={(v) => set({ opacity: Number(v) })}
                    options={['40', '60', '75', '90'].map((v) => ({ value: v, label: `${v} %` }))} />
                </>
              )}
              <Txt size={13} weight="semibold" color={th.textDim}>{t.sb_layout}</Txt>
              <Segmented testID="nm-sub-layout" value={o.layout} onChange={(v) => set({ layout: v })}
                options={[{ value: 'compact', label: t.sb_compact }, { value: 'expanded', label: t.sb_expanded }]} />
              <Txt size={12} color={th.textFaint}>{t.sb_howTo}</Txt>
              {running && (
                <Button testID="nm-sub-visible" kind="ghost" icon={o.visible ? 'eye-off-outline' : 'eye-outline'} label={o.visible ? t.sb_hide : t.sb_show} onPress={() => set({ visible: !o.visible })} />
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
}
