import { createApp } from "./app";
import { env } from "./env";
import { logger } from "./logger";
import { prisma } from "./prisma";

/**
 * Process entry point: binds the port and shuts down cleanly.
 */

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(`Qayd API listening on http://localhost:${env.PORT}`);
});

/**
 * A container runtime sends SIGTERM and then waits a short while before
 * sending SIGKILL. Using that window to finish in-flight requests and close
 * the database pool is the difference between a deployment that is invisible
 * to users and one that drops whatever was in progress.
 */
async function shutdown(signal: string): Promise<void> {
  logger.info(`${signal} received, shutting down`);

  server.close(async (error) => {
    if (error) {
      logger.error({ err: error }, "error while closing the server");
    }

    try {
      await prisma.$disconnect();
    } catch (disconnectError) {
      logger.error({ err: disconnectError }, "error disconnecting prisma");
    }

    process.exit(error ? 1 : 0);
  });

  // If something is holding a connection open, do not hang indefinitely.
  setTimeout(() => {
    logger.error("shutdown timed out, exiting");
    process.exit(1);
  }, 10_000).unref();
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
