import { describe, expect, it } from "vitest";
import { addDaysKey, dayDiff, dayKey, dueLabel, formatMinutes, relativePast, weekStartKey } from "@/lib/format";

const tz = "America/New_York";
const now = new Date("2026-12-14T15:00:00Z"); // Monday 10:00 in New York

describe("dates in the user's time zone", () => {
  it("uses the local calendar day, not UTC", () => {
    expect(dayKey("2026-12-15T03:00:00Z", tz)).toBe("2026-12-14");
    expect(dayDiff("2026-12-15T03:00:00Z", now, tz)).toBe(0);
  });
  it("finds the Monday of the week", () => {
    expect(weekStartKey(now, tz)).toBe("2026-12-14");
    expect(weekStartKey(new Date("2026-12-20T15:00:00Z"), tz)).toBe("2026-12-14");
    expect(addDaysKey("2026-12-28", 7)).toBe("2027-01-04");
  });
});

describe("dueLabel", () => {
  it("speaks plainly about deadlines", () => {
    expect(dueLabel("2026-12-14T22:00:00Z", now, tz)).toEqual({ text: "Due today", tone: "soon" });
    expect(dueLabel("2026-12-15T22:00:00Z", now, tz).text).toBe("Due tomorrow");
    expect(dueLabel("2026-12-17T22:00:00Z", now, tz).text).toBe("Due Thursday");
    expect(dueLabel("2027-01-10T22:00:00Z", now, tz).text).toBe("Due Jan 10");
    expect(dueLabel("2026-12-11T22:00:00Z", now, tz)).toEqual({ text: "Overdue by 3 days", tone: "overdue" });
  });
});

describe("small formatters", () => {
  it("formats durations", () => {
    expect(formatMinutes(null)).toBeNull();
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(90)).toBe("1 h 30 min");
    expect(formatMinutes(120)).toBe("2 h");
  });
  it("formats past times relatively", () => {
    expect(relativePast("2026-12-14T14:55:00Z", now, tz)).toBe("5 min ago");
    expect(relativePast("2026-12-14T12:00:00Z", now, tz)).toBe("3 h ago");
  });
});
