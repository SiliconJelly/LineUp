/**
 * One error shape for the whole API: `{ error: "<message a person can act on>" }`,
 * plus `requestId` on a 5xx. HttpError messages (ours, and the SQL functions'
 * own words via dbError) go out as they are; any other error's text never
 * does. Express 5 forwards rejected promises here, so route handlers can be
 * async without try/catch.
 */
import type { NextFunction, Request, Response } from 'express';

/** An error carrying the HTTP status to answer with. */
export class HttpError extends Error {
  status: number;
  /** Extra fields sent beside `error`, e.g. the server's clock for a machine whose clock is off. */
  extra?: Record<string, unknown>;
  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ error: 'Not found.' });
}

/** body-parser's own errors (bad JSON, too large) carry a 4xx status and a type. */
function parserError(err: unknown): { status: number; message: string } | null {
  if (!err || typeof err !== 'object' || !('type' in err) || !('status' in err)) return null;
  const { type, status } = err as { type: unknown; status: unknown };
  if (typeof status !== 'number' || status < 400 || status >= 500) return null;
  if (type === 'entity.parse.failed') return { status: 400, message: 'Body must be JSON.' };
  if (type === 'entity.too.large') return { status: 413, message: 'That request is too large.' };
  return { status, message: 'That request couldn’t be read.' };
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const parsed = parserError(err);
  if (parsed) {
    res.status(parsed.status).json({ error: parsed.message });
    return;
  }
  const known = err instanceof HttpError;
  const status = known ? err.status : 500;
  // Our own errors are written for people. Anything else (a library's
  // message, a stack) stays in the log: the caller gets plain words and the
  // request id that finds the log line.
  const message = known ? err.message : 'Something went wrong on our side. Try again.';
  if (status >= 500) {
    const log = (req as Request & { log?: { error: (o: unknown, m?: string) => void } }).log;
    if (log) log.error({ err }, known ? `HttpError ${status}: ${err.message}` : 'Unexpected error');
    else console.error(known ? `HttpError ${status}: ${err.message}` : err);
  }
  const id = status >= 500 ? (req as Request & { id?: unknown }).id : undefined;
  res.status(status).json({ ...(known ? err.extra : undefined), error: message, ...(typeof id === 'string' ? { requestId: id } : {}) });
}
