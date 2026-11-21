// Fields our middleware attaches to the request.
import 'express';

declare global {
  namespace Express {
    interface Request {
      /** The caller's Supabase JWT, if they sent one. */
      token?: string | null;
      /** The verified signed-in user, set by requireUser. */
      user?: { id: string } | null;
      /** The exact request body bytes as text, for signature checks (machine polls). */
      rawBody?: string;
    }
  }
}
