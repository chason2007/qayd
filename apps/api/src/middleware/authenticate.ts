import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AUTH_COOKIE } from "../auth/cookies";
import { verifyAccessToken } from "../auth/tokens";
import { unauthorised } from "../errors";
import { prisma } from "../prisma";

/**
 * Establishes who is calling.
 *
 * Two checks, and both are necessary. The signature proves the token was
 * issued by this server and has not expired. The session lookup proves it
 * has not been revoked since — which is what makes logging out, or
 * terminating a session, take effect immediately rather than whenever the
 * token happens to expire.
 */
export const authenticate: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const token: unknown = req.cookies?.[AUTH_COOKIE];

  if (typeof token !== "string" || token.length === 0) {
    throw unauthorised();
  }

  const claims = verifyAccessToken(token);
  if (!claims) {
    throw unauthorised("Your session is no longer valid.");
  }

  const session = await prisma.session.findUnique({
    where: { id: claims.sid },
    select: { id: true, userId: true, expiresAt: true, revokedAt: true },
  });

  if (
    !session ||
    session.revokedAt !== null ||
    session.expiresAt.getTime() <= Date.now() ||
    // The token's subject must still match the session's owner. They cannot
    // diverge through any normal path, but treating a mismatch as valid
    // would mean trusting the token's claim over the database's record.
    session.userId !== claims.sub
  ) {
    throw unauthorised("Your session is no longer valid.");
  }

  req.auth = { userId: session.userId, sessionId: session.id };
  next();
};

/**
 * Narrows req.auth for a handler that runs behind `authenticate`.
 *
 * The middleware guarantees it is set, but the type says optional so that
 * forgetting the middleware is a compile error. This is the one place that
 * assumption is stated, instead of a non-null assertion in every handler.
 */
export function requireAuth(req: Request): {
  userId: string;
  sessionId: string;
} {
  if (!req.auth) {
    // Reaching this means a route was mounted without `authenticate`.
    throw unauthorised();
  }
  return req.auth;
}
