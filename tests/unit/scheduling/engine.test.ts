import { describe, expect, it } from "vitest";
import { schedule } from "@/server/scheduling/engine";
import { localDate, localMinuteOfDay } from "@/server/scheduling/time";
import type { ScheduleResult, SchedulingInputDraft } from "@/server/scheduling/types";
import { minutesOf, ms, rng, task, weekdays, world } from "./fixtures";

const blocksOf = (r: ScheduleResult, id: string) => r.blocks.filter((b) => b.taskId === id);
const firstStart = (r: ScheduleResult, id: string) => Math.min(...blocksOf(r, id).map((b) => ms(b.startsAt)));
const lastEnd = (r: ScheduleResult, id: string) => Math.max(...blocksOf(r, id).map((b) => ms(b.endsAt)));

/** Every block lies inside an availability window, in local time. */
function expectInsideWindows(r: ScheduleResult, tz: string, start = 9 * 60, end = 17 * 60) {
  for (const b of r.blocks.filter((x) => !x.pinned)) {
    expect(localMinuteOfDay(ms(b.startsAt), tz)).toBeGreaterThanOrEqual(start);
    const endMin = localMinuteOfDay(ms(b.endsAt), tz) || 24 * 60;
    expect(endMin).toBeLessThanOrEqual(end);
    expect(localDate(ms(b.startsAt), tz)).toBe(b.date);
  }
}

function expectNoOverlaps(r: ScheduleResult) {
  const sorted = [...r.blocks].sort((a, b) => ms(a.startsAt) - ms(b.startsAt));
  for (let i = 1; i < sorted.length; i++) expect(ms(sorted[i].startsAt)).toBeGreaterThanOrEqual(ms(sorted[i - 1].endsAt));
}

