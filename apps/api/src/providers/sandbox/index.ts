/**
 * BANK SANDBOX MODE adapters.
 *
 * These are intentionally unimplemented. KH GoPay has not yet been issued test credentials by any
 * card processor or Bakong participant, and we do not write integration code against endpoints we
 * have not been able to verify against official documentation with real sandbox credentials.
 *
 * Each adapter fails closed with ProviderNotConfiguredError, so in sandbox mode the API starts, the
 * admin dashboard reports every capability as "not configured", and no payment can be created.
 * See BANKING_INTEGRATION.md for what each adapter needs before it can be written.
 */
import type { Config } from '../../config';
import { ProviderNotConfiguredError, type ProviderRegistry } from '../types';

export function sandboxRegistry(config: Config): ProviderRegistry {
  const s = config.sandbox;
  const nc = (capability: string) => () => Promise.reject(new ProviderNotConfiguredError(capability));
  return {
    tokenisation: { name: s.cardProvider || 'unassigned', describeToken: nc('Card tokenisation') },
    cards: {
      name: s.cardProvider || 'unassigned',
      authorise: nc('Card authorisation'),
      getAuthorisation: nc('Card authorisation status'),
      capture: nc('Card capture'),
      voidAuthorisation: nc('Card reversal'),
      refund: nc('Card refund'),
    },
    recipients: { name: s.khqrProvider || 'unassigned', verify: nc('Recipient verification') },
    khqr: { name: s.khqrProvider || 'unassigned', initiate: nc('KHQR payment initiation'), getStatus: nc('KHQR payment status') },
    webhooks: new Map(),
    rates: { name: 'unassigned', kind: 'live', fetchLatest: nc('Exchange rates') },
    health: () =>
      ['Card tokenisation', 'Card authorisation & capture', 'Recipient verification', 'KHQR payment initiation', 'Webhooks', 'Exchange rates'].map((capability) => ({
        capability,
        provider: 'unassigned',
        mode: 'sandbox' as const,
        status: 'not_configured' as const,
        note: 'Awaiting provider-issued sandbox credentials and a verified adapter.',
      })),
  };
}
