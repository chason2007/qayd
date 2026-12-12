import { Router } from "express";
import { prisma } from "../prisma";

export const healthRouter: Router = Router();

/**
 * Liveness and readiness in one endpoint.
 *
 * The database round-trip is the point. An API process that is running but
 * cannot reach MySQL is not serving anyone, and reporting 200 in that state
 * means a deployment that is broken looks healthy to whatever is watching.
 */
healthRouter.get("/", async (_req, res) => {
  const startedAt = Date.now();

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    // Deliberately no error detail in the body: this endpoint is usually
    // reachable without authentication, and a connection string or host name
    // in the response is a free gift to anyone scanning.
    res.status(503).json({
      status: "unhealthy",
      database: "unreachable",
    });
    return;
  }

  res.json({
    status: "ok",
    database: "ok",
    latencyMs: Date.now() - startedAt,
    uptimeSeconds: Math.round(process.uptime()),
  });
});
