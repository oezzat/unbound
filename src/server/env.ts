import "server-only";
import { z } from "zod";

/**
 * Server-only environment, validated once at first import.
 * Missing or invalid values fail fast with the variable NAMES only (never values).
 */
export const serverEnvSchema = z
  .object({
    APP_ENV: z.enum(["development", "test", "preview", "production"]).default("development"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
    INNGEST_EVENT_KEY: z.string().min(1).optional(),
    INNGEST_SIGNING_KEY: z.string().min(1).optional(),
    INNGEST_DEV: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    const deployed = env.APP_ENV === "production" || env.APP_ENV === "preview";
    if (deployed && !env.INNGEST_EVENT_KEY) {
      ctx.addIssue({ code: "custom", path: ["INNGEST_EVENT_KEY"], message: "required when deployed" });
    }
    if (deployed && !env.INNGEST_SIGNING_KEY) {
      ctx.addIssue({ code: "custom", path: ["INNGEST_SIGNING_KEY"], message: "required when deployed" });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => i.path.join(".")))].join(", ");
    throw new Error(`Invalid server environment variables: ${names}`);
  }
  return result.data;
}

let cached: ServerEnv | undefined;
export function serverEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
