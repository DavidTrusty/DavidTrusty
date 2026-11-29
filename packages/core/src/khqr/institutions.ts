/**
 * Indicative mapping from the suffix of a Bakong account ID ("name@suffix") to a participant name.
 *
 * IMPORTANT: this table is a convenience for display only. It is NOT an authoritative registry —
 * the authoritative list of Bakong participants is maintained by the National Bank of Cambodia.
 * When a QR carries an acquiring-bank name (sub-tag 02) we prefer that. Unknown suffixes are shown
 * as "Bakong participant (<suffix>)" rather than guessed.
 */
export const KNOWN_INSTITUTIONS: Record<string, string> = {
  abaa: 'ABA Bank',
  aclb: 'ACLEDA Bank',
  wing: 'Wing Bank',
  cadi: 'Canadia Bank',
  ftcc: 'Foreign Trade Bank (FTB)',
  bkrt: 'Bakong (NBC)',
  trmc: 'TrueMoney Cambodia',
  amkb: 'AMK Microfinance',
};

export function institutionFromAccountId(accountId: string): { code: string; name: string | null } {
  const at = accountId.lastIndexOf('@');
  const code = at >= 0 ? accountId.slice(at + 1).toLowerCase() : '';
  return { code, name: KNOWN_INSTITUTIONS[code] ?? null };
}
