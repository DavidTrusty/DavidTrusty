import { Feather } from '@expo/vector-icons';
import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, Ellipse, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Text } from '@/ui';

/**
 * The receipt model as the SERVER builds it (GET /v1/payments/:id/receipt?format=model). Labels are
 * translated and money is formatted on the server; this component only lays it out (design "B").
 */
export interface ReceiptModel {
  lang: 'en' | 'km' | 'zh';
  demo: boolean;
  status: string;
  brand: string;
  title: string;
  receiptWord: string;
  chip: { label: string; tone: 'demo' | 'success' | 'warning' | 'danger' | 'refund' };
  amount: string;
  toLabel: string;
  merchant: string;
  city: string | null;
  when: string;
  whenFull: string;
  total: { label: string; value: string; currency: string | null; note: string | null; charged: boolean };
  rows: { label: string; value: string }[];
  notice: string | null;
  watermark: string | null;
  watermarkLocal: string | null;
  stamp: string | null;
  footer: string;
  generated: string;
  reference: string;
  filename: string;
  imageFilename: string;
}

// Fixed colours: a shared receipt must look the same whatever the phone's light/dark setting.
const C = { ink: '#0E1117', ob: '#101319', lime: '#C6F36B', white: '#FFFFFF', grey: '#A3ABBA', slate: '#5E6675', faint: '#8A91A0', hair: '#E8EAEE', mist: '#EEF0F3', amber: '#7A4A00', amberSoft: '#FFF1D6', amberLine: '#F0C36A', stamp: '#FF8A80', wm: 'rgba(180,35,24,0.06)' };
const CHIP = { demo: [C.amberSoft, C.amber], warning: [C.amberSoft, C.amber], success: ['#E6F5EC', '#12804A'], danger: ['#FDECEA', '#B42318'], refund: ['#F0ECFD', '#5B3FB8'] } as const;

function T({ children, size, weight = 'semibold', color = C.ob, align, km, track = 0, lines }: { children: React.ReactNode; size: number; weight?: 'semibold' | 'bold' | 'heavy'; color?: string; align?: 'center' | 'right'; km: boolean; track?: number; lines?: number }) {
  return (
    <Text weight={weight} align={align} numberOfLines={lines} adjustsFontSizeToFit={!!lines}
      style={{ fontSize: size, lineHeight: Math.round(size * (km ? 1.55 : 1.3)), color, letterSpacing: km ? 0 : track }}>{children}</Text>
  );
}

