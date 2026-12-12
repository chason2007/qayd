import { PrismaClient } from "@prisma/client";
import { isProduction } from "./env";
import { logger } from "./logger";

/**
 * One PrismaClient for the process.
 *
 * Each instance owns a connection pool, so constructing them per request
 * exhausts MySQL's connection limit under very little load. In development
 * the instance is cached on globalThis as well, because tsx's watch mode
 * reloads this module on every save and would otherwise leak a pool per
 * reload until the database refuses new connections.
 */

/**
 * Built in a function rather than inline so that TypeScript keeps the literal
 * types of the log configuration. Prisma derives the signature of $on from
 * them, and a widened `{ emit: string; level: string }[]` leaves $on accepting
 * nothing at all.
 *
 * Both levels are emitted as events in every environment and filtered by the
 * logger's own level instead, so that Prisma's output goes through the same
 * redaction rules as everything else rather than straight to stdout.
 */
function createPrismaClient() {
  return new PrismaClient({
    log: [
      { emit: "event", level: "error" },
      { emit: "event", level: "warn" },
    ],
  });
}

type AppPrismaClient = ReturnType<typeof createPrismaClient>;

const globalForPrisma = globalThis as unknown as {
  prisma?: AppPrismaClient;
};

export const prisma: AppPrismaClient =
  globalForPrisma.prisma ?? createPrismaClient();

prisma.$on("error", (event) => {
  logger.error({ target: event.target }, event.message);
});

prisma.$on("warn", (event) => {
  logger.warn({ target: event.target }, event.message);
});

if (!isProduction) {
  globalForPrisma.prisma = prisma;
}
