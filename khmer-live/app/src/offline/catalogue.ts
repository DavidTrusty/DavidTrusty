import type { Pack } from './packs';

/** The languages the owner prioritised for offline use (4.0), each paired with Khmer. */
export const OFFLINE_LANGS = ['en', 'zh', 'fr', 'th', 'vi', 'ja', 'ko'] as const;

/**
 * Optional downloads offered in 4.0. Only packs measured as useful are listed
 * (docs/OFFLINE_FEASIBILITY_4.0.md); the files are published with the website (`packs/`).
 */
export const PACKS: Pack[] = [];
