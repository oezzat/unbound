import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/server/env";
import { parsePublicEnv } from "@/lib/env.schema";

const key = "x".repeat(40);

describe("server env validation", () => {
  it("accepts a valid development env and applies defaults", () => {
    const env = parseServerEnv({ SUPABASE_SERVICE_ROLE_KEY: key });
    expect(env.APP_ENV).toBe("development");
    expect(env.LOG_LEVEL).toBe("info");
  });

  it("requires Inngest keys when deployed", () => {
    expect(() => parseServerEnv({ APP_ENV: "production", SUPABASE_SERVICE_ROLE_KEY: key })).toThrow(
      /INNGEST_EVENT_KEY, INNGEST_SIGNING_KEY/,
    );
  });

  it("defaults goal capture to Claude and refuses the scripted provider when deployed", () => {
    const env = parseServerEnv({ SUPABASE_SERVICE_ROLE_KEY: key });
    expect(env).toMatchObject({ AI_INTAKE_MODEL: "claude-opus-5-5", AI_INTAKE_EFFORT: "medium", AI_INTAKE_PROVIDER: "anthropic" });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(() =>
      parseServerEnv({
        APP_ENV: "production",
        SUPABASE_SERVICE_ROLE_KEY: key,
        INNGEST_EVENT_KEY: "e",
        INNGEST_SIGNING_KEY: "s",
        AI_INTAKE_PROVIDER: "fixture",
      }),
    ).toThrow(/AI_INTAKE_PROVIDER/);
  });

  it("reports variable names but never values", () => {
    try {
      parseServerEnv({ SUPABASE_SERVICE_ROLE_KEY: "short-secret" });
      expect.unreachable();
    } catch (e) {
      expect(String(e)).toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect(String(e)).not.toContain("short-secret");
    }
  });
});

describe("public env validation", () => {
  it("rejects a non-URL Supabase URL", () => {
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_SUPABASE_URL: "not a url",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: key,
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });
});
