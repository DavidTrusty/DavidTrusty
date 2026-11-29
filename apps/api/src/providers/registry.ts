import type { Config } from '../config';
import type { Db } from '../lib/db';
import { demoRegistry } from './demo';
import { sandboxRegistry } from './sandbox';
import type { ProviderRegistry } from './types';

export function buildProviders(config: Config, db: Db): ProviderRegistry {
  switch (config.env) {
    case 'demo':
      return demoRegistry(db, config.demoWebhookSecret);
    case 'sandbox':
      return sandboxRegistry(config);
    case 'production':
      // Fail closed: there are deliberately no production adapters in this codebase yet.
      throw new Error('Production provider adapters do not exist. Real payments cannot be enabled in this build.');
  }
}
