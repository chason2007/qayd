import jwt from "jsonwebtoken";
import { env } from "../env";

/**
 * Access tokens.
 *
 * The token carries a session id as well as a user id, and that is the whole
 * design. A bare JWT cannot be revoked: once signed it is valid until it
 * expires, so "log out" would mean nothing more than the client agreeing to
 * forget it. Carrying `sid` means every authenticated request checks a row
 * in the sessions table, and deleting or revoking that row ends the session
 * immediately, everywhere.
 *
 * The cost is a database read per request. That is the right trade for
 * software holding someone's tax records, and the row is fetched by primary
 * key.
 *
 * There is deliberately no refresh-token rotation. It is out of scope for
 * this project and the README says so rather than leaving a reader to wonder
 * whether it was forgotten.
 */

export interface AccessTokenClaims {
  /** User id. */
  sub: string;
  /** Session id — the row that can be revoked. */
  sid: string;
}

export function signAccessToken(userId: string, sessionId: string): string {
  return jwt.sign(
    { sub: userId, sid: sessionId } satisfies AccessTokenClaims,
    env.JWT_SECRET,
    {
      expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"],
      issuer: "qayd",
    },
  );
}

/**
 * Verify a token's signature and expiry.
 *
 * Returns null on anything invalid rather than throwing. A bad token is an
 * ordinary event — an expired session, a stale tab, somebody probing — and
 * the caller's response is the same 401 in every case.
 */
export function verifyAccessToken(token: string): AccessTokenClaims | null {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { issuer: "qayd" });

    if (
      typeof payload !== "object" ||
      payload === null ||
      typeof payload.sub !== "string" ||
      typeof (payload as Record<string, unknown>).sid !== "string"
    ) {
      return null;
    }

    return {
      sub: payload.sub,
      sid: (payload as Record<string, unknown>).sid as string,
    };
  } catch {
    return null;
  }
}
