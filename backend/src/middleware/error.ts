/**
 * One error shape for the whole API: `{ error: "<message a person can act on>" }`.
 * SQL functions already raise human-readable messages, so a thrown error's text
 * is usually safe to show. Express 5 forwards rejected promises here, so route
 * handlers can be async without try/catch.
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

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const parsed = parserError(err);
  if (parsed) {
    res.status(parsed.status).json({ error: parsed.message });
    return;
  }
  const status = err instanceof HttpError ? err.status : 500;
  const message = err instanceof Error ? err.message : 'Something went wrong. Try again.';
  // Unexpected failures get a stack; a deliberate 5xx (e.g. "not configured") one line.
  if (status >= 500) console.error(err instanceof HttpError ? `HttpError ${status}: ${message}` : err);
  res.status(status).json({ ...(err instanceof HttpError ? err.extra : undefined), error: message });
}
