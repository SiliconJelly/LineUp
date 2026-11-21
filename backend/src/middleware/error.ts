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
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ error: 'Not found.' });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const status = err instanceof HttpError ? err.status : 500;
  const message = err instanceof Error ? err.message : 'Something went wrong. Try again.';
  if (status >= 500) console.error(err);
  res.status(status).json({ error: message });
}
