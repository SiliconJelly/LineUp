/**
 * Local runs only (server.ts imports this first): load backend/.env when it
 * exists, with Node's built-in loader. Hosts like Vercel set real environment
 * variables, and api/index.ts never imports this. Values already set win.
 */
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
