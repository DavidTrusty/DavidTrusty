import { loadConfig } from '../config';
import { createPool, migrate } from '../lib/db';

const config = loadConfig();
const db = createPool(config.databaseUrl);
const applied = await migrate(db, config.env);
console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.', `(environment: ${config.env})`);
await db.end();
