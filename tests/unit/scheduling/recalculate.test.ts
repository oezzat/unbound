import { describe, expect, it } from "vitest";
import { schedule } from "@/server/scheduling/engine";
import { applyChange, diffResults, recalculate } from "@/server/scheduling/recalculate";
import { schedulingInputSchema } from "@/server/scheduling/types";
import { ms, task, weekdays, world } from "./fixtures";

const base = () =>
  schedulingInputSchema.parse(
    world({
      goals: [{ id: "g", title: "Launch", deadline: "2027-01-15" }],
      milestones: [{ id: "m", goalId: "g", title: "Ready to launch", targetDate: null }],
      tasks: [
        task("a", 480, { milestoneId: "m" }),
        task("b", 480, { milestoneId: "m", predecessors: ["a"] }),
        task("c", 480, { milestoneId: "m", predecessors: ["b"] }),
      ],
      config: { contingencyPct: 0, maxTaskMinutesPerDay: 480, minGoalBufferMinutes: 0, goalBufferPct: 0 },
    }),
  );

describe("schedule recalculation", () => {
  it("pulls the remaining plan in when a task is completed early", () => {
    const input = base();
    const before = schedule(input);
    expect(before.tasks.b.plannedStart).toBe("2027-01-05T14:00:00.000Z");

    // Task a finished Monday at 11:00 instead of 17:00.
    const { result, diff } = recalculate(before, { ...input, now: "2027-01-04T16:00:00Z" }, [{ type: "task_completed", taskId: "a", at: "2027-01-04T16:00:00Z" }]);
    expect(result.tasks.b.plannedStart).toBe("2027-01-04T16:00:00.000Z");
    expect(ms(result.tasks.c.plannedFinish!)).toBeLessThan(ms(before.tasks.c.plannedFinish!));
    expect(diff.moved.map((m) => m.taskId)).toEqual(expect.arrayContaining(["b", "c"]));
    expect(diff.moved.find((m) => m.taskId === "c")!.deltaMinutes!).toBeLessThan(0);
  });

  it("pushes the plan out when a deadline is missed, keeps the goal deadline, and offers alternatives", () => {
    const input = base();
    const before = schedule(input);
    // A week passes and nothing was done.
    const { result, diff } = recalculate(before, input, [{ type: "time_passed", now: "2027-01-11T13:00:00Z" }]);
    const g = result.goals[0];
    expect(g.deadline).toBe("2027-01-15");
    expect(result.tasks.a.plannedStart).toBe("2027-01-11T14:00:00.000Z");
    expect(g.status).toBe("on_track");

    const later = recalculate(result, { ...input, now: "2027-01-13T18:00:00Z" }, []);
    expect(later.result.goals[0].status).toBe("infeasible");
    expect(later.result.goals[0].deadline).toBe("2027-01-15");
    expect(later.result.goals[0].alternatives.map((a) => a.kind)).toContain("extend_deadline");
    expect(later.diff.goalStatusChanges).toEqual([{ goalId: "g", from: "on_track", to: "infeasible" }]);
    expect(diff.moved.length).toBeGreaterThan(0);
  });

  it("marks overdue unlocked tasks and moves their recommended deadlines, but never locked ones", () => {
    const input = base();
    input.tasks[0] = { ...input.tasks[0], dueAt: "2027-01-04T22:00:00Z" };
    input.tasks[1] = { ...input.tasks[1], dueAt: "2027-01-05T22:00:00Z", dueLocked: true };
    const { result } = recalculate(null, input, [{ type: "time_passed", now: "2027-01-06T13:00:00Z" }]);
    expect(result.tasks.a.overdue).toBe(true);
    expect(ms(result.tasks.a.recommendedDueAt!)).toBeGreaterThan(ms("2027-01-06T13:00:00Z"));
    expect(result.tasks.b.recommendedDueAt).toBe("2027-01-05T22:00:00.000Z");
    expect(result.tasks.b.risk).toBe("late");
  });

  it("re-plans around changed availability", () => {
    const input = base();
    const before = schedule(input);
    const { result } = recalculate(before, input, [{ type: "availability_changed", availability: { windows: weekdays("09:00", "13:00") } }]);
    expect(ms(result.tasks.c.plannedFinish!)).toBeGreaterThan(ms(before.tasks.c.plannedFinish!));
    for (const b of result.blocks) expect(new Date(b.endsAt).getUTCHours()).toBeLessThanOrEqual(18);
  });

  it("accounts for logged work, estimate changes, deferrals and pins", () => {
    let input = base();
    input = applyChange(input, { type: "work_logged", taskId: "a", minutes: 240 });
    expect(schedule(input).tasks.a.scheduledMinutes).toBe(240);
    input = applyChange(input, { type: "estimate_changed", taskId: "c", humanMinutes: 60 });
    expect(schedule(input).tasks.c.scheduledMinutes).toBe(60);
    input = applyChange(input, { type: "defer_task", taskId: "a", until: "2027-01-06T05:00:00Z" });
    expect(schedule(input).tasks.a.plannedStart).toBe("2027-01-06T14:00:00.000Z");
    input = applyChange(input, { type: "pin_block", taskId: "a", startsAt: "2027-01-07T19:00:00Z", endsAt: "2027-01-07T21:00:00Z" });
    const pinned = schedule(input);
    expect(pinned.blocks.filter((b) => b.pinned)).toHaveLength(1);
    expect(pinned.tasks.a.scheduledMinutes).toBe(240);
    input = applyChange(input, { type: "unpin_block", taskId: "a", startsAt: "2027-01-07T19:00:00Z" });
    expect(schedule(input).blocks.filter((b) => b.pinned)).toHaveLength(0);
  });

  it("respects locked milestone dates as hard constraints", () => {
    const input = applyChange(base(), { type: "lock_milestone", milestoneId: "m", targetDate: "2027-01-05" });
    const r = schedule(input, { alternatives: false });
    expect(r.milestones[0]).toMatchObject({ locked: true, targetDate: "2027-01-05", risk: "late" });
    expect(r.proposals).toEqual([]);
    expect(r.issues.map((i) => i.code)).toContain("locked_deadline_infeasible");
  });

  it("reports no changes when nothing changed", () => {
    const r = schedule(base());
    const d = diffResults(r, schedule(base()));
    expect(d.moved).toEqual([]);
    expect(d.goalStatusChanges).toEqual([]);
    expect(d.newThreats).toEqual([]);
  });

  it("rejects changes to unknown tasks", () => {
    expect(() => applyChange(base(), { type: "task_completed", taskId: "nope", at: "2027-01-04T13:00:00Z" })).toThrow(/Unknown task/);
  });
});