describe("dependency ordering", () => {
  it("never starts a task before its predecessors finish", () => {
    const r = schedule(world({ tasks: [task("c", 60, { predecessors: ["b"] }), task("b", 240, { predecessors: ["a"] }), task("a", 300)] }));
    expect(firstStart(r, "b")).toBeGreaterThanOrEqual(lastEnd(r, "a"));
    expect(firstStart(r, "c")).toBeGreaterThanOrEqual(lastEnd(r, "b"));
    expect(r.tasks.c.blockedBy).toEqual(["b"]);
    expect(r.goals[0].criticalPath).toEqual(["a", "b", "c"]);
  });

  it("holds successors for an external waiting period", () => {
    // "Send application", then wait 3 days for a reply.
    const r = schedule(world({ tasks: [task("send", 30, { waitMinutes: 3 * 1440 }), task("follow", 30, { predecessors: ["send"] })] }));
    expect(firstStart(r, "follow")).toBeGreaterThanOrEqual(lastEnd(r, "send") + 3 * 86_400_000);
    expect(r.tasks.send.releasesAt).toBe(new Date(lastEnd(r, "send") + 3 * 86_400_000).toISOString());
  });

  it("schedules subtasks before their parent finishes, after the parent's prerequisites", () => {
    const r = schedule(
      world({
        tasks: [
          task("prep", 60),
          task("parent", 999, { predecessors: ["prep"] }),
          task("s1", 60, { parentId: "parent" }),
          task("s2", 60, { parentId: "parent", predecessors: ["s1"] }),
          task("after", 30, { predecessors: ["parent"] }),
        ],
      }),
    );
    expect(blocksOf(r, "parent")).toHaveLength(0); // a container's work is its subtasks'
    expect(firstStart(r, "s1")).toBeGreaterThanOrEqual(lastEnd(r, "prep"));
    expect(firstStart(r, "after")).toBeGreaterThanOrEqual(lastEnd(r, "s2"));
    expect(r.tasks.parent.plannedFinish).toBe(new Date(lastEnd(r, "s2")).toISOString());
  });

  it("puts urgent and higher-priority work first when tasks are independent", () => {
    const r = schedule(
      world({
        tasks: [
          task("low", 120, { priority: 5 }),
          task("high", 120, { priority: 1 }),
          task("urgent", 120, { priority: 5, dueAt: "2027-01-04T22:00:00Z", dueLocked: true }),
        ],
      }),
    );
    expect(firstStart(r, "urgent")).toBeLessThan(firstStart(r, "high"));
    expect(firstStart(r, "high")).toBeLessThan(firstStart(r, "low"));
  });

  it("schedules work that feeds a tight downstream deadline before unrelated work", () => {
    const r = schedule(
      world({
        tasks: [
          task("unrelated", 480, { priority: 1 }),
          task("feeder", 240, { priority: 4 }),
          task("deliver", 60, { priority: 4, predecessors: ["feeder"], dueAt: "2027-01-05T22:00:00Z", dueLocked: true }),
        ],
      }),
    );
    expect(firstStart(r, "feeder")).toBeLessThan(firstStart(r, "unrelated"));
    expect(r.tasks.deliver.risk).not.toBe("late");
  });

  it("isolates dependency cycles and everything after them", () => {
    const r = schedule(world({ tasks: [task("a", 60, { predecessors: ["b"] }), task("b", 60, { predecessors: ["a"] }), task("c", 60, { predecessors: ["b"] }), task("d", 60)] }));
    expect(r.issues.find((i) => i.code === "dependency_cycle")?.taskIds).toEqual(["a", "b"]);
    expect(r.tasks.a.state).toBe("excluded");
    expect(r.tasks.c.state).toBe("excluded");
    expect(r.tasks.d.state).toBe("scheduled");
    expect(r.goals[0].status).toBe("infeasible");
  });

  it("ignores unknown and cancelled predecessors", () => {
    const r = schedule(world({ tasks: [task("x", 60, { status: "cancelled" }), task("a", 60, { predecessors: ["ghost", "x"] })] }));
    expect(r.issues.map((i) => i.code)).toContain("unknown_predecessor");
    expect(r.tasks.a.state).toBe("scheduled");
    expect(r.tasks.a.blockedBy).toEqual([]);
  });

  it("releases successors from a done predecessor's completion time plus its wait", () => {
    const r = schedule(
      world({
        tasks: [task("a", 60, { status: "done", completedAt: "2027-01-04T12:00:00Z", waitMinutes: 2 * 1440 }), task("b", 60, { predecessors: ["a"] })],
      }),
    );
    expect(firstStart(r, "b")).toBeGreaterThanOrEqual(ms("2027-01-06T12:00:00Z"));
    expect(r.tasks.b.blockedBy).toEqual([]);
  });

  it("is deterministic: the same input gives the same schedule", () => {
    const input = world({ tasks: [task("a", 90), task("b", 45, { predecessors: ["a"] }), task("c", 200), task("d", null)] });
    expect(schedule(input)).toEqual(schedule(input));
    expect(schedule(input).inputHash).toBe(schedule(structuredClone(input)).inputHash);
  });

  it("holds its invariants on random plans", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const rand = rng(seed);
      const n = 8 + Math.floor(rand() * 25);
      const tasks = Array.from({ length: n }, (_, i) => {
        const preds = Array.from({ length: i }, (_, j) => `t${j}`).filter(() => rand() < 0.15);
        return task(`t${i}`, 15 + Math.floor(rand() * 300), {
          predecessors: preds,
          priority: 1 + Math.floor(rand() * 5),
          waitMinutes: rand() < 0.1 ? 1440 : 0,
          executionOwner: rand() < 0.15 ? "ai" : "human",
          aiMinutes: 30,
        });
      });
      const input: SchedulingInputDraft = world({ tasks, availability: { windows: weekdays(), weeklyMinutes: 900, maxDailyLoadPct: 80 } });
      const r = schedule(input, { alternatives: false });
      expectNoOverlaps(r);
      expectInsideWindows(r, "America/New_York");
      for (const t of tasks) {
        for (const p of t.predecessors ?? []) {
          if (!blocksOf(r, t.id).length) continue;
          expect(firstStart(r, t.id)).toBeGreaterThanOrEqual(ms(r.tasks[p].releasesAt!));
        }
      }
      // Daily caps: 80% of 8 h, and at most an even share (180 min) of the 900-minute week.
      const perDay = new Map<string, number>();
      for (const b of r.blocks) perDay.set(b.date, (perDay.get(b.date) ?? 0) + minutesOf(b));
      for (const m of perDay.values()) expect(m).toBeLessThanOrEqual(180);
      expect(schedule(input, { alternatives: false })).toEqual(r);
    }
  });
});

