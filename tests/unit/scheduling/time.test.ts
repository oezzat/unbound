import { describe, expect, it } from "vitest";
import { addDays, dayOfWeek, endOfLocalDay, localDate, localMinuteOfDay, startOfLocalDay, weekStart, zonedTime } from "@/server/scheduling/time";

const at = (ms: number) => new Date(ms).toISOString();

describe("time zones", () => {
  it("converts local wall time to UTC in standard and daylight time", () => {
    expect(at(zonedTime("2027-01-04", 9 * 60, "America/New_York"))).toBe("2027-01-04T14:00:00.000Z");
    expect(at(zonedTime("2027-07-05", 9 * 60, "America/New_York"))).toBe("2027-07-05T13:00:00.000Z");
    expect(at(zonedTime("2027-01-04", 9 * 60, "Asia/Tokyo"))).toBe("2027-01-04T00:00:00.000Z");
    expect(at(zonedTime("2027-01-04", 9 * 60, "Asia/Kolkata"))).toBe("2027-01-04T03:30:00.000Z");
    expect(at(zonedTime("2027-01-04", 9 * 60, "UTC"))).toBe("2027-01-04T09:00:00.000Z");
  });

  it("maps a skipped spring-forward time to just after the jump", () => {
    // New York jumps 02:00 → 03:00 on 2027-03-14.
    expect(at(zonedTime("2027-03-14", 2 * 60 + 30, "America/New_York"))).toBe("2027-03-14T07:30:00.000Z");
    expect(localMinuteOfDay(zonedTime("2027-03-14", 2 * 60 + 30, "America/New_York"), "America/New_York")).toBe(3 * 60 + 30);
  });

  it("maps a repeated fall-back time to the earlier instant", () => {
    // New York repeats 01:00–02:00 on 2027-11-07.
    expect(at(zonedTime("2027-11-07", 90, "America/New_York"))).toBe("2027-11-07T05:30:00.000Z");
  });

  it("handles southern-hemisphere and half-hour DST", () => {
    // Sydney springs forward 02:00 → 03:00 on 2027-10-03.
    expect(at(zonedTime("2027-10-03", 9 * 60, "Australia/Sydney"))).toBe("2027-10-02T22:00:00.000Z");
    // Lord Howe moves by 30 minutes.
    const a = zonedTime("2027-01-04", 12 * 60, "Australia/Lord_Howe");
    expect(localMinuteOfDay(a, "Australia/Lord_Howe")).toBe(12 * 60);
  });

  it("gives DST days their real length", () => {
    const tz = "America/New_York";
    expect((endOfLocalDay("2027-03-14", tz) - startOfLocalDay("2027-03-14", tz)) / 3_600_000).toBe(23);
    expect((endOfLocalDay("2027-11-07", tz) - startOfLocalDay("2027-11-07", tz)) / 3_600_000).toBe(25);
    expect((endOfLocalDay("2027-01-04", tz) - startOfLocalDay("2027-01-04", tz)) / 3_600_000).toBe(24);
  });

  it("reads the local calendar date of an instant", () => {
    const instant = Date.parse("2027-01-05T03:00:00Z");
    expect(localDate(instant, "America/New_York")).toBe("2027-01-04");
    expect(localDate(instant, "Europe/Berlin")).toBe("2027-01-05");
    expect(localDate(instant, "Pacific/Kiritimati")).toBe("2027-01-05");
  });

  it("does calendar arithmetic on dates", () => {
    expect(addDays("2027-02-27", 2)).toBe("2027-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(dayOfWeek("2027-01-04")).toBe(1);
    expect(weekStart("2027-01-07", 1)).toBe("2027-01-04");
    expect(weekStart("2027-01-07", 0)).toBe("2027-01-03");
  });
});
