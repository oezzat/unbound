import "server-only";
import pino from "pino";

/**
 * Structured JSON logger. Secrets and personal data are redacted by path.
 * Use child loggers to attach request_id / user_id / job_id context.
 */
export const REDACT_PATHS = [
  "password",
  "*.password",
  "token",
  "*.token",
  "access_token",
  "*.access_token",
  "refresh_token",
  "*.refresh_token",
  "apiKey",
  "*.apiKey",
  "authorization",
  "*.authorization",
  "headers.authorization",
  "headers.cookie",
  "cookie",
  "email",
  "*.email",
];

export function createLogger(level = process.env.LOG_LEVEL ?? "info") {
  return pino({
    level,
    base: { app: "unbound", env: process.env.APP_ENV ?? "development" },
    redact: { paths: REDACT_PATHS, censor: "[redacted]" },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
  });
}

export const logger = createLogger();
export type Logger = typeof logger;
