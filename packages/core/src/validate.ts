/**
 * A small structural validator, used by types.ts to turn untrusted input into
 * a ParsedInvoice.
 *
 * Why this is hand-written rather than a schema library: @qayd/core is meant
 * to be installable on its own, and the rules it encodes outlive any
 * particular validation library's major versions. Keeping the package free of
 * runtime dependencies means someone can `npm install @qayd/core` to get the
 * UAE invoice rules without inheriting a transitive dependency tree, a peer
 * version constraint, or a bundle cost they did not ask for.
 *
 * It is deliberately narrow. It validates the shapes this package defines and
 * nothing more; it is not a general-purpose schema library and should not grow
 * into one. If it ever needs features beyond the handful of readers below,
 * that is a signal the validation belongs in the caller instead.
 *
 * Three behaviours matter and are relied on elsewhere:
 *
 *   1. Every issue is collected, not thrown on first failure, so a form can
 *      show a user everything that is wrong in one pass.
 *   2. Unknown keys are dropped. A parsed object is built field by field from
 *      known fields only, so a client cannot smuggle an extra property
 *      through the API and have it persisted.
 *   3. A default applies when a value is `undefined`, and only then. An
 *      explicit `null` is an error rather than a silent fallback, because a
 *      null arriving from JSON usually means a bug upstream.
 */

/** A path into the input, e.g. `["lines", 0, "unitPrice"]`. */
export type ValidationPath = (string | number)[];

export interface ValidationIssue {
  /** Where the problem is. Join with "." for display. */
  path: ValidationPath;
  message: string;
}

/**
 * Thrown by the parse functions in types.ts when input does not validate.
 * Carries every issue, not just the first.
 */
export class ValidationError extends Error {
  readonly issues: ValidationIssue[];

  constructor(issues: ValidationIssue[]) {
    const summary = issues
      .map((issue) =>
        issue.path.length > 0
          ? `${issue.path.join(".")}: ${issue.message}`
          : issue.message,
      )
      .join("; ");
    super(summary || "Validation failed");
    this.name = "ValidationError";
    this.issues = issues;
  }
}

/**
 * The result of a non-throwing parse.
 *
 * The shape mirrors what a schema library's `safeParse` returns, so callers
 * can branch on `success` and read `error.issues` without knowing which
 * implementation is underneath.
 */
export type SafeParseResult<T> =
  | { success: true; data: T }
  | { success: false; error: ValidationError };

/** Collects issues as a parse walks the input. */
export class IssueBag {
  readonly issues: ValidationIssue[] = [];

  add(path: ValidationPath, message: string): void {
    this.issues.push({ path: [...path], message });
  }

  get ok(): boolean {
    return this.issues.length === 0;
  }
}

/* -------------------------------------------------------------------------- */
/* Readers                                                                    */
/* -------------------------------------------------------------------------- */

/*
 * Each reader takes the raw value, records an issue if it is unacceptable, and
 * returns a value of the right type. On failure it returns a harmless
 * placeholder: the parse as a whole has already failed, so the placeholder is
 * never observed by a caller — it exists only so the readers can be composed
 * without littering the call site with null checks.
 */

export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readObject(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  message = "Expected an object",
): Record<string, unknown> {
  if (!isPlainObject(value)) {
    bag.add(path, message);
    return {};
  }
  return value;
}

/** A required, non-empty string. */
export function readString(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  message: string,
): string {
  if (typeof value !== "string" || value === "") {
    bag.add(path, message);
    return "";
  }
  return value;
}

/** A non-empty string with a fallback when absent. */
export function readStringWithDefault(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  fallback: string,
  message: string,
): string {
  if (value === undefined) return fallback;
  return readString(bag, value, path, message);
}

/**
 * An optional string. Absent stays absent; present must be a string.
 * An empty string is allowed, since a cleared form field legitimately sends
 * one and the compliance checker, not the parser, decides whether that
 * matters.
 */
export function readOptionalString(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    bag.add(path, "Expected a string");
    return undefined;
  }
  return value;
}

/** A string of an exact length, with a fallback when absent. */
export function readFixedLengthString(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  length: number,
  fallback: string,
  message: string,
): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || value.length !== length) {
    bag.add(path, message);
    return fallback;
  }
  return value;
}

/** A finite number. Rejects NaN and both infinities. */
export function readFiniteNumber(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  message: string,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    bag.add(path, message);
    return 0;
  }
  return value;
}

/** A finite number with a fallback when absent. */
export function readFiniteNumberWithDefault(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  fallback: number,
  message: string,
): number {
  if (value === undefined) return fallback;
  return readFiniteNumber(bag, value, path, message);
}

/**
 * An integer.
 *
 * This is the reader that keeps money honest: every monetary field in this
 * package is an integer number of fils, or an integer in 1/10,000 AED for a
 * unit price. A fractional value here means a float has leaked into a
 * monetary path somewhere upstream, and failing loudly at the boundary is the
 * whole point.
 */
export function readInteger(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  message: string,
): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    bag.add(path, message);
    return 0;
  }
  return value;
}

/** An integer with a fallback when absent. */
export function readIntegerWithDefault(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  fallback: number,
  message: string,
): number {
  if (value === undefined) return fallback;
  return readInteger(bag, value, path, message);
}

/** An optional number that must be greater than zero when present. */
export function readOptionalPositiveNumber(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  message: string,
): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    bag.add(path, message);
    return undefined;
  }
  return value;
}

/** A boolean with a fallback when absent. */
export function readBoolean(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  fallback: boolean,
): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") {
    bag.add(path, "Expected true or false");
    return fallback;
  }
  return value;
}

/** One of a fixed set of string values, with a fallback when absent. */
export function readEnum<T extends string>(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  allowed: readonly T[],
  fallback: T,
): T {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    bag.add(path, `Must be one of: ${allowed.join(", ")}`);
    return fallback;
  }
  return value as T;
}

/** One of a fixed set of string values, or absent. */
export function readOptionalEnum<T extends string>(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  allowed: readonly T[],
): T | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    bag.add(path, `Must be one of: ${allowed.join(", ")}`);
    return undefined;
  }
  return value as T;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A calendar date as YYYY-MM-DD.
 *
 * Only the format is checked here, not whether the date exists. Dates in this
 * package are compared as strings and handed to the XML as-is, and the
 * compliance checker is what reasons about them.
 */
export function readIsoDate(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  message = "Date must be in YYYY-MM-DD format",
): string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) {
    bag.add(path, message);
    return "";
  }
  return value;
}

/** An optional YYYY-MM-DD date. */
export function readOptionalIsoDate(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  message = "Date must be in YYYY-MM-DD format",
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !ISO_DATE.test(value)) {
    bag.add(path, message);
    return undefined;
  }
  return value;
}

/** An array with at least one element. */
export function readNonEmptyArray(
  bag: IssueBag,
  value: unknown,
  path: ValidationPath,
  message: string,
): unknown[] {
  if (!Array.isArray(value) || value.length === 0) {
    bag.add(path, message);
    return [];
  }
  return value;
}
