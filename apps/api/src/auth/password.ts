import { hash, verify } from "@node-rs/argon2";

/**
 * Password hashing.
 *
 * argon2id, which is the memory-hard variant: it resists both GPU attacks
 * and the side-channel weaknesses of argon2i. bcrypt would also be
 * defensible; MD5, SHA-256 or anything else fast would not, because speed is
 * precisely the property an attacker with a stolen database wants.
 */

/**
 * OWASP's current recommendation for argon2id: 19 MiB of memory, two passes,
 * one degree of parallelism.
 *
 * Memory cost is what makes the hash expensive to attack in parallel on a
 * GPU. These parameters are encoded into every stored hash, so raising them
 * later does not invalidate existing passwords — old hashes keep verifying
 * with the parameters they were created with.
 */
export const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(plaintext: string): Promise<string> {
  return hash(plaintext, ARGON2_OPTIONS);
}

/**
 * Verify a password against a stored hash.
 *
 * Returns false rather than throwing when the stored value is not a valid
 * argon2 string. A corrupt or truncated hash in the database is a failed
 * login, not a 500 — and definitely not something that should surface a
 * stack trace mentioning the password field.
 */
export async function verifyPassword(
  storedHash: string,
  plaintext: string,
): Promise<boolean> {
  try {
    return await verify(storedHash, plaintext, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

/**
 * A hash of a throwaway value, used to spend roughly the same CPU time on a
 * login for an address that does not exist as on one that does.
 *
 * Without this, "no such user" returns in a millisecond while a real user's
 * password check takes ~50ms, and the difference is measurable over the
 * network. That turns the login endpoint into an oracle for which email
 * addresses hold accounts.
 */
let dummyHashPromise: Promise<string> | undefined;

export function dummyVerify(): Promise<boolean> {
  dummyHashPromise ??= hashPassword("qayd-timing-equaliser");
  return dummyHashPromise.then((stored) =>
    verifyPassword(stored, "not-the-password"),
  );
}
