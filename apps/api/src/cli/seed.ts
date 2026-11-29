import { buildApp } from '../app';
import { loadConfig } from '../config';
import { seedBase, seedDemo } from '../modules/seed';

const config = loadConfig({ ...process.env, RUN_SCHEDULER: 'false' });
const { ctx, close } = await buildApp(config, { logger: false });
await seedBase(ctx);
console.log('Seeded exchange rates, default fees/limits and the first administrator.');
if (config.env === 'demo') {
  const r = await seedDemo(ctx);
  console.log(r.completed ? `Demo data ready: ${r.created} new demo customer(s), ${r.completed} customer(s) had history added or completed.` : 'Demo data already complete.');
}
await close();
