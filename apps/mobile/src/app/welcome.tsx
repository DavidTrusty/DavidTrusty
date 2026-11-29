import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Animated, ScrollView, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { BrandMark } from '@/features/BrandMark';
import { MAX_CONTENT_WIDTH, palette, radius, space, useTheme } from '@/theme';
import { Button, Screen, Text } from '@/ui';

/** Simple line illustrations in the brand palette; each floats gently to feel alive. */
function Illustration({ index, active }: { index: number; active: boolean }) {
  const theme = useTheme();
  const float = useRef(new Animated.Value(0)).current;
  const started = useRef(false);
  if (active && !started.current) {
    started.current = true;
    Animated.loop(Animated.sequence([
      Animated.timing(float, { toValue: 1, duration: 1800, useNativeDriver: true }),
      Animated.timing(float, { toValue: 0, duration: 1800, useNativeDriver: true }),
    ])).start();
  }
  const ink = theme.dark ? palette.white : palette.navy800;
  const blue = palette.blue500;
  const soft = theme.color.accentSoft;
  const art = [
    // 1 — phone scanning a QR at a stall
    <>
      <Rect x={70} y={30} width={80} height={150} rx={16} stroke={ink} strokeWidth={4} fill={theme.color.surface} />
      <Path d="M92 78v-14h14M128 64h14v14M142 118v14h-14M106 132H92v-14" stroke={blue} strokeWidth={5} strokeLinecap="round" fill="none" />
      <Rect x={104} y={86} width={12} height={12} rx={2} fill={ink} /><Rect x={122} y={86} width={8} height={8} rx={2} fill={ink} /><Rect x={104} y={104} width={8} height={8} rx={2} fill={ink} /><Rect x={118} y={100} width={12} height={12} rx={2} fill={blue} />
    </>,
    // 2 — temple silhouette + sun, no cash
    <>
      <Circle cx={160} cy={60} r={22} fill={soft} />
      <Path d="M40 170h140M60 170v-36h100v36M76 134v-22h68v22M92 112V92h36v20M110 92l0-26M70 134l-8-14M150 134l8-14M86 112l-6-12M134 112l6-12" stroke={ink} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Path d="M104 170v-18a6 6 0 0 1 12 0v18" stroke={blue} strokeWidth={4} fill="none" />
    </>,
    // 3 — card linked to QR
    <>
      <Rect x={28} y={60} width={110} height={70} rx={12} fill={palette.navy800} />
      <Rect x={40} y={76} width={22} height={16} rx={3} fill="#D9C27A" />
      <Path d="M40 112h52" stroke={palette.white} strokeWidth={4} strokeLinecap="round" />
      <Rect x={128} y={96} width={66} height={66} rx={12} fill={theme.color.surface} stroke={ink} strokeWidth={4} />
      <Rect x={142} y={110} width={14} height={14} rx={2} fill={ink} /><Rect x={166} y={110} width={14} height={14} rx={2} fill={blue} /><Rect x={142} y={134} width={14} height={14} rx={2} fill={blue} /><Rect x={166} y={134} width={14} height={14} rx={2} fill={ink} />
    </>,
    // 4 — check mark with motion
    <>
      <Circle cx={110} cy={104} r={58} fill={soft} />
      <Circle cx={110} cy={104} r={40} fill={blue} />
      <Path d="M92 105l12 12 24-26" stroke={palette.white} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Path d="M32 84h18M24 104h22M32 124h18" stroke={ink} strokeWidth={4} strokeLinecap="round" />
    </>,
  ][index];
  return (
    <Animated.View style={{ transform: [{ translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) }] }}>
      <Svg width={220} height={200} viewBox="0 0 220 200">{art}</Svg>
    </Animated.View>
  );
}

export default function Welcome() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { width: w } = useWindowDimensions();
  const width = Math.min(w, MAX_CONTENT_WIDTH);
  const [page, setPage] = useState(0);
  const ref = useRef<ScrollView>(null);
  const slides = [1, 2, 3, 4].map((n) => ({ title: t(`onboarding.slide${n}Title`), body: t(`onboarding.slide${n}Body`) }));
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(e.nativeEvent.contentOffset.x / width));

  return (
    <Screen scroll={false} padded={false} testID="welcome-screen" footer={
      <View style={{ gap: space.sm, paddingHorizontal: space.xl }}>
        <Button label={t('onboarding.getStarted')} onPress={() => router.push('/register')} testID="welcome-register" />
        <Button label={t('onboarding.signIn')} variant="secondary" onPress={() => router.push('/sign-in')} testID="welcome-signin" />
      </View>
    }>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xl, paddingTop: space.lg }}>
        <BrandMark size={36} />
        <Text variant="h3">KH GoPay</Text>
      </View>
      <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16} style={{ flex: 1 }} contentContainerStyle={{ alignItems: 'center' }}>
        {slides.map((s, i) => (
          <View key={i} style={{ width, paddingHorizontal: space.xxl, alignItems: 'center', gap: space.xl }} accessible accessibilityLabel={`${s.title} ${s.body}`}>
            <Illustration index={i} active={page === i} />
            <Text variant="h1" align="center">{s.title}</Text>
            <Text variant="body" color="textMuted" align="center" style={{ maxWidth: 360 }}>{s.body}</Text>
          </View>
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, paddingVertical: space.lg }} accessibilityLabel={`Page ${page + 1} of 4`}>
        {slides.map((_, i) => (
          <View key={i} style={{ height: 6, width: page === i ? 22 : 6, borderRadius: radius.pill, backgroundColor: page === i ? theme.color.accent : theme.color.border }} />
        ))}
      </View>
    </Screen>
  );
}
