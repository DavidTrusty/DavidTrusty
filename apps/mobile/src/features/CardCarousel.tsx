import { useEffect, useRef, useState } from 'react';
import { Animated, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { haptic } from '@/lib/haptics';
import { space, useReducedMotion, useTheme } from '@/theme';
import { CardVisual, type CardLike } from '@/ui';

/**
 * Swipeable card deck. Neighbouring cards shrink and fade as they leave the centre. Settling on a
 * card selects it; the caller persists that as the preferred payment card.
 */
export function CardCarousel<T extends CardLike & { id: string }>({ cards, width, selectedId, onSelect, labels, simulated, onPressCard }: {
  cards: T[]; width: number; selectedId: string | null; onSelect: (card: T) => void; labels: Parameters<typeof CardVisual>[0]['labels']; simulated?: boolean; onPressCard?: (card: T) => void;
}) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const gap = space.md;
  const cardW = cards.length > 1 ? width - 28 : width;
  const step = cardW + gap;
  const x = useRef(new Animated.Value(0)).current;
  const ref = useRef<any>(null);
  const initial = Math.max(0, cards.findIndex((c) => c.id === selectedId));
  const [index, setIndex] = useState(initial);

  useEffect(() => {
    // Start on the preferred card.
    const i = Math.max(0, cards.findIndex((c) => c.id === selectedId));
    setIndex(i);
    requestAnimationFrame(() => ref.current?.scrollTo?.({ x: i * step, animated: false }));
  }, [cards.length, step]); // eslint-disable-line react-hooks/exhaustive-deps

  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.min(cards.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / step)));
    if (i !== index) {
      setIndex(i);
      haptic.tap();
    }
    if (cards[i] && cards[i]!.id !== selectedId) onSelect(cards[i]!);
  };

  return (
    <View>
      <Animated.ScrollView
        ref={ref}
        horizontal
        decelerationRate="fast"
        snapToInterval={step}
        snapToAlignment="start"
        disableIntervalMomentum
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}
        onMomentumScrollEnd={settle}
        onScrollEndDrag={(e) => { if (!e.nativeEvent.velocity || Math.abs(e.nativeEvent.velocity.x) < 0.05) settle(e); }}
        contentContainerStyle={{ gap, paddingRight: width - cardW }}
        style={{ overflow: 'visible' }}
        testID="card-carousel"
      >
        {cards.map((c, i) => {
          const range = [(i - 1) * step, i * step, (i + 1) * step];
          const scale = reduced ? 1 : x.interpolate({ inputRange: range, outputRange: [0.92, 1, 0.92], extrapolate: 'clamp' });
          const opacity = reduced ? 1 : x.interpolate({ inputRange: range, outputRange: [0.55, 1, 0.55], extrapolate: 'clamp' });
          return (
            <Animated.View key={c.id} style={{ width: cardW, transform: [{ scale }], opacity }} testID={`carousel-card-${c.last4}`}>
              <View onTouchEnd={() => onPressCard?.(c)}>
                <CardVisual card={{ ...c, isDefault: c.id === selectedId }} width={cardW} labels={labels} simulated={simulated} />
              </View>
            </Animated.View>
          );
        })}
      </Animated.ScrollView>
      {cards.length > 1 ? (
        <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center', marginTop: space.md }} accessibilityLabel={`Card ${index + 1} of ${cards.length}`}>
          {cards.map((c, i) => <View key={c.id} style={{ width: i === index ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === index ? (theme.canopy ? theme.color.lime : theme.color.text) : theme.color.border }} />)}
        </View>
      ) : null}
    </View>
  );
}