describe("capacity constraints", () => {
  it("respects the max daily load", () => {
    const r = schedule(world({ availability: { windows: weekdays(), maxDailyLoadPct: 50 }, tasks: [task("a", 600)] }));
    const perDay = new Map<string, number>();
    for (const b of r.blocks) perDay.set(b.date, (perDay.get(b.date) ?? 0) + minutesOf(b));
    expect([...perDay.values()]).toEqual([240, 240, 120]);
    expectInsideWindows(r, "America/New_York");
  });

  it("spreads a weekly budget evenly and never exceeds it", () => {
    const r = schedule(world({ availability: { windows: weekdays(), weeklyMinutes: 300, maxDailyLoadPct: 100 }, tasks: [task("a", 900, { priority: 1 })], config: { contingencyPct: 0, maxTaskMinutesPerDay: 480 } }));
    const perWeek = new Map<string, number>();
    for (const b of r.blocks) {
      expect(minutesOf(b)).toBeLessThanOrEqual(60);
      const wk = b.date < "2027-01-11" ? "w1" : b.date < "2027-01-18" ? "w2" : "w3";
      perWeek.set(wk, (perWeek.get(wk) ?? 0) + minutesOf(b));
    }
    expect([...perWeek.values()]).toEqual([300, 300, 300]);
  });

  it("works around existing commitments and days off, and uses extra time", () => {
    const r = schedule(
      world({
        availability: {
          windows: weekdays(),
          maxDailyLoadPct: 100,
          commitments: [{ startsAt: "2027-01-04T14:00:00Z", endsAt: "2027-01-04T20:00:00Z", title: "Workshop" }],
          exceptions: [
            { startsAt: "2027-01-05T05:00:00Z", endsAt: "2027-01-06T05:00:00Z", kind: "unavailable" },
            { startsAt: "2027-01-09T15:00:00Z", endsAt: "2027-01-09T17:00:00Z", kind: "extra" },
          ],
        },
        tasks: [task("a", 120 + 480 + 480 + 480 + 480 + 120)],
        config: { contingencyPct: 0, maxTaskMinutesPerDay: 1440 },
      }),
    );
    const byDay = new Map<string, number>();
    for (const b of r.blocks) byDay.set(b.date, (byDay.get(b.date) ?? 0) + minutesOf(b));
    expect(byDay.get("2027-01-04")).toBe(120); // 09:00–17:00 minus the 6 h workshop
    expect(byDay.has("2027-01-05")).toBe(false); // day off
    expect(byDay.get("2027-01-09")).toBe(120); // Saturday extra time
    for (const b of r.blocks) expect(ms(b.endsAt) <= ms("2027-01-04T14:00:00Z") || ms(b.startsAt) >= ms("2027-01-04T20:00:00Z")).toBe(true);
  });

  it("keeps pinned blocks fixed, counts them as the task's work, and schedules around them", () => {
    const r = schedule(
      world({
        tasks: [task("pinned", 120), task("other", 480)],
        pins: [{ taskId: "pinned", startsAt: "2027-01-04T15:00:00Z", endsAt: "2027-01-04T17:00:00Z" }],
        config: { contingencyPct: 0, maxTaskMinutesPerDay: 1440 },
      }),
    );
    expect(blocksOf(r, "pinned")).toEqual([{ taskId: "pinned", startsAt: "2027-01-04T15:00:00.000Z", endsAt: "2027-01-04T17:00:00.000Z", date: "2027-01-04", blockType: "work", pinned: true }]);
    expectNoOverlaps(r);
    expect(blocksOf(r, "other").filter((b) => b.date === "2027-01-04").reduce((n, b) => n + minutesOf(b), 0)).toBe(360);
  });

  it("caps how long one task takes in a day and skips slivers", () => {
    const r = schedule(world({ tasks: [task("long", 600)], config: { contingencyPct: 0, maxTaskMinutesPerDay: 180, minBlockMinutes: 30 } }));
    for (const b of r.blocks) expect(minutesOf(b)).toBeLessThanOrEqual(180);
    expect(r.blocks.reduce((n, b) => n + minutesOf(b), 0)).toBe(600);
  });

  it("adds contingency to estimates and flags missing ones", () => {
    const r = schedule(world({ tasks: [task("est", 100), task("none", null)], config: { contingencyPct: 0.2 } }));
    expect(r.tasks.est.scheduledMinutes).toBe(120);
    expect(r.tasks.none.scheduledMinutes).toBe(40); // 30 min default + 20%, rounded to 5
    expect(r.tasks.none.roughEstimate).toBe(true);
  });

  it("reports work that doesn't fit the horizon and an empty calendar", () => {
    const r = schedule(world({ availability: { windows: [] }, tasks: [task("a", 60)] }));
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(["no_availability", "beyond_horizon"]));
    expect(r.tasks.a.state).toBe("unschedulable");
    expect(r.goals[0].status).toBe("infeasible");
  });

  it("falls back to working hours when there are no windows", () => {
    const r = schedule(world({ availability: { windows: [], workingHours: { start: "10:00", end: "12:00" }, maxDailyLoadPct: 100 }, tasks: [task("a", 240)] }));
    expectInsideWindows(r, "America/New_York", 10 * 60, 12 * 60);
    expect(r.blocks.map((b) => b.date)).toEqual(["2027-01-04", "2027-01-05"]);
  });
});

