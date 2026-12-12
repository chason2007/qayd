import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ValidationError } from "@qayd/core";
import { isProduction } from "./env";
import { logger } from "./logger";

/**
 * Errors and the one handler that turns them into responses.
 */

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, "BAD_REQUEST", message, details);

export const unauthorised = (message = "Authentication required") =>
  new HttpError(401, "UNAUTHORISED", message);

export const conflict = (message: string, details?: unknown) =>
  new HttpError(409, "CONFLICT", message, details);

export const unprocessable = (message: string, details?: unknown) =>
  new HttpError(422, "UNPROCESSABLE", message, details);

/**
 * Used for "you may not touch this" as well as "this does not exist".
 *
 * Returning 403 when a user asks for someone else's invoice confirms that the
 * invoice exists, which lets an attacker enumerate ids and learn how much
 * business a competitor is doing. 404 tells them nothing. The integration
 * tests assert this specifically.
 */
export const notFound = (message = "Not found") =>
  new HttpError(404, "NOT_FOUND", message);

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/**
 * The centralised error handler.
 *
 * Nothing in this file ever puts a stack trace in a response body in
 * production. An unexpected error is logged in full with its stack, and the
 * client is told only that something went wrong — stack traces name internal
 * paths, package versions and sometimes query fragments.
 */
export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  // Express identifies an error handler by its arity, so this parameter has
  // to be here even though it is unused.
  _next: NextFunction,
): void {
  if (error instanceof HttpError) {
    const body: ErrorBody = {
      error: { code: error.code, message: error.message },
    };
    if (error.details !== undefined) body.error.details = error.details;

    // 4xx below 500 is the client's problem and not worth an error log, but
    // a 401 storm is worth seeing, so they are logged at debug.
    logger.debug({ err: error, path: req.path }, "request rejected");
    res.status(error.status).json(body);
    return;
  }

  // A request body that failed validation at the edge.
  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_FAILED",
        message: "The request body is not valid.",
        details: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    } satisfies ErrorBody);
    return;
  }

  // An invoice that failed to parse against the core domain model.
  if (error instanceof ValidationError) {
    res.status(422).json({
      error: {
        code: "INVOICE_INVALID",
        message: "The invoice is not valid.",
        details: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    } satisfies ErrorBody);
    return;
  }

  logger.error({ err: error, path: req.path }, "unhandled error");

  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: isProduction
        ? "Something went wrong."
        : error instanceof Error
          ? error.message
          : String(error),
    },
  } satisfies ErrorBody);
}

/** Terminal 404 for any route that did not match. */
export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: "No such endpoint." },
  } satisfies ErrorBody);
}
