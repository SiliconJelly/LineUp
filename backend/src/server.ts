/** Local / long-running entry: start listening. Serverless uses api/index.ts. */
// Must stay the first import: env.ts reads process.env when it loads.
import './config/loadEnv';
import { createApp } from './app';
import { env } from './config/env';

createApp().listen(env.port, () => {
  console.log(`lineup-api listening on :${env.port} (${env.nodeEnv})`);
});
