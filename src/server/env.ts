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
    // AI. Without a key, goal capture still saves the user's words and offers manual planning.
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    AI_INTAKE_MODEL: z.string().min(1).default("claude-opus-5-5"),
    // "fixture" replays scripted interpretations (src/server/intake/fixtures.ts); development and test only.
    AI_INTAKE_PROVIDER: z.enum(["anthropic", "fixture"]).default("anthropic"),
    AI_INTAKE_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("medium"),
    // Goal decomposition (src/server/planning). Plans are longer and harder than intake, so effort defaults higher.
    AI_PLANNER_MODEL: z.string().min(1).default("claude-opus-5-5"),
    AI_PLANNER_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("high"),
  })
  .superRefine((env, ctx) => {
    const deployed = env.APP_ENV === "production" || env.APP_ENV === "preview";
    if (deployed && !env.INNGEST_EVENT_KEY) {
      ctx.addIssue({ code: "custom", path: ["INNGEST_EVENT_KEY"], message: "required when deployed" });
    }
    if (deployed && env.AI_INTAKE_PROVIDER === "fixture") {
      ctx.addIssue({ code: "custom", path: ["AI_INTAKE_PROVIDER"], message: "fixture is for development and tests only" });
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
