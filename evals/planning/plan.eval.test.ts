import Anthropic from "@anthropic-ai/sdk";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AnthropicProvider } from "@/server/ai/provider";
import { decomposeGoal } from "@/server/planning/decompose";
import { PLANNER_PROMPT_VERSION } from "@/server/planning/prompt";
import { planningInputSchema } from "@/server/planning/schema";
import { evalCases } from "./cases";
import { scoreCase, type CaseScore } from "./rubric";

/**
 * Planner evals against the real model: `pnpm eval:plan` with ANTHROPIC_API_KEY set.
 * Run before changing the planner prompt or model. Results (scores, stats and the full
 * plans) are written to evals/results/ for comparison between runs. Not a CI gate.
 *
 * EVAL_CASES=run-10k,renew-passport limits the run to some cases.
 */
const key = process.env.ANTHROPIC_API_KEY;
const model = process.env.AI_PLANNER_MODEL ?? process.env.AI_INTAKE_MODEL ?? "claude-opus-5-5";
const effort = (process.env.AI_PLANNER_EFFORT as "medium" | undefined) ?? "medium";
const provider = key ? new AnthropicProvider(new Anthropic({ apiKey: key, maxRetries: 4 }), model, effort) : null;
const TODAY = new Date().toISOString().slice(0, 10);
const only = process.env.EVAL_CASES?.split(",").map((s) => s.trim()).filter(Boolean);
const cases = evalCases(TODAY).filter((c) => !only?.length || only.includes(c.id));

const results: Array<CaseScore & { plan?: unknown; analysis?: unknown; usage?: unknown }> = [];

describe.skipIf(!provider)("planner evals", { timeout: 600_000 }, () => {
  for (const ec of cases) {
    it.concurrent(ec.id, async () => {
      const r = await decomposeGoal(provider!, planningInputSchema.parse(ec.input));
      const s = scoreCase(ec, r);
      results.push({ ...s, ...(r.ok ? { plan: r.plan, analysis: r.analysis } : {}), usage: r.meta.usage });
      const failed = s.checks.filter((c) => !c.pass).map((c) => `${c.name}${c.detail ? ` (${c.detail})` : ""}`);
      expect.soft(failed, `${ec.id} failed checks`).toEqual([]);
      expect(r.ok).toBe(true);
    });
  }

  afterAll(() => {
    if (!results.length) return;
    const summary = {
      date: new Date().toISOString(),
      model,
      effort,
      promptVersion: PLANNER_PROMPT_VERSION,
      cases: results.length,
      fullyPassing: results.filter((r) => r.ok).length,
      meanScore: Math.round((results.reduce((s, r) => s + r.score, 0) / results.length) * 1000) / 1000,
      checkFailures: Object.entries(
        results.flatMap((r) => r.checks.filter((c) => !c.pass).map((c) => c.name)).reduce<Record<string, number>>((acc, n) => ((acc[n] = (acc[n] ?? 0) + 1), acc), {}),
      ).sort((a, b) => b[1] - a[1]),
    };
    const dir = path.resolve(import.meta.dirname, "../results");
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `planning-${summary.date.replace(/[:.]/g, "-")}.json`);
    writeFileSync(file, JSON.stringify({ summary, results: results.sort((a, b) => a.id.localeCompare(b.id)) }, null, 2));
    console.log(JSON.stringify(summary, null, 2), `\nFull results: ${file}`);
  });
});
