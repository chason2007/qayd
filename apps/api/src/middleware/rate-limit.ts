import rateLimit from "express-rate-limit";
import { isTest } from "../env";

/**
 * Rate limiting for the authentication routes.
 *
 * Every other endpoint in this API needs a valid session before it does
 * anything, so the login and registration endpoints are the only ones an
 * anonymous caller can hammer. Without a limit here, a weak password on a
 * real account is found by trying, and argon2id's cost — which is the point
 * of using it — becomes a denial-of-service lever instead, since each attempt
 * costs the server far more CPU than it costs the attacker.
 *
 * Disabled under NODE_ENV=test. The integration tests deliberately make a
 * run of failed logins to prove that bad credentials are rejected, and a
 * limiter would turn the later assertions into 429s and make the suite's
 * failures misleading.
 */
export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,

  // Counts failed attempts only, so someone legitimately logging in and out
  // of several sessions is never locked out by their own success.
  skipSuccessfulRequests: true,
  skip: () => isTest,

  standardHeaders: "draft-7",
  legacyHeaders: false,

  message: {
    error: {
      code: "RATE_LIMITED",
      message: "Too many attempts. Try again in a few minutes.",
    },
  },
});

/**
 * A wider limit for the rest of the API, as a backstop against a runaway
 * client rather than as a security control.
 */
export const generalRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  skip: () => isTest,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});