describe("AI execution", () => {
  it("runs the agent phase in wall time, then schedules the review", () => {
    const r = schedule(world({ tasks: [task("research", null, { executionOwner: "ai", aiMinutes: 180 })] }));
    const p = r.tasks.research;
    expect(p.agentStartsAt).toBe("2027-01-04T13:00:00.000Z");
    expect(p.agentFinishesAt).toBe("2027-01-04T16:00:00.000Z");
    expect(blocksOf(r, "research")).toEqual([expect.objectContaining({ blockType: "review", startsAt: "2027-01-04T16:00:00.000Z", endsAt: "2027-01-04T16:15:00.000Z" })]);
  });

  it("starts the human part of collaborative work after the agent, and lets agent work overlap the person's", () => {
    const r = schedule(world({ tasks: [task("collab", 60, { executionOwner: "collaborative", aiMinutes: 120 }), task("mine", 120)] }));
    expect(firstStart(r, "collab")).toBeGreaterThanOrEqual(ms(r.tasks.collab.agentFinishesAt!));
    expect(firstStart(r, "mine")).toBe(ms("2027-01-04T14:00:00Z"));
  });

  it("uses a running agent's start time and skips the agent once it is done", () => {
    const running = schedule(world({ now: "2027-01-04T15:00:00Z", tasks: [task("r", 30, { executionOwner: "ai", aiMinutes: 120, status: "in_progress", agentStartedAt: "2027-01-04T14:00:00Z" })] }));
    expect(running.tasks.r.agentFinishesAt).toBe("2027-01-04T16:00:00.000Z");
    const review = schedule(world({ tasks: [task("r", 30, { executionOwner: "ai", aiMinutes: 120, status: "awaiting_review" })] }));
    expect(review.tasks.r.agentFinishesAt).toBeNull();
    expect(firstStart(review, "r")).toBe(ms("2027-01-04T14:00:00Z"));
  });
});

describe("timezone handling", () => {
  it("places blocks in the person's local working hours", () => {
    const tokyo = schedule(world({ timezone: "Asia/Tokyo", now: "2027-01-03T23:00:00Z", tasks: [task("a", 60)] }));
    expect(tokyo.blocks[0]).toMatchObject({ startsAt: "2027-01-04T00:00:00.000Z", date: "2027-01-04" });
    const kolkata = schedule(world({ timezone: "Asia/Kolkata", now: "2027-01-04T00:00:00Z", tasks: [task("a", 60)] }));
    expect(kolkata.blocks[0].startsAt).toBe("2027-01-04T03:30:00.000Z");
  });

  it("keeps 09:00 local across a DST change", () => {
    const r = schedule(world({ now: "2027-03-12T13:00:00Z", goals: [{ id: "g", title: "G", deadline: null }], tasks: [task("a", 960)], config: { contingencyPct: 0, maxTaskMinutesPerDay: 480 } }));
    // Friday 2027-03-12 is EST (UTC−5), Monday 2027-03-15 is EDT (UTC−4).
    expect(r.blocks.map((b) => b.startsAt)).toEqual(["2027-03-12T14:00:00.000Z", "2027-03-15T13:00:00.000Z"]);
    expectInsideWindows(r, "America/New_York");
  });

  it("measures goal deadlines at the end of the local day", () => {
    // 22:00 local on the deadline day is still in time, though it's the next day in UTC.
    const r = schedule(
      world({
        goals: [{ id: "g", title: "G", deadline: "2027-01-04" }],
        availability: { windows: [{ dayOfWeek: 1, start: "21:00", end: "23:00" }], maxDailyLoadPct: 100 },
        tasks: [task("a", 60)],
      }),
    );
    expect(r.blocks[0].startsAt).toBe("2027-01-05T02:00:00.000Z");
    expect(r.goals[0].status).not.toBe("infeasible");
  });

  it("starts today's work no earlier than now", () => {
    const r = schedule(world({ now: "2027-01-04T18:07:00Z", tasks: [task("a", 60)] }));
    expect(r.blocks[0].startsAt).toBe("2027-01-04T18:10:00.000Z");
  });
});

