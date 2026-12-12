import type { Response } from "express";
import { env } from "../env";
import { SESSION_TTL_MS } from "./session";

/**
 * The session cookie.
 *
 * Why a cookie rather than returning the token for the client to store:
 * anything JavaScript can read, cross-site scripting can steal. An httpOnly
 * cookie is not reachable from the page at all, so an XSS bug becomes a
 * serious problem rather than an immediate account takeover.
 *
 * The attributes are the security control, and each is here for a reason:
 *
 *   httpOnly  no script can read it
 *   sameSite  "lax" — the browser does not attach it to cross-site POSTs,
 *             which is what stops a form on another site from acting as the
 *             logged-in user. "strict" would also break following a link
 *             into the app from an email, which is worse than it sounds for
 *             an invoicing tool.
 *   secure    https only. Off in development, because a Secure cookie is
 *             silently dropped over plain http and the login would appear to
 *             succeed and then not work.
 *   path      "/" so it is sent to every endpoint, not just /auth.
 */

export const AUTH_COOKIE = "qayd_session";

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.COOKIE_SECURE,
    path: "/",
    // Shared with the session row and the token, so the three cannot drift.
    maxAge: SESSION_TTL_MS,
  });
}

/**
 * Clearing has to use the same attributes it was set with, or the browser
 * treats it as a different cookie and leaves the original in place.
 */
export function clearAuthCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.COOKIE_SECURE,
    path: "/",
  });
}
