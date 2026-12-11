import { describe, expect, it } from "vitest";
import { onboardingSchema, onboardingFormToObject, minutesBetween } from "@/server/onboarding/schema";

const valid = {
  displayName: "Omar",
  timezone: "America/New_York",
  workingHoursStart: "09:00",
  workingHoursEnd: "17:00",
  workingDays: ["1", "2", "3", "4", "5"],
  weeklyAvailableHours: "6",
  communicationStyle: "concise",
  objectives: ["Run a 10K", "", "  Launch my side project  "],
};

describe("onboarding schema", () => {
  it("accepts valid input, coerces numbers, drops blank objectives", () => {
    const r = onboardingSchema.parse(valid);
    expect(r.workingDays).toEqual([1, 2, 3, 4, 5]);
    expect(r.weeklyAvailableHours).toBe(6);
    expect(r.objectives).toEqual(["Run a 10K", "Launch my side project"]);
  });

  it("rejects unknown time zones", () => {
    expect(onboardingSchema.safeParse({ ...valid, timezone: "Mars/Olympus" }).success).toBe(false);
  });

  it("rejects end before start", () => {
    const r = onboardingSchema.safeParse({ ...valid, workingHoursEnd: "08:00" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.map((i) => i.path[0])).toContain("workingHoursEnd");
  });

  it("rejects weekly hours above working-hour capacity", () => {
    const r = onboardingSchema.safeParse({ ...valid, workingDays: ["1"], weeklyAvailableHours: "9" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toMatch(/at most 8 hours/);
  });

  it("requires at least one day and one objective", () => {
    expect(onboardingSchema.safeParse({ ...valid, workingDays: [] }).success).toBe(false);
    expect(onboardingSchema.safeParse({ ...valid, objectives: ["", " "] }).success).toBe(false);
  });

  it("caps objectives at five", () => {
    expect(onboardingSchema.safeParse({ ...valid, objectives: ["a", "b", "c", "d", "e", "f"] }).success).toBe(false);
  });

  it("reads multi-value form fields", () => {
    const fd = new FormData();
    fd.append("workingDays", "1");
    fd.append("workingDays", "3");
    fd.append("objectives", "x");
    expect(onboardingFormToObject(fd).workingDays).toEqual(["1", "3"]);
    expect(minutesBetween("09:30", "17:00")).toBe(450);
  });
});
