// Metro picks AudioIO.native.ts or AudioIO.web.ts; this file gives TypeScript one signature for both.
import type { AudioIO } from './types';
export function createAudioIO(opts?: { synthetic?: boolean }): AudioIO;
export function canShareTab(): boolean;
