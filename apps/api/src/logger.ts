import pino from "pino";
import { env, isProduction, isTest } from "./env";

/**
 * Request and application logging.
 *
 * The redaction list is the important part. A request log that includes the
 * Authorization header or the Cookie header writes credentials into a log
 * file in plain text, where they outlive the session they belong to and get
 * shipped to whatever aggregates the logs. Tax software with a login has no
 * business doing that, so the paths below are stripped before anything is
 * written.
 */
export const logger = pino({
  level: isTest ? "silent" : isProduction ? "info" : "debug",

  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "res.headers['set-cookie']",
      // Defensive: these should never reach a log line, but a future
      // console.log of a request body should not be the thing that leaks
      // them.
      "*.password",
      "*.passwordHash",
      "*.token",
    ],
    remove: true,
  },

  // Pretty output locally; newline-delimited JSON in production, where
  // something else is going to parse it.
  transport: isProduction
    ? undefined
    : {
        target: "pino-pretty",
        options: {
          colorize: true,
          translateTime: "HH:MM:ss",
          ignore: "pid,hostname",
        },
      },

  base: {
    env: env.NODE_ENV,
  },
});