describe("overdue tasks", () => {
  it("flags overdue work, schedules it as soon as possible, and recommends a realistic deadline", () => {
    const r = schedule(world({ tasks: [task("late", 60, { dueAt: "2027-01-01T22:00:00Z" }), task("later", 60, { dueAt: "2027-01-20T22:00:00Z" })] }));
    const p = r.tasks.late;
    expect(p.overdue).toBe(true);
    expect(p.risk).toBe("late");
    expect(firstStart(r, "late")).toBe(ms("2027-01-04T14:00:00Z"));
    expect(ms(p.recommendedDueAt!)).toBeGreaterThan(ms("2027-01-04T13:00:00Z"));
    expect(r.goals[0].threats.find((t) => t.taskId === "late")?.reason).toBe("overdue");
  });

  it("keeps a locked deadline even when it can't be met", () => {
    const r = schedule(world({ tasks: [task("big", 900, { dueAt: "2027-01-04T22:00:00Z", dueLocked: true })] }));
    expect(r.tasks.big.recommendedDueAt).toBe("2027-01-04T22:00:00.000Z");
    expect(r.tasks.big.risk).toBe("late");
    expect(r.goals[0].threats[0]).toMatchObject({ taskId: "big", reason: "locked_deadline_missed" });
  });
});

describe("critical path, slack and threats", () => {
  it("finds the chain that sets the finish date and measures slack in working time", () => {
    const r = schedule(
      world({
        goals: [{ id: "g", title: "G", deadline: "2027-01-08" }],
        tasks: [task("a1", 240), task("a2", 240, { predecessors: ["a1"] }), task("a3", 240, { predecessors: ["a2"] }), task("b1", 60)],
        config: { contingencyPct: 0, maxTaskMinutesPerDay: 480 },
      }),
    );
    expect(r.goals[0].criticalPath).toEqual(["a1", "a2", "a3"]);
    expect(r.tasks.a3.critical).toBe(true);
    expect(r.tasks.b1.critical).toBe(false);
    expect(r.tasks.a3.slackMinutes).toBeGreaterThan(0);
    expect(r.goals[0].status).toBe("on_track");
  });

  it("names the tasks that threaten the goal deadline", () => {
    const r = schedule(
      world({
        goals: [{ id: "g", title: "G", deadline: "2027-01-05" }],
        tasks: [task("big", 960), task("small", 30)],
        config: { contingencyPct: 0, maxTaskMinutesPerDay: 480 },
      }),
      { alternatives: false },
    );
    expect(r.goals[0].status).toBe("infeasible");
    expect(r.goals[0].threats[0]).toMatchObject({ taskId: "big", critical: true });
    expect(r.goals[0].shortfallMinutes).toBeGreaterThan(0);
  });

  it("marks a goal at risk when the plan eats into its safety buffer", () => {
    const r = schedule(
      world({
        goals: [{ id: "g", title: "G", deadline: "2027-01-05" }],
        tasks: [task("a", 900)],
        config: { contingencyPct: 0, maxTaskMinutesPerDay: 480, goalBufferPct: 0.2, minGoalBufferMinutes: 0 },
      }),
    );
    expect(r.goals[0].status).toBe("at_risk");
  });
});

