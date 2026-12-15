import { describe, expect, it } from "vitest";
import { evalCases } from "../../evals/planning/cases";
import { scoreCase, specificDoD, startsWithVerb } from "../../evals/planning/rubric";
import type { LLMProvider, StructuredResponse } from "@/server/ai/provider";
import { decomposeGoal } from "@/server/planning/decompose";
import { passportPlan, tenKPlan } from "@/server/planning/fixtures";
import { planningInputSchema, type PlanOutput } from "@/server/planning/schema";

const TODAY = "2026-12-15";

const replay = (output: PlanOutput): LLMProvider => ({
  id: "scripted",
  model: "scripted",
  async generateStructured(): Promise<StructuredResponse> {
    return { output, text: JSON.stringify(output), stopReason: "end", usage: { inputTokens: 0, outputTokens: 0 }, model: "scripted" };
  },
});

describe("planner eval cases", () => {
  const cases = evalCases(TODAY);

  it("cover at least 20 diverse goals with valid inputs", () => {
    expect(cases.length).toBeGreaterThanOrEqual(20);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(new Set(cases.map((c) => c.domain)).size).toBeGreaterThanOrEqual(8);
    const scales = new Set(cases.map((c) => c.input.goal.scale));
    expect(scales).toEqual(new Set(["simple_task", "project", "multi_month"]));
    expect(cases.some((c) => c.input.goal.regulatedAdvice)).toBe(true);
    expect(cases.some((c) => c.expect.feasibility?.includes("infeasible"))).toBe(true);
    for (const c of cases) expect(() => planningInputSchema.parse(c.input), c.id).not.toThrow();
  });

  it("the reference plans pass every check of their cases", async () => {
    for (const [id, out] of [["run-10k", tenKPlan(TODAY)], ["renew-passport", passportPlan(TODAY)]] as const) {
      const ec = cases.find((c) => c.id === id)!;
      const s = scoreCase(ec, await decomposeGoal(replay(out), planningInputSchema.parse(ec.input)));
      expect(s.checks.filter((c) => !c.pass), id).toEqual([]);
      expect(s.score).toBe(1);
    }
  });

  it("a plan that misses the goal's substance fails its expectations", async () => {
    const ec = cases.find((c) => c.id === "relocate-berlin")!;
    const s = scoreCase(ec, await decomposeGoal(replay(tenKPlan(TODAY)), planningInputSchema.parse(ec.input)));
    expect(s.ok).toBe(false);
    expect(s.checks.find((c) => c.name.startsWith("mentions visa"))!.pass).toBe(false);
  });
});

describe("rubric heuristics", () => {
  it.each([
    ["Report compares at least 3 plans with sources", true],
    ["Receipt attached", true],
    ["Task is done properly", false],
    ["Done", false],
  ])("specificDoD(%s) = %s", (dod, expected) => expect(specificDoD(dod)).toBe(expected));

  it.each([
    ["Book a call with a lawyer", true],
    ["The venue", false],
    ["Week 3 runs", false],
  ])("startsWithVerb(%s) = %s", (title, expected) => expect(startsWithVerb(title)).toBe(expected));
});
