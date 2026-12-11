import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError, fromPostgresError, toErrorResult, ValidationError } from "@/server/errors";
import { parseInput } from "@/server/validate";

describe("error mapping", () => {
  it("maps AppErrors to user-safe results with the error id", () => {
    const r = toErrorResult(ValidationError("Bad input", { email: ["Invalid"] }), "err-1");
    expect(r).toEqual({
      ok: false,
      error: { code: "validation", message: "Bad input", fieldErrors: { email: ["Invalid"] }, errorId: "err-1" },
    });
  });

  it("hides unexpected error details", () => {
    const r = toErrorResult(new Error("db password is hunter2"), "err-2");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("internal");
      expect(r.error.message).not.toContain("hunter2");
    }
  });

  it.each([
    ["28000", "unauthenticated", 401],
    ["22023", "validation", 422],
    ["23505", "conflict", 409],
    ["42501", "forbidden", 403],
    ["P0002", "not_found", 404],
    ["XX000", "internal", 500],
  ])("maps Postgres %s to %s", (code, expected, status) => {
    const e = fromPostgresError({ code });
    expect(e).toBeInstanceOf(AppError);
    expect(e.code).toBe(expected);
    expect(e.status).toBe(status);
  });

  it.each([
    ["UB001", "conflict"],
    ["UB002", "validation"],
    ["UB003", "validation"],
    ["UB004", "conflict"],
    ["UB005", "validation"],
  ])("maps schema error %s to %s and keeps the database's user-safe message", (code, expected) => {
    const e = fromPostgresError({ code, message: "This dependency would create a cycle." });
    expect(e.code).toBe(expected);
    expect(e.message).toBe("This dependency would create a cycle.");
  });

  it("parseInput throws ValidationError with field errors", () => {
    const schema = z.object({ email: z.email() });
    expect(() => parseInput(schema, { email: "nope" })).toThrow(AppError);
    try {
      parseInput(schema, { email: "nope" });
    } catch (e) {
      expect((e as AppError).fieldErrors?.email?.length).toBe(1);
    }
  });
});
