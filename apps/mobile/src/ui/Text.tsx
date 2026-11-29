import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';
import { useSettings } from '@/lib/settings';
import { KHMER_LINE_SCALE, fonts, type as typeScale, useTheme, type TextVariant, type Theme } from '@/theme';

export interface TextProps extends RNTextProps {
  variant?: TextVariant;
  color?: keyof Theme['color'];
  align?: TextStyle['textAlign'];
  weight?: keyof typeof fonts.latin;
  /** Numbers that should not jump as digits change. */
  tabular?: boolean;
}

const KHMER = /[ក-៿]/;

export function Text({ variant = 'body', color = 'text', align, weight, tabular, style, children, ...rest }: TextProps) {
  const theme = useTheme();
  const language = useSettings((s) => s.language);
  const t = typeScale[variant];
  // Use the Khmer face when the UI is Khmer or the string itself contains Khmer (e.g. merchant names).
  const khmer = language === 'km' || (typeof children === 'string' && KHMER.test(children));
  const family = (khmer ? fonts.khmer : fonts.latin)[weight ?? t.weight];
  return (
    <RNText
      maxFontSizeMultiplier={variant === 'amount' || variant === 'display' ? 1.3 : 1.6}
      {...rest}
      style={[
        { fontFamily: family, fontSize: t.size, lineHeight: Math.round(t.line * (khmer ? KHMER_LINE_SCALE : 1)), letterSpacing: khmer ? 0 : t.tracking, color: theme.color[color], textAlign: align },
        tabular && { fontVariant: ['tabular-nums'] },
        variant === 'overline' && !khmer && { textTransform: 'uppercase' },
        style,
      ]}
    >
      {children}
    </RNText>
  );
}
