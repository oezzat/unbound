import type { SchedulingInputDraft } from "@/server/scheduling/types";

type TaskDraft = SchedulingInputDraft["tasks"][number];

/** Mon–Fri 09:00–17:00 windows. */
export const weekdays = (start = "09:00", end = "17:00") => [1, 2, 3, 4, 5].map((d) => ({ dayOfWeek: d, start, end }));

/**
 * A small world: New York, Monday 2027-01-04 08:00 local, weekday 9–5 windows, full
 * load allowed and no contingency, so the arithmetic in tests is easy to follow.
 */
export function world(overrides: Partial<SchedulingInputDraft> = {}): SchedulingInputDraft {
  return {
    now: "2027-01-04T13:00:00Z",
    timezone: "America/New_York",
    availability: { windows: weekdays(), maxDailyLoadPct: 100 },
    goals: [{ id: "g", title: "Launch the newsletter", deadline: "2027-01-29" }],
    milestones: [],
    tasks: [],
    pins: [],
    config: { contingencyPct: 0, minGoalBufferMinutes: 0, goalBufferPct: 0 },
    ...overrides,
  };
}

export const task = (id: string, humanMinutes: number | null, extra: Partial<TaskDraft> = {}): TaskDraft => ({
  id,
  title: `Task ${id}`,
  goalId: "g",
  status: "ready",
  humanMinutes,
  ...extra,
});

export const ms = (s: string) => Date.parse(s);
export const minutesOf = (b: { startsAt: string; endsAt: string }) => (ms(b.endsAt) - ms(b.startsAt)) / 60_000;

/** Seeded PRNG (mulberry32) for property-style tests. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
