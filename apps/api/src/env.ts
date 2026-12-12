import { config as loadDotenv } from "dotenv";
import path from "node:path";
import { z } from "zod";

/**
 * Configuration, validated once at startup.
 *
 * Everything the API needs comes from the environment, and it is parsed here
 * rather than read with process.env.X at the point of use. The difference
 * matters: a missing JWT_SECRET should stop the process immediately with a
 * message naming the variable, not surface forty minutes later as tokens that
 * silently fail to verify.
 */

// The repository keeps a single .env at the root, so that the API and the web
// app read the same values rather than drifting apart in two files.
loadDotenv({ path: path.resolve(__dirname, "../../../.env") });

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  PORT: z.coerce.number().int().positive().default(4000),

  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required — see .env.example"),

  /**
   * Long enough that a signature cannot be brute-forced offline. This is the
   * one secret whose weakness would let anyone mint a token for any account,
   * so a short value is rejected outright rather than warned about.
   */
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),

  JWT_EXPIRES_IN: z.string().default("7d"),

  /**
   * Exact origins, comma separated. No wildcard is accepted anywhere in this
   * file: the API authenticates with a cookie, and `Access-Control-Allow-
   * Origin: *` combined with credentials is how a cross-site request forgery
   * stops being theoretical.
   */
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),

  /**
   * The `Secure` attribute on the auth cookie. A Secure cookie is dropped by
   * the browser over plain http, so this has to be off for local development
   * and on everywhere else.
   */
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");

    // Not thrown as an Error: a stack trace here is noise, and the only
    // useful output is the list of variables to go and fix.
    console.error(`Invalid environment configuration:\n${problems}\n`);
    process.exit(1);
  }

  return parsed.data;
}

export const env = loadEnv();

export const isProduction = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";
