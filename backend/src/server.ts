/** Local / long-running entry: start listening. Serverless uses api/index.ts. */
import { createApp } from './app';
import { env } from './config/env';

createApp().listen(env.port, () => {
  console.log(`lineup-api listening on :${env.port} (${env.nodeEnv})`);
});
