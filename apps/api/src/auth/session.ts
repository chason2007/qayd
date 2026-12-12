import type { Request } from "express";
import { prisma } from "../prisma";

/**
 * Session lifetime.
 *
 * One value, used for the database row's expiry, the JWT's expiry and the
 * cookie's max-age. If they disagree the symptoms are confusing: a cookie
 * that outlives its token leaves the user apparently logged in until the
 * next request fails, and a token that outlives its row is a token that
 * cannot be trusted to mean anything.
 */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Truncated: a user agent string is attacker-controlled and unbounded. */
function userAgentOf(req: Request): string | undefined {
  const value = req.get("user-agent");
  return value ? value.slice(0, 512) : undefined;
}

export async function createSession(
  userId: string,
  req: Request,
): Promise<{ id: string }> {
  return prisma.session.create({
    data: {
      userId,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      ...(userAgentOf(req) ? { userAgent: userAgentOf(req) } : {}),
      ...(req.ip ? { ipAddress: req.ip.slice(0, 64) } : {}),
    },
    select: { id: true },
  });
}

/**
 * Marks a session revoked rather than deleting the row.
 *
 * Keeping it means a later question — when did this session end, was it
 * logged out or did it expire — still has an answer. The authenticate
 * middleware treats a revoked row exactly as it treats a missing one.
 */
export async function revokeSession(sessionId: string): Promise<void> {
  await prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
