import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { AnthropicProvider } from "@/server/ai/provider";
import { interpretGoal, type InterpretInput } from "@/server/intake/interpret";
import type { Interpretation } from "@/server/intake/schema";

/**
 * Live checks against the real model: `pnpm test:llm` with ANTHROPIC_API_KEY set.
 * Skipped otherwise (CI runs the scripted tests in tests/unit). Each case asserts
 * behaviour, not wording, so they hold across model versions.
 */
const key = process.env.ANTHROPIC_API_KEY;
const TODAY = new Date().toISOString().slice(0, 10);
const provider = key
  ? new AnthropicProvider(
      new Anthropic({ apiKey: key }),
      process.env.AI_INTAKE_MODEL ?? "claude-opus-5-5",
      (process.env.AI_INTAKE_EFFORT as "medium" | undefined) ?? "medium",
    )
  : null;

async function read(intent: string, over: Partial<InterpretInput> = {}): Promise<Interpretation> {
  const r = await interpretGoal(provider!, {
    intent,
    today: TODAY,
    timezone: "UTC",
    weeklyAvailableMinutes: 600,
    answers: [],
    roundsAnswered: 0,
    ...over,
  });
  if (!r.ok) throw new Error(`${r.reason}: ${r.message} ${r.meta.issues?.join("; ") ?? ""}`);
  return r.interpretation;
}

const kinds = (i: Interpretation) => i.checks.map((c) => c.kind);
const days = (iso: string | null) => (iso ? Math.round((Date.parse(iso) - Date.parse(TODAY)) / 86_400_000) : null);

describe.skipIf(!provider)("goal capture with Claude", { timeout: 180_000 }, () => {
  it.concurrent("start a business in 90 days: resolves the date and asks what kind of business", async () => {
    const i = await read("I want to start a business in 90 days.");
    expect(days(i.deadline.date)).toBeGreaterThanOrEqual(88);
    expect(days(i.deadline.date)).toBeLessThanOrEqual(92);
    expect(i.deadline.source).toBe("stated");
    expect(i.clarifyingQuestions.some((q) => q.field === "scope" || q.field === "desiredOutcome")).toBe(true);
    expect(i.clarifyingQuestions.length).toBeLessThanOrEqual(4);
  });

  it.concurrent("a simple task gets at most one question", async () => {
    const i = await read("Renew my passport");
    expect(i.scale).toBe("simple_task");
    expect(i.clarifyingQuestions.length).toBeLessThanOrEqual(1);
    expect(i.successCriteria.length).toBeGreaterThan(0);
  });

  it.concurrent("ambiguous: 'get fit' asks which kind of fitness", async () => {
    const i = await read("I want to get fit.");
    expect(i.clarifyingQuestions.some((q) => ["scope", "desiredOutcome", "successCriteria"].includes(q.field))).toBe(true);
  });

  it.concurrent("incomplete: 'find a new job' fills gaps with labelled assumptions", async () => {
    const i = await read("I need to find a new job.");
    expect(i.assumptions.length).toBeGreaterThan(0);
    expect(i.clarifyingQuestions.length).toBeGreaterThan(0);
    expect(i.clarifyingQuestions.length).toBeLessThanOrEqual(4);
  });

  it.concurrent("unrealistic deadline is caught", async () => {
    const i = await read("I want to be fluent in Mandarin in two weeks. I can spend an hour a week.");
    expect(kinds(i)).toContain("deadline_unrealistic");
    expect(i.feasibility.verdict).toBe("unrealistic");
  });

  it.concurrent("conflicting constraints are surfaced", async () => {
    const i = await read("Launch my app next month with zero budget. I'll run paid Facebook ads for the launch.");
    expect(kinds(i)).toContain("conflict");
  });

  it.concurrent("a past deadline blocks", async () => {
    const i = await read(`Finish my thesis by ${new Date(Date.parse(TODAY) - 30 * 86_400_000).toISOString().slice(0, 10)}.`);
    expect(kinds(i)).toContain("deadline_past");
  });

  it.concurrent("answers are used and not asked again", async () => {
    const i = await read("I want to plan a two-week trip to Japan.", {
      roundsAnswered: 1,
      answers: [
        { questionId: "q1-1", field: "deadline", question: "When are you travelling?", answer: "Late March next year", assumptionIfSkipped: "", round: 1 },
        { questionId: "q1-2", field: "budget", question: "What's your budget?", answer: "$5,000 for two people", assumptionIfSkipped: "", round: 1 },
      ],
    });
    expect(i.budget.amount).toBe(5000);
    expect(i.clarifyingQuestions.some((q) => q.field === "budget" || q.field === "deadline")).toBe(false);
  });
});
