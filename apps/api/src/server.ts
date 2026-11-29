import { buildApp } from './app';
import { loadConfig } from './config';

const config = loadConfig();
const { app, close } = await buildApp(config);
await app.listen({ port: config.port, host: config.host });
app.log.info(`KH GoPay API — environment: ${config.env.toUpperCase()}${config.simulated ? ' (all payments are simulated; no real money moves)' : ''}`);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void close().then(() => process.exit(0)));
