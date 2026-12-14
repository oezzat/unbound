import { describe, expect, it } from "vitest";
import { intentSchema, titleFromIntent } from "@/server/workspace/schemas";
import { isPreviewMode } from "@/server/views/preview";

describe("titleFromIntent", () => {
  it("takes the first sentence, without trailing punctuation", () => {
    expect(titleFromIntent("run my first 10K by March. I've never run before.")).toBe("Run my first 10K by March");
    expect(titleFromIntent("Learn Spanish\nso I can talk to my in-laws")).toBe("Learn Spanish");
  });
  it("caps long titles at 200 characters", () => {
    const t = titleFromIntent("a".repeat(500));
    expect(t.length).toBe(200);
    expect(t.endsWith("…")).toBe(true);
  });
});

describe("intentSchema", () => {
  it("rejects empty and trivially short input", () => {
    expect(intentSchema.safeParse({ intent: "  " }).success).toBe(false);
    expect(intentSchema.safeParse({ intent: "ok" }).success).toBe(false);
    expect(intentSchema.safeParse({ intent: "Run a 10K" }).success).toBe(true);
  });
});

describe("isPreviewMode", () => {
  it("is on only with the flag, a development APP_ENV and next dev", () => {
    expect(isPreviewMode({ UNBOUND_PREVIEW: "1", APP_ENV: "development", NODE_ENV: "development" })).toBe(true);
    expect(isPreviewMode({ UNBOUND_PREVIEW: "1", APP_ENV: "production", NODE_ENV: "development" })).toBe(false);
    expect(isPreviewMode({ UNBOUND_PREVIEW: "1", APP_ENV: "development", NODE_ENV: "production" })).toBe(false);
    expect(isPreviewMode({ APP_ENV: "development", NODE_ENV: "development" })).toBe(false);
  });
});
