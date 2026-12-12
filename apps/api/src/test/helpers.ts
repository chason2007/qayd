import request, { type Agent } from "supertest";
import { createApp } from "../app";

/**
 * Shared test helpers.
 *
 * Registration goes through the real HTTP endpoint rather than inserting
 * rows directly. Creating a user with prisma.user.create would skip the
 * hashing, the session creation and the cookie, which are exactly the parts
 * the rest of the suite then depends on — and a test fixture that bypasses
 * the code under test is how a suite stays green while the application
 * breaks.
 */

export const app = createApp();

export interface TestUser {
  /** An agent that keeps the session cookie across requests. */
  agent: Agent;
  email: string;
  password: string;
  userId: string;
}

let counter = 0;

/** Registers a new user and returns an agent already logged in as them. */
export async function registerUser(
  overrides: { email?: string; password?: string; name?: string } = {},
): Promise<TestUser> {
  counter += 1;

  const email = overrides.email ?? `user${counter}.${Date.now()}@example.com`;
  const password = overrides.password ?? "correct-horse-battery";
  const name = overrides.name ?? `Test User ${counter}`;

  // request.agent persists cookies, which is what makes the httpOnly session
  // cookie work across requests exactly as a browser would handle it.
  const agent = request.agent(app);

  const response = await agent
    .post("/auth/register")
    .send({ email, password, name });

  if (response.status !== 201) {
    throw new Error(
      `Failed to register test user: ${response.status} ${JSON.stringify(
        response.body,
      )}`,
    );
  }

  return {
    agent,
    email,
    password,
    userId: response.body.user.id as string,
  };
}

/** An organisation belonging to the given logged-in user. */
export const ORGANISATION_INPUT = {
  name: "Al Noor Trading & Contracting LLC",
  nameAr: "شركة النور للتجارة والمقاولات ذ.م.م",
  trn: "100123456789003",
  legalId: "CN-1234567",
  legalIdType: "TL",
  addressLine1: "Office 1203, Burjuman Business Tower",
  city: "Dubai",
  countrySubdivision: "Dubai",
  countryCode: "AE",
} as const;

export const CUSTOMER_INPUT = {
  name: "Gulf Interiors FZE",
  nameAr: "الخليج للتصميم الداخلي",
  trn: "100987654321003",
  addressLine1: "Warehouse 7, Jebel Ali Free Zone",
  city: "Dubai",
  countrySubdivision: "Dubai",
  countryCode: "AE",
} as const;
