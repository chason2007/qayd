import { config as loadDotenv } from "dotenv";
import path from "node:path";
import { defineConfig } from "vitest/config";

loadDotenv({ path: path.resolve(__dirname, "../../.env") });

/**
 * Whether there is a database to test against.
 *
 * Every test in this workspace is an integration test that talks to MySQL.
 * There are no unit tests here on purpose: the logic worth unit-testing lives
 * in @qayd/core, which has 55 of them and needs no database at all. What is
 * left in the API is wiring, and wiring is only meaningfully tested against
 * the real thing.
 */
const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  (/test/i.test(process.env.DATABASE_URL ?? "")
    ? process.env.DATABASE_URL
    : undefined);

const hasDatabase = Boolean(testDatabaseUrl);

/**
 * In CI a missing database is a failure, not a reason to skip.
 *
 * This matters more than it looks. Skipping quietly is how a suite reports
 * success while testing nothing — the pipeline goes green, the badge is
 * green, and nobody notices that the ownership-isolation tests have not run
 * since the database service was renamed. Locally, skipping is the right
 * behaviour: a contributor without Docker can still typecheck, lint, build
 * and run the core tests.
 */
if (!hasDatabase && process.env.CI) {
  throw new Error(
    "TEST_DATABASE_URL is not set. The API integration tests must run in CI — " +
      "they are the only thing that verifies ownership isolation, gapless " +
      "numbering and the issue transaction.",
  );
}

if (!hasDatabase) {
  console.warn(
    "\n  @qayd/api: skipping integration tests — no TEST_DATABASE_URL.\n" +
      "  Start one with `docker compose up -d`, or see .env.example.\n" +
      "  These tests are required to pass in CI.\n",
  );
}

export default defineConfig({
  test: {
    environment: "node",

    // Empty rather than skipped-at-runtime: with no database, the files
    // cannot even be imported without constructing a Prisma client.
    include: hasDatabase ? ["src/**/*.test.ts"] : [],
    passWithNoTests: true,

    // Two files, in order. The first only sets environment variables and
    // imports nothing, because ES module imports are hoisted: if the file
    // that points DATABASE_URL at the test database also imported the Prisma
    // client, the client would be constructed against the development
    // database before the assignment ran.
    setupFiles: ["src/test/env-setup.ts", "src/test/setup.ts"],

    // These tests share one database and truncate it between cases, so files
    // running in parallel would delete each other's rows mid-test. The suite
    // is small; correctness is worth more than the seconds.
    fileParallelism: false,

    // argon2id is deliberately slow, and a cold MySQL container is slower
    // still. The defaults are tuned for unit tests and time these out.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
