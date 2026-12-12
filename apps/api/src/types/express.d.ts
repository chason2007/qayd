/**
 * Adds the authenticated caller to Express's Request.
 *
 * Declared as an optional property rather than asserted at each use site, so
 * that a handler reading req.auth without the authenticate middleware in
 * front of it is a type error the compiler catches, not a crash in
 * production.
 */
declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        sessionId: string;
      };
    }
  }
}

export {};
