import { describe, expect, it } from "vitest";
import { resetPasswordSchema, signUpSchema } from "@/server/auth/schemas";

describe("auth schemas", () => {
  it("normalizes email and enforces password rules", () => {
    const ok = signUpSchema.safeParse({ email: "  Omar@Example.COM ", password: "abcdefg1" });
    expect(ok.success && ok.data.email).toBe("omar@example.com");
    expect(signUpSchema.safeParse({ email: "a@b.co", password: "short1" }).success).toBe(false);
    expect(signUpSchema.safeParse({ email: "a@b.co", password: "nonumbers" }).success).toBe(false);
  });

  it("requires matching passwords on reset", () => {
    const r = resetPasswordSchema.safeParse({ password: "abcdefg1", confirm: "abcdefg2" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].path).toEqual(["confirm"]);
  });
});
