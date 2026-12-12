import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import swaggerUi from "swagger-ui-express";
import { openApiDocument } from "./openapi";
import { env } from "./env";
import { errorHandler, notFoundHandler } from "./errors";
import { logger } from "./logger";
import { generalRateLimit } from "./middleware/rate-limit";
import { authRouter } from "./routes/auth";
import { customersRouter } from "./routes/customers";
import { healthRouter } from "./routes/health";
import { invoicesRouter } from "./routes/invoices";
import { organisationsRouter } from "./routes/organisations";

/**
 * Builds the Express application.
 *
 * A factory rather than a module-level singleton, so the integration tests
 * can construct an app and drive it with supertest without binding a port or
 * racing another test file for one.
 *
 * Express 5 forwards a rejected promise from a handler to the error
 * middleware on its own, which is why no route in this codebase wraps its
 * body in a try/catch just to call next(error).
 */
export function createApp(): Express {
  const app = express();

  // Behind a reverse proxy in production, the client address and protocol
  // arrive in X-Forwarded-* headers. Trusting exactly one hop is what makes
  // rate limiting key on the real client rather than on the proxy, which
  // would otherwise look like one very busy user.
  app.set("trust proxy", 1);

  // Removes the Express fingerprint. Minor, but there is no reason to
  // advertise the framework and its version.
  app.disable("x-powered-by");

  app.use(helmet());

  app.use(
    cors({
      // An explicit allowlist from configuration. Reflecting the request's
      // Origin back, or using a wildcard, would let any site on the internet
      // make credentialed requests with the user's auth cookie attached.
      origin: env.CORS_ORIGINS,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    }),
  );

  app.use(compression());

  // 1 MB is generous for an invoice and small enough that a malformed or
  // hostile request cannot buffer the process out of memory.
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.use(
    pinoHttp({
      logger,
      // Health checks are called constantly by orchestrators and would
      // otherwise be most of the log volume.
      autoLogging: {
        ignore: (req) => req.url === "/health",
      },
    }),
  );

  app.use("/health", healthRouter);

  // Mounted after /health so an orchestrator's probes are never rate limited.
  app.use(generalRateLimit);

  app.use("/auth", authRouter);
  app.use("/organisations", organisationsRouter);
  app.use("/customers", customersRouter);
  app.use("/invoices", invoicesRouter);

  /**
   * The API description, and Swagger UI over it.
   *
   * Unauthenticated: it documents the shape of the API, not anyone's data,
   * and a reviewer should be able to read it without an account. The spec is
   * also served on its own so it can be fed to a client generator.
   *
   * Swagger UI ships its own inline styles and scripts, which helmet's
   * default Content-Security-Policy blocks — hence the relaxed policy scoped
   * to this path and no further.
   */
  app.use(
    "/docs",
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:"],
        },
      },
    }),
    swaggerUi.serve,
    swaggerUi.setup(openApiDocument, {
      customSiteTitle: "Qayd API",
      swaggerOptions: { tryItOutEnabled: true },
    }),
  );

  app.get("/openapi.json", (_req, res) => {
    res.json(openApiDocument);
  });

  // Anything unmatched, then the single place errors become responses.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
