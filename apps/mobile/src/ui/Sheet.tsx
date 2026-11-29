import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Dimensions, Easing, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MAX_CONTENT_WIDTH, radius, space, useTheme } from '@/theme';
import { Text } from './Text';

/** Native-feeling bottom sheet: springs up, dims the backdrop, drags down to dismiss. */
export function Sheet({ visible, onClose, title, children, testID, dismissable = true }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode; testID?: string; dismissable?: boolean }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(visible);
  const y = useRef(new Animated.Value(1)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const height = Dimensions.get('window').height;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      drag.setValue(0);
      Animated.spring(y, { toValue: 0, damping: 26, stiffness: 260, mass: 0.9, useNativeDriver: true }).start();
    } else if (mounted) {
      Animated.timing(y, { toValue: 1, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => setMounted(false));
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => dismissable && g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 110 || g.vy > 1.1) onClose();
        else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  ).current;

  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={dismissable ? onClose : undefined} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.color.overlay, opacity: y.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }}>
          <Pressable style={{ flex: 1 }} onPress={dismissable ? onClose : undefined} accessibilityLabel="Close" />
        </Animated.View>
        <Animated.View
          testID={testID}
          accessibilityViewIsModal
          style={{ width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', maxHeight: height * 0.9, backgroundColor: theme.color.elevated, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, paddingBottom: Math.max(insets.bottom, space.lg), transform: [{ translateY: Animated.add(y.interpolate({ inputRange: [0, 1], outputRange: [0, height] }), drag) }] }}
        >
          <View {...pan.panHandlers} style={{ alignItems: 'center', paddingTop: space.sm, paddingBottom: space.sm }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: theme.color.border }} />
            {title ? <Text variant="h3" style={{ marginTop: space.md }} accessibilityRole="header">{title}</Text> : null}
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.sm }} showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
