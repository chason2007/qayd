/**
 * Points the process at the test database, before anything connects to one.
 *
 * This file must not import anything from the application. ES module imports
 * are hoisted above statements, so an import of ../prisma here would
 * construct the client — reading DATABASE_URL as it currently stands —
 * before the assignment below had run, and the suite would cheerfully
 * truncate the development database instead.
 *
 * That is also why this is a separate file from setup.ts rather than a few
 * lines at the top of it.
 */

import { config as loadDotenv } from "dotenv";
import path from "node:path";

loadDotenv({ path: path.resolve(__dirname, "../../../../.env") });

process.env.NODE_ENV = "test";

if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}

// A test run must never touch a real database by accident. The suite
// truncates every table, so a DATABASE_URL still pointing at development
// would be destructive rather than merely wrong.
if (!process.env.DATABASE_URL) {
  throw new Error(
    "TEST_DATABASE_URL (or DATABASE_URL) must be set to run the API tests. See .env.example.",
  );
}

if (!/test/i.test(process.env.DATABASE_URL)) {
  throw new Error(
    `Refusing to run tests against a database whose name does not contain "test": ${process.env.DATABASE_URL.replace(
      /\/\/[^@]*@/,
      "//***@",
    )}`,
  );
}

process.env.JWT_SECRET ??= "test-only-secret-value-at-least-32-characters";
process.env.CORS_ORIGINS ??= "http://localhost:3000";
process.env.COOKIE_SECURE ??= "false";