function Mark({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Rect width={64} height={64} rx={16} fill={C.lime} />
      <Path d="M18 28V20a2 2 0 0 1 2-2h8M18 36v8a2 2 0 0 0 2 2h8" stroke={C.ob} strokeWidth={5} strokeLinecap="round" fill="none" />
      <Path d="M30 32h16M39 24l8 8-8 8" stroke={C.ob} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

/** Phone-size receipt (design B). Rendered at `width` points; captured to a 1170 px wide JPG. */
export function ReceiptImage({ model: m, width }: { model: ReceiptModel; width: number }) {
  const km = m.lang === 'km';
  const gid = `rg-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [chipBg, chipFg] = CHIP[m.chip.tone];
  return (
    <View style={{ width, backgroundColor: C.white }} testID="receipt-image">
      {/* Black top band with lime edge and glow */}
      <View style={{ backgroundColor: C.ink, paddingHorizontal: 22, paddingTop: 22, paddingBottom: 30, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, overflow: 'hidden', borderBottomWidth: 3, borderBottomColor: C.lime }}>
        <Svg width={480} height={240} style={{ position: 'absolute', bottom: -180, left: width / 2 - 240 }} pointerEvents="none">
          <Defs><RadialGradient id={gid} cx="50%" cy="50%" rx="50%" ry="50%"><Stop offset="0" stopColor={C.lime} stopOpacity={0.32} /><Stop offset="1" stopColor={C.lime} stopOpacity={0} /></RadialGradient></Defs>
          <Ellipse cx={240} cy={120} rx={240} ry={120} fill={`url(#${gid})`} />
        </Svg>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}><Mark size={30} /><T km={false} size={16} weight="heavy" color={C.white}>{m.brand}</T></View>
          {m.stamp ? (
            <View testID="receipt-image-stamp" style={{ borderWidth: 2, borderColor: C.stamp, borderRadius: 7, paddingHorizontal: 8, transform: [{ rotate: '8deg' }] }}>
              <T km={false} size={13} weight="heavy" color={C.stamp} track={3}>{m.stamp}</T>
            </View>
          ) : <T km={km} size={11} weight="bold" color={C.grey} track={1.4}>{m.receiptWord}</T>}
        </View>
        <View style={{ alignItems: 'center', paddingTop: 24 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99, backgroundColor: chipBg }}>
            {m.chip.tone === 'demo' || m.chip.tone === 'warning' ? <Feather name="alert-triangle" size={14} color={chipFg} /> : null}
            <T km={km} size={13} weight="heavy" color={chipFg}>{m.chip.label}</T>
          </View>
          <View style={{ marginTop: 12, alignSelf: 'stretch' }}><T km={false} size={58} weight="heavy" color={C.white} align="center" track={-2.2} lines={1}>{m.amount}</T></View>
          <T km={km} size={18} weight="bold" color={C.white} align="center"><Text style={{ color: C.grey }}>{m.toLabel} </Text>{m.merchant}</T>
          <T km={km} size={14} color={C.grey} align="center">{m.when}</T>
        </View>
      </View>

      {/* Body */}
      <View style={{ paddingHorizontal: 22, paddingTop: 20, paddingBottom: 22, overflow: 'hidden' }}>
        {m.watermark ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: -40, right: -40, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ transform: [{ rotate: '-30deg' }], alignItems: 'center' }}>
              <T km={false} size={38} weight="heavy" color={C.wm} track={6}>{m.watermark}</T>
              {m.watermarkLocal ? <T km={km} size={24} weight="heavy" color={C.wm}>{m.watermarkLocal}</T> : null}
            </View>
          </View>
        ) : null}
        <View testID="receipt-image-total" style={{ backgroundColor: m.total.charged ? C.lime : C.mist, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 15 }}>
          <T km={km} size={14} weight="bold">{m.total.label}</T>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4, marginTop: 2 }}>
            <T km={km} size={m.total.charged ? 34 : 24} weight="heavy" color={m.total.charged ? C.ob : C.slate} track={m.total.charged ? -1 : 0}>{m.total.value}</T>
            {m.total.currency ? <T km={false} size={14} weight="heavy">{m.total.currency}</T> : null}
          </View>
          {m.total.note ? <T km={km} size={12.5} color="#3A4A1A">{m.total.note}</T> : null}
        </View>
        <View style={{ marginTop: 6 }}>
          {m.rows.map((r, i) => (
            <View key={r.label} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 14, paddingVertical: 13, borderBottomWidth: i === m.rows.length - 1 ? 0 : 1, borderBottomColor: C.hair }}>
              <T km={km} size={15} color={C.slate}>{r.label}</T>
              <View style={{ flexShrink: 1 }}><T km={false} size={15} weight="bold" align="right">{r.value}</T></View>
            </View>
          ))}
        </View>
        {m.notice ? (
          <View testID="receipt-image-notice" style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginTop: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: C.amberSoft, borderWidth: 1, borderColor: C.amberLine }}>
            <View style={{ marginTop: km ? 4 : 2 }}><Feather name="alert-triangle" size={15} color={C.amber} /></View>
            <View style={{ flex: 1 }}><T km={km} size={13} weight="bold" color={C.amber}>{m.notice}</T></View>
          </View>
        ) : null}
        <View style={{ marginTop: 12 }}><T km={km} size={10.5} color={C.faint} align="center">{m.title} · {m.generated}</T></View>
      </View>
    </View>
  );
}