describe("infeasible goals", () => {
  const tight = () =>
    world({
      goals: [{ id: "g", title: "Write the report", deadline: "2027-01-08" }],
      milestones: [{ id: "m", goalId: "g", title: "Draft", targetDate: null }],
      availability: { windows: weekdays(), weeklyMinutes: 600, maxDailyLoadPct: 100 },
      tasks: [
        task("core", 480, { milestoneId: "m", priority: 1 }),
        task("polish", 300, { milestoneId: "m", priority: 5 }),
        task("extra", 240, { milestoneId: "m", priority: 4 }),
      ],
    });

  it("never moves the committed deadline and offers verified alternatives", () => {
    const input = tight();
    const r = schedule(input);
    const g = r.goals[0];
    expect(g.status).toBe("infeasible");
    expect(g.deadline).toBe("2027-01-08");
    const kinds = g.alternatives.map((a) => a.kind);
    expect(kinds).toEqual(["increase_time", "reduce_scope", "extend_deadline"]);

    for (const alt of g.alternatives) {
      if (alt.kind === "increase_time") {
        const more = schedule({ ...input, availability: { ...input.availability!, weeklyMinutes: 600 + alt.extraMinutesPerWeek } }, { alternatives: false });
        expect(["on_track", "at_risk"]).toContain(more.goals[0].status);
      }
      if (alt.kind === "reduce_scope") {
        expect(alt.dropTaskIds).not.toContain("core");
        expect(alt.dropTaskIds[0]).toBe("polish");
      }
      if (alt.kind === "extend_deadline") {
        expect(alt.newDeadline > "2027-01-08").toBe(true);
        const later = schedule({ ...input, goals: [{ id: "g", title: "G", deadline: alt.newDeadline }] }, { alternatives: false });
        expect(later.goals[0].status).toBe("on_track");
      }
    }
  });

  it("proposes milestone dates: set an empty one directly, ask before moving a set one, flag a locked one", () => {
    const empty = schedule(tight(), { alternatives: false });
    expect(empty.proposals).toEqual([expect.objectContaining({ milestoneId: "m", from: null, requiresApproval: false })]);

    const set = schedule({ ...tight(), milestones: [{ id: "m", goalId: "g", title: "Draft", targetDate: "2027-01-05" }] }, { alternatives: false });
    expect(set.milestones[0].risk).toBe("late");
    expect(set.proposals[0]).toMatchObject({ from: "2027-01-05", requiresApproval: true });

    const locked = schedule({ ...tight(), milestones: [{ id: "m", goalId: "g", title: "Draft", targetDate: "2027-01-05", locked: true }] }, { alternatives: false });
    expect(locked.proposals).toEqual([]);
    expect(locked.issues.map((i) => i.code)).toContain("locked_deadline_infeasible");
  });

  it("reports when more time can't help because the windows are full", () => {
    const r = schedule(
      world({
        goals: [{ id: "g", title: "G", deadline: "2027-01-04" }],
        availability: { windows: [1, 2, 3, 4, 5].map((d) => ({ dayOfWeek: d, start: "00:00", end: "24:00" })), maxDailyLoadPct: 100 },
        tasks: [task("huge", 3000)],
        config: { contingencyPct: 0, maxTaskMinutesPerDay: 1440 },
      }),
    );
    expect(r.goals[0].alternatives[0]).toEqual({ kind: "increase_time_unavailable", reason: "availability_windows_full", feasible: false });
  });
});

describe("performance", () => {
  it("schedules 500 tasks over about 90 days in under 2 seconds (PRD AC-SCH-4)", () => {
    const rand = rng(42);
    const tasks = Array.from({ length: 500 }, (_, i) =>
      task(`t${i}`, 30 + Math.floor(rand() * 90), {
        predecessors: i > 0 && rand() < 0.5 ? [`t${Math.floor(rand() * i)}`] : [],
        priority: 1 + Math.floor(rand() * 5),
      }),
    );
    const input = world({ goals: [{ id: "g", title: "G", deadline: "2027-04-04" }], tasks, availability: { windows: weekdays(), maxDailyLoadPct: 100 } });
    const t0 = performance.now();
    const r = schedule(input, { alternatives: false });
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(Object.values(r.tasks).every((p) => p.state === "scheduled")).toBe(true);
  });
});
