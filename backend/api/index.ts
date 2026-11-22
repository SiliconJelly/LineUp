/**
 * Serverless entry (Vercel and similar). The Express app is itself a request
 * handler, so exporting it is enough; vercel.json rewrites every path here.
 */
import { createApp } from '../src/app.js';

export default createApp();
