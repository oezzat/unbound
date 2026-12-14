import { describe, expect, it } from "vitest";
import { countByState, deriveWorkState, rankNextActions, type RankableTask, type WorkStateInput } from "@/lib/work-state";
import { movesFor } from "@/lib/task-moves";

const base: WorkStateInput = { status: "ready", executionOwner: "human", pendingApprovalId: null, isBlocked: false, agentActive: false };

describe("deriveWorkState", () => {
  it("maps the user's own ready work to 'you'", () => {
    expect(deriveWorkState(base)).toBe("you");
  });
  it("treats finished and cancelled work as done, whatever else is true", () => {
    expect(deriveWorkState({ ...base, status: "done", isBlocked: true })).toBe("done");
    expect(deriveWorkState({ ...base, status: "cancelled", pendingApprovalId: "x" })).toBe("done");
  });
  it("puts a pending approval or a review ahead of blocked and AI states", () => {
    expect(deriveWorkState({ ...base, pendingApprovalId: "a", isBlocked: true })).toBe("approval");
    expect(deriveWorkState({ ...base, status: "awaiting_review", executionOwner: "ai" })).toBe("approval");
  });
  it("shows unmet dependencies as blocked", () => {
    expect(deriveWorkState({ ...base, isBlocked: true, executionOwner: "ai" })).toBe("blocked");
  });
  it("shows AI-owned or agent-active work as 'ai', but not AI drafts", () => {
    expect(deriveWorkState({ ...base, executionOwner: "ai" })).toBe("ai");
    expect(deriveWorkState({ ...base, executionOwner: "collaborative", agentActive: true })).toBe("ai");
    expect(deriveWorkState({ ...base, executionOwner: "collaborative" })).toBe("you");
    expect(deriveWorkState({ ...base, executionOwner: "ai", status: "draft" })).toBe("you");
  });
});

describe("countByState", () => {
  it("counts every state, including zeros", () => {
    expect(countByState([{ state: "you" }, { state: "you" }, { state: "done" }])).toEqual({ you: 2, ai: 0, approval: 0, blocked: 0, done: 1 });
  });
});

describe("rankNextActions", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  const t = (over: Partial<RankableTask> & { id: string }): RankableTask => ({
    state: "you",
    status: "ready",
    dueAt: null,
    priority: 3,
    goalPriority: 3,
    unlocks: 0,
    deferrals: 0,
    estimateMinutes: null,
    ...over,
  });

  it("only ranks the user's actionable work", () => {
    const ranked = rankNextActions(
      [t({ id: "a" }), t({ id: "b", state: "ai" }), t({ id: "c", state: "blocked" }), t({ id: "d", status: "draft" })],
      now,
    );
    expect(ranked.map((x) => x.id)).toEqual(["a"]);
  });
  it("puts urgent work first, then priority", () => {
    const ranked = rankNextActions(
      [t({ id: "later", priority: 1 }), t({ id: "today", dueAt: "2026-12-14T20:00:00Z" }), t({ id: "low", priority: 5 })],
      now,
    );
    expect(ranked.map((x) => x.id)).toEqual(["today", "later", "low"]);
  });
  it("favors work that unlocks other work and penalizes repeated deferrals", () => {
    const ranked = rankNextActions([t({ id: "deferred", deferrals: 4 }), t({ id: "plain" }), t({ id: "unlocks", unlocks: 2 })], now);
    expect(ranked.map((x) => x.id)).toEqual(["unlocks", "plain", "deferred"]);
  });
  it("is stable for ties", () => {
    expect(rankNextActions([t({ id: "b" }), t({ id: "a" })], now).map((x) => x.id)).toEqual(["a", "b"]);
  });
});

describe("movesFor", () => {
  it("offers start, then done, for the user's own work", () => {
    expect(movesFor("you", "ready", "human").map((m) => m.to)).toEqual(["in_progress"]);
    expect(movesFor("you", "in_progress", "human").map((m) => m.to)).toEqual(["done"]);
    expect(movesFor("you", "in_progress", "collaborative").map((m) => m.to)).toEqual(["awaiting_review"]);
  });
  it("offers accept and send back for a review", () => {
    expect(movesFor("approval", "awaiting_review", "ai").map((m) => m.to)).toEqual(["done", "in_progress"]);
  });
  it("offers nothing for AI, blocked, approval-locked or finished work", () => {
    expect(movesFor("ai", "ready", "ai")).toEqual([]);
    expect(movesFor("blocked", "ready", "human")).toEqual([]);
    expect(movesFor("approval", "ready", "human")).toEqual([]);
    expect(movesFor("done", "done", "human")).toEqual([]);
  });
});
