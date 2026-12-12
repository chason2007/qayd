import { afterAll, beforeEach } from "vitest";
import { prisma } from "../prisma";

/**
 * A clean database before every test.
 *
 * Truncation rather than a transaction-per-test that rolls back: some of
 * these tests are specifically about transactions — a number sequence
 * allocated atomically under concurrent requests — and wrapping those in an
 * outer transaction would change the behaviour being tested.
 *
 * Child tables come first so the foreign keys are satisfied as they go, and
 * the checks are lifted anyway because TRUNCATE on a referenced table is
 * refused outright by MySQL even when the table is empty.
 */
const TABLES = [
  "invoice_lines",
  "invoices",
  "customers",
  "number_sequences",
  "organisations",
  "sessions",
  "users",
] as const;

beforeEach(async () => {
  await prisma.$executeRawUnsafe("SET FOREIGN_KEY_CHECKS = 0");
  try {
    for (const table of TABLES) {
      // The table names are from the literal list above, never from a test's
      // input, so there is nothing here for an injection to reach.
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE \`${table}\``);
    }
  } finally {
    await prisma.$executeRawUnsafe("SET FOREIGN_KEY_CHECKS = 1");
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});
