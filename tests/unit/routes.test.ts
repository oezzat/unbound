import { describe, expect, it } from "vitest";
import { isPublicPath, safeNextPath } from "@/lib/routes";

describe("safeNextPath", () => {
  it.each([
    ["/goals?x=1", "/goals?x=1"],
    ["https://evil.example/phish", "/today"],
    ["//evil.example", "/today"],
    ["/\\evil.example", "/today"],
    ["javascript:alert(1)", "/today"],
    [undefined, "/today"],
  ])("%s -> %s", (input, expected) => {
    expect(safeNextPath(input as string | undefined)).toBe(expected);
  });
});

describe("isPublicPath", () => {
  it("treats auth pages and email-link routes as public", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/auth/confirm")).toBe(true);
    expect(isPublicPath("/today")).toBe(false);
    expect(isPublicPath("/onboarding")).toBe(false);
  });
});
