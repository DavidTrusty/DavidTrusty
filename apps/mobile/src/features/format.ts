import type { IconName, Tone } from '@/ui';

export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'declined' | 'reversed' | 'refunded';
export const STATUS_TONE: Record<PaymentStatus, Tone> = { pending: 'warning', succeeded: 'success', failed: 'danger', declined: 'danger', reversed: 'neutral', refunded: 'violet' };
export const STATUS_ICON: Record<PaymentStatus, IconName> = { pending: 'clock', succeeded: 'check', failed: 'x', declined: 'slash', reversed: 'rotate-ccw', refunded: 'corner-up-left' };
export const CATEGORY_ICON: Record<string, IconName> = { general: 'shopping-bag', food_drink: 'coffee', groceries: 'shopping-cart', accommodation: 'home', transport: 'navigation', entertainment: 'film', health: 'heart', shopping: 'shopping-bag' };

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatTime(iso: string | Date): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function formatDate(iso: string | Date): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
export const formatDateTime = (iso: string | Date) => `${formatDate(iso)}, ${formatTime(iso)}`;
export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function relativeDay(iso: string, labels: { today: string; yesterday: string }): string {
  const today = dayKey(new Date().toISOString());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  const k = dayKey(iso);
  return k === today ? labels.today : k === dayKey(y.toISOString()) ? labels.yesterday : formatDate(iso);
}
export const bpsToPercent = (bps: number): string => (bps / 100).toFixed(2).replace(/\.?0+$/, '');
export const initials = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
export const networkName = (n: string) => (n === 'visa' ? 'Visa' : 'Mastercard');
