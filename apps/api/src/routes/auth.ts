import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { clearAuthCookie, setAuthCookie } from "../auth/cookies";
import { dummyVerify, hashPassword, verifyPassword } from "../auth/password";
import { createSession, revokeSession } from "../auth/session";
import { signAccessToken } from "../auth/tokens";
import { conflict, unauthorised } from "../errors";
import { authenticate, requireAuth } from "../middleware/authenticate";
import { authRateLimit } from "../middleware/rate-limit";
import { prisma } from "../prisma";

export const authRouter: Router = Router();

/* -------------------------------------------------------------------------- */
/* Request schemas                                                            */
/* -------------------------------------------------------------------------- */

const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required")
  .max(255)
  .email("That does not look like an email address")
  // Addresses are compared case-insensitively in practice, and storing them
  // lowercased stops Demo@example.com and demo@example.com becoming two
  // accounts that each think they own the other's invoices.
  .toLowerCase();

const passwordSchema = z
  .string()
  // Length is the property that actually matters. Composition rules push
  // people towards Passw0rd! and no further, so there are none here beyond a
  // floor and a ceiling.
  .min(10, "Use at least 10 characters")
  // argon2 would happily hash a megabyte, and spend CPU doing it. Bounded so
  // the login endpoint cannot be turned into a CPU exhaustion lever.
  .max(200, "That password is too long");

const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1, "Name is required").max(255),
});

const loginSchema = z.object({
  email: emailSchema,
  // Not passwordSchema: an existing password that predates a rule change
  // must still be able to log in. Validating length here would lock those
  // accounts out with a confusing message.
  password: z.string().min(1, "Password is required"),
});

/** The shape returned for the signed-in user. Never includes the hash. */
const publicUser = {
  id: true,
  email: true,
  name: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

/* -------------------------------------------------------------------------- */
/* Routes                                                                     */
/* -------------------------------------------------------------------------- */

authRouter.post("/register", authRateLimit, async (req, res) => {
  const { email, password, name } = registerSchema.parse(req.body);

  const passwordHash = await hashPassword(password);

  let user;
  try {
    user = await prisma.user.create({
      data: { email, passwordHash, name },
      select: publicUser,
    });
  } catch (error) {
    // P2002 is the unique constraint on email. Caught rather than pre-checked
    // with a findUnique: two simultaneous registrations would both pass the
    // check and one would still fail at the insert, so the database is the
    // only place that can answer this question correctly.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw conflict("An account with that email already exists.");
    }
    throw error;
  }

  const session = await createSession(user.id, req);
  setAuthCookie(res, signAccessToken(user.id, session.id));

  res.status(201).json({ user });
});

authRouter.post("/login", authRateLimit, async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      name: true,
      createdAt: true,
      passwordHash: true,
    },
  });

  if (!user) {
    // Hash something anyway. Returning immediately would make a login for an
    // unknown address measurably faster than one for a real account, which
    // turns this endpoint into a way to discover who has an account here.
    await dummyVerify();
    throw unauthorised("Email or password is incorrect.");
  }

  if (!(await verifyPassword(user.passwordHash, password))) {
    // Deliberately the same message as above. Saying "wrong password" would
    // confirm the address exists.
    throw unauthorised("Email or password is incorrect.");
  }

  const session = await createSession(user.id, req);
  setAuthCookie(res, signAccessToken(user.id, session.id));

  res.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      createdAt: user.createdAt,
    },
  });
});

/**
 * Logging out revokes the session server-side as well as clearing the
 * cookie. Clearing the cookie alone would leave a token that still verifies,
 * so anyone who had captured it would stay logged in.
 */
authRouter.post("/logout", authenticate, async (req, res) => {
  const { sessionId } = requireAuth(req);

  await revokeSession(sessionId);
  clearAuthCookie(res);

  res.status(204).end();
});

authRouter.get("/me", authenticate, async (req, res) => {
  const { userId } = requireAuth(req);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: publicUser,
  });

  if (!user) {
    // The session is valid but its user is gone — a deleted account with a
    // live token. Treated as unauthenticated, and the cookie is cleared so
    // the client stops presenting it.
    clearAuthCookie(res);
    throw unauthorised();
  }

  res.json({ user });
});
