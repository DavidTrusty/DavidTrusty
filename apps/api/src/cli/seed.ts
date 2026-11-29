import { buildApp } from '../app';
import { loadConfig } from '../config';
import { seedBase, seedDemo } from '../modules/seed';

const config = loadConfig({ ...process.env, RUN_SCHEDULER: 'false' });
const { ctx, close } = await buildApp(config, { logger: false });
await seedBase(ctx);
console.log('Seeded exchange rates, default fees/limits and the first administrator.');
if (config.env === 'demo') {
  const r = await seedDemo(ctx);
  console.log(`Seeded ${r.created} demo customer(s) with simulated history.`);
}
await close();
